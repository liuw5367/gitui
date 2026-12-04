//! Snapshot and constrained actions for the TSX Blame and File History panels.

use super::app::AppApi;
use crate::app::session::Tab;
use crate::i18n;
use serde_json::{Map, Value, json};

const LABEL_KEYS: &[&str] = &[
    "blame.backToChanges",
    "blame.blame",
    "blame.changesCount",
    "blame.commits",
    "blame.diff",
    "blame.empty",
    "blame.error",
    "blame.lines",
    "blame.noHistory",
    "diff.fold",
    "diff.ignoreWhitespace",
    "diff.nextChange",
    "diff.noTextChanges",
    "diff.previousChange",
    "diff.showWhitespace",
    "diff.switchToSplit",
    "diff.switchToUnified",
    "diff.unfold",
    "diff.wrap",
    "diff.changePosition",
    "diff.copy",
    "files.copyPath",
    "files.openInEditor",
    "history.backToList",
    "history.copySha",
    "history.split",
    "history.unified",
    "shell.history",
];

fn active_tab(api: &AppApi) -> Option<Tab> {
    api.session
        .tabs
        .with_untracked(|tabs| tabs.get(api.session.active.get_untracked()).cloned())
}

fn short_revision(revision: &str) -> String {
    if revision == "HEAD" {
        return "HEAD".to_owned();
    }
    revision.chars().take(7).collect()
}

pub(crate) fn snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels: Map<String, Value> = LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_owned(), json!(i18n::t(language.as_str(), key))))
        .collect();
    let data = (api.mode.get_untracked() == crate::Mode::Blame)
        .then(|| active_tab(api))
        .flatten()
        .map(|tab| {
            let revision = if tab.blame_revision == "HEAD" {
                tab.head_oid
                    .clone()
                    .unwrap_or_else(|| tab.blame_revision.clone())
            } else {
                tab.blame_revision.clone()
            };
            let revision_label = short_revision(revision.as_str());
            let diff_options = api.history.diff.state.options.get_untracked();
            let patch = tab.blame_show_diff.then(|| {
                let source = if diff_options.fold {
                    tab.blame_patch.raw.as_str()
                } else {
                    tab.blame_patch
                        .full_context
                        .as_deref()
                        .filter(|text| !text.trim().is_empty())
                        .unwrap_or(tab.blame_patch.raw.as_str())
                };
                if diff_options.whitespace {
                    super::super::shared::diff::show_whitespace(source)
                } else {
                    source.to_owned()
                }
            });
            let additions = tab.blame_patch.files.iter().map(|file| file.additions).sum::<u32>();
            let deletions = tab.blame_patch.files.iter().map(|file| file.deletions).sum::<u32>();
            let hunks = tab
                .blame_patch
                .lines
                .iter()
                .filter(|line| matches!(line.kind, domain::diff::DiffLineKind::Hunk))
                .count();
            json!({
                "path": tab.blame_path,
                "revisionLabel": revision_label,
                "returnMode": if tab.blame_return_mode == Some(crate::Mode::Changes) { "changes" } else { "history" },
                "showDiff": tab.blame_show_diff,
                "hasError": tab.blame_error.is_some(),
                "linesLabel": i18n::with_arguments(
                    language.as_str(),
                    "blame.lines",
                    &[("count", tab.blame.len().to_string())],
                ),
                "lineCount": tab.blame.len(),
                "source": tab.blame.iter().map(|line| line.text.as_str()).collect::<Vec<_>>().join("\n"),
                "rows": tab.blame.iter().map(|line| (line.short.clone(), line.author.clone())).collect::<Vec<_>>(),
                "selectedLine": tab.blame_selected_line,
                "patch": patch,
                "copyPatchEnabled": !tab.blame_patch.raw.trim().is_empty(),
                "diff": {
                    "split": api.history.diff.state.split.get_untracked(),
                    "fold": diff_options.fold,
                    "wrap": diff_options.wrap,
                    "whitespace": diff_options.whitespace,
                    "ignoreWhitespace": api.history.diff.state.ignore_whitespace.get_untracked(),
                    "additions": additions,
                    "deletions": deletions,
                    "hunks": hunks,
                },
            })
        });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn history_snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels: Map<String, Value> = LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_owned(), json!(i18n::t(language.as_str(), key))))
        .collect();
    let data = (api.mode.get_untracked() == crate::Mode::Blame)
        .then(|| active_tab(api))
        .flatten()
        .map(|tab| {
            let now = store::now_unix();
            let history = tab
                .file_history
                .iter()
                .take(50)
                .map(|entry| {
                    let date = entry.commit.date.parse::<i64>().unwrap_or(0);
                    json!({
                        "sha": entry.commit.sha,
                        "short": entry.commit.short,
                        "summary": entry.commit.summary,
                        "subtitle": format!(
                            "{} · {} · {}",
                            entry.commit.short,
                            entry.commit.author,
                            crate::dates::format(language.as_str(), date, now),
                        ),
                        "selected": tab.blame_focus_sha.as_deref() == Some(entry.commit.sha.as_str()),
                    })
                })
                .collect::<Vec<_>>();
            let changed_count = if tab.blame_revision == "HEAD" {
                tab.changes.len()
            } else {
                tab.files.len()
            };
            let copy_path = format!("{}/{}", tab.path.trim_end_matches('/'), tab.blame_path);
            json!({
                "path": tab.blame_path,
                "changesCount": changed_count,
                "history": history,
                "historyCount": tab.file_history.len(),
                "copyEnabled": !copy_path.ends_with('/'),
            })
        });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn action(api: &AppApi, action: &str, value: &str) {
    match action {
        "return" => api.history.return_from_blame(),
        "toggle-diff" => api.history.toggle_blame_diff(value == "true"),
        "select-history" => api.history.select_blame_history(value.to_owned()),
        "focus-line" => {
            let Ok(index) = value.parse::<usize>() else {
                return;
            };
            if let Some(line) = active_tab(api).and_then(|tab| tab.blame.get(index).cloned()) {
                api.history.focus_blame_commit(line.sha, line.line);
            }
        }
        "copy-revision" => {
            if let Some(tab) = active_tab(api) {
                let revision = if tab.blame_revision == "HEAD" {
                    tab.head_oid.unwrap_or(tab.blame_revision)
                } else {
                    tab.blame_revision
                };
                crate::shared::os::copy_text(api.session.notice, api.session.language, revision);
            }
        }
        "copy-path" => {
            if let Some(tab) = active_tab(api) {
                let path = format!("{}/{}", tab.path.trim_end_matches('/'), tab.blame_path);
                crate::shared::os::copy_text(api.session.notice, api.session.language, path);
            }
        }
        "copy-patch" => {
            if let Some(tab) = active_tab(api) {
                crate::shared::os::copy_text(
                    api.session.notice,
                    api.session.language,
                    tab.blame_patch.raw,
                );
            }
        }
        "open-editor" => {
            if let Some(tab) = active_tab(api) {
                let path = format!("{}/{}", tab.path.trim_end_matches('/'), tab.blame_path);
                if !path.ends_with('/') {
                    crate::shared::os::open_editor(
                        api.session.notice,
                        api.session.language,
                        api.session.settings,
                        path,
                    );
                }
            }
        }
        "diff-layout" => api.history.diff.set_diff_split(value == "split"),
        "diff-option" => match value {
            "fold" | "wrap" | "whitespace" => api.history.diff.toggle_diff_option(match value {
                "fold" => "fold",
                "wrap" => "wrap",
                _ => "whitespace",
            }),
            "ignore-whitespace" => {
                let ignore = !api.history.diff.state.ignore_whitespace.get_untracked();
                api.history.diff.toggle_diff_option("ignore_whitespace");
                api.history.reload_blame_diff(ignore);
            }
            _ => {}
        },
        _ => {}
    }
}
