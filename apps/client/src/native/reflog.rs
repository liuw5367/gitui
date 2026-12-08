//! Reflog 页面快照与受限动作桥接。

use super::app::AppApi;
use crate::{features::refs::state::ReflogEntryKey, i18n};
use nsh_core::prelude::*;
use serde::Deserialize;
use serde_json::{Map, Value, json};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReflogActionEntry {
    tab_id: u64,
    path: String,
    index: usize,
    sha: String,
    action: String,
    summary: String,
    timestamp: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReflogContextAction {
    #[serde(flatten)]
    entry: ReflogActionEntry,
    x: f32,
    y: f32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReflogFileAction {
    #[serde(flatten)]
    entry: ReflogActionEntry,
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReflogFileContextAction {
    #[serde(flatten)]
    entry: ReflogActionEntry,
    id: String,
    x: f32,
    y: f32,
}

fn labels(language: &str) -> Map<String, Value> {
    [
        "refs.title",
        "reflog.title",
        "reflog.hint",
        "reflog.filterHint",
        "reflog.loading",
        "reflog.empty",
        "reflog.noMatches",
        "reflog.loadMore",
        "reflog.undo",
        "reflog.loadFailed",
        "error.retry",
        "common.loading",
        "common.menuHint",
        "reflog.detailsLoading",
        "reflog.detailsFailed",
        "reflog.selectEntry",
        "files.empty",
        "files.changedCount",
        "files.expandAll",
        "files.collapseAll",
        "files.multiFilesFailed",
        "files.retry",
        "files.copySha",
        "files.info.refsInline",
        "changelists.flat",
        "changelists.tree",
    ]
    .into_iter()
    .map(|key| (key.to_string(), json!(i18n::t(language, key))))
    .collect()
}

fn identity(name: &str, email: &str) -> String {
    if email.is_empty() {
        return name.to_string();
    }
    return format!("{name} <{email}>");
}

fn serialize_tree(items: &[crate::ui::tree::TreeItem]) -> Vec<Value> {
    return items
        .iter()
        .map(|item| {
            json!({
                "id": item.id.as_ref(),
                "label": item.label.as_ref(),
                "children": serialize_tree(&item.children),
            })
        })
        .collect();
}

fn key_json(key: &ReflogEntryKey) -> Value {
    return json!({
        "tabId": key.tab_id,
        "path": key.path.as_str(),
        "index": key.index,
        "sha": key.sha.as_str(),
        "action": key.action.as_str(),
        "summary": key.summary.as_str(),
        "timestamp": key.timestamp,
    });
}

/// Return the selected Reflog commit and file inspector data for the TSX right panel.
pub(crate) fn inspector_snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let labels = labels(&language);
    let current = app
        .session
        .tabs
        .with_untracked(|tabs| tabs.get(app.session.active.get_untracked()).cloned());
    let Some(tab) = current else {
        return json!({ "labels": labels, "data": { "status": "empty", "selection": null } })
            .to_string();
    };
    let entries = app.refs.state.reflog_entries.get_untracked();
    let selected = app
        .refs
        .state
        .reflog_selection
        .get_untracked()
        .filter(|key| key.tab_id == tab.id && key.path == tab.path)
        .filter(|key| {
            entries.get(key.index).is_some_and(|entry| {
                key.matches_entry(key.tab_id, key.path.as_str(), key.index, entry)
            })
        });
    let Some(selection) = selected else {
        let page = app.refs.state.reflog_page.get_untracked();
        let entries_empty = entries.is_empty();
        let status = if page.loading {
            "loading"
        } else if entries_empty {
            "empty"
        } else {
            "select"
        };
        return json!({
            "labels": labels,
            "data": { "status": status, "selection": null },
        })
        .to_string();
    };

    let detail = app.refs.state.reflog_detail.get_untracked();
    let matching_detail = detail.filter(|detail| match detail {
        crate::features::refs::state::ReflogDetailState::Loading(key)
        | crate::features::refs::state::ReflogDetailState::Failed(key) => key == &selection,
        crate::features::refs::state::ReflogDetailState::Loaded { selection: key, .. } => {
            key == &selection
        }
    });
    let (loaded_selection, details, files) = match matching_detail {
        Some(crate::features::refs::state::ReflogDetailState::Loaded {
            selection,
            details,
            files,
        }) => (selection, details, files),
        Some(crate::features::refs::state::ReflogDetailState::Failed(_)) => {
            return json!({
                "labels": labels,
                "data": { "status": "failed", "selection": key_json(&selection) },
            })
            .to_string();
        }
        _ => {
            return json!({
                "labels": labels,
                "data": { "status": "loading", "selection": key_json(&selection) },
            })
            .to_string();
        }
    };

    let settings = app.settings.state.settings_state.get_untracked();
    let tree_options = crate::app::session::TreeOptions::from_settings(&settings);
    let paths = files
        .iter()
        .map(|file| file.path.clone())
        .collect::<Vec<_>>();
    let (tree, expanded) = crate::ui::tree::file_tree(
        paths,
        tree_options.merge_empty_dirs,
        tree_options.compact_single_child,
    );
    let expanded = expanded.iter().map(|id| id.to_string()).collect::<Vec<_>>();
    let additions = files.iter().map(|file| file.additions).sum::<u32>();
    let deletions = files.iter().map(|file| file.deletions).sum::<u32>();
    let file_count = files.len();
    let now = store::now_unix();
    let same_identity =
        details.author == details.committer && details.author_email == details.committer_email;
    let committer = if details.author != details.committer
        || details.author_email != details.committer_email
        || details.authored_at != details.committed_at
    {
        let key = if same_identity {
            "files.info.committedOn"
        } else {
            "files.info.committedBy"
        };
        Some(i18n::with_arguments(
            &language,
            key,
            &[
                (
                    "identity",
                    identity(&details.committer, &details.committer_email),
                ),
                (
                    "value",
                    crate::dates::format(&language, details.committed_at, now),
                ),
            ],
        ))
    } else {
        None
    };
    let mut refs = details
        .refs
        .iter()
        .filter(|reference| reference.trim() != "HEAD")
        .cloned()
        .collect::<Vec<_>>();
    refs.dedup();
    let refs = if refs.is_empty() {
        "—".to_string()
    } else {
        refs.join(", ")
    };
    let initials = details
        .author
        .split_whitespace()
        .filter_map(|part| part.chars().next())
        .take(2)
        .collect::<String>()
        .to_uppercase();
    let count_label = i18n::with_arguments(
        &language,
        "files.changedCount",
        &[("count", file_count.to_string())],
    );
    return json!({
        "labels": labels,
        "data": {
            "status": "loaded",
            "selection": key_json(&loaded_selection),
            "details": {
                "short": details.short,
                "subject": if details.subject.is_empty() { "—" } else { details.subject.as_str() },
                "body": details.body,
                "author": identity(&details.author, &details.author_email),
                "initials": initials,
                "authoredAt": crate::dates::format(&language, details.authored_at, now),
                "committer": committer,
                "refs": refs,
            },
            "files": files.iter().map(|file| json!({
                "path": file.path,
                "status": file.status.to_string(),
                "additions": file.additions,
                "deletions": file.deletions,
            })).collect::<Vec<_>>(),
            "tree": serialize_tree(&tree),
            "expanded": expanded,
            "fileCountLabel": count_label,
            "additions": additions,
            "deletions": deletions,
        },
    })
    .to_string();
}

pub(crate) fn snapshot(app: &AppApi) -> String {
    app.refs.ensure_reflog_loaded();
    let language = app.settings.language.get_untracked().to_string();
    let current = app
        .session
        .tabs
        .with_untracked(|tabs| tabs.get(app.session.active.get_untracked()).cloned());
    let Some(tab) = current else {
        return json!({
            "labels": labels(&language),
            "data": { "loaded": false, "loading": false, "error": null, "tabId": 0, "path": "", "entries": [], "query": "", "page": { "loading": false, "hasMore": false, "error": null } },
        })
        .to_string();
    };
    let entries = app.refs.state.reflog_entries.get_untracked();
    let page = app.refs.state.reflog_page.get_untracked();
    let now = store::now_unix();
    let rows = entries
        .iter()
        .enumerate()
        .map(|(index, entry)| {
            json!({
                "index": index,
                "short": entry.short,
                "sha": entry.sha,
                "action": entry.action,
                "summary": entry.summary,
                "timestamp": entry.timestamp,
                "date": crate::dates::format_reactive(app.settings.state.settings_state, &language, entry.timestamp, now),
            })
        })
        .collect::<Vec<_>>();
    return json!({
        "labels": labels(&language),
        "data": {
            "loaded": tab.loaded,
            "loading": tab.loading,
            "error": tab.error,
            "tabId": tab.id,
            "path": tab.path,
            "entries": rows,
            "query": app.refs.state.reflog_query.get_untracked(),
            "page": {
                "loading": page.loading,
                "hasMore": page.has_more,
                "error": page.error,
            },
        },
    })
    .to_string();
}

/// Selection is separate from the row snapshot so clicking an entry never rebuilds its table.
pub(crate) fn selection_snapshot(app: &AppApi) -> String {
    let selected = app.refs.state.reflog_selection.get_untracked();
    let entries = app.refs.state.reflog_entries.get_untracked();
    let active_tab_id = app.session.tabs.with_untracked(|tabs| {
        tabs.get(app.session.active.get_untracked())
            .map(|tab| (tab.id, tab.path.clone()))
    });
    let index = selected.and_then(|selection| {
        let (tab_id, path) = active_tab_id.as_ref()?;
        if selection.tab_id != *tab_id || selection.path != *path {
            return None;
        }
        entries
            .get(selection.index)
            .filter(|entry| {
                selection.matches_entry(
                    selection.tab_id,
                    selection.path.as_str(),
                    selection.index,
                    entry,
                )
            })
            .map(|_| selection.index)
    });
    return json!({ "index": index }).to_string();
}

fn entry_for_action(app: &AppApi, key: &ReflogActionEntry) -> Option<git::ReflogEntry> {
    let tab_matches = app.session.tabs.with_untracked(|tabs| {
        tabs.get(app.session.active.get_untracked())
            .is_some_and(|tab| tab.id == key.tab_id && tab.path == key.path)
    });
    if !tab_matches {
        return None;
    }
    let entry = app
        .refs
        .state
        .reflog_entries
        .get_untracked()
        .get(key.index)
        .cloned()?;
    let current = ReflogEntryKey::new(key.tab_id, key.path.clone(), key.index, &entry);
    let expected = action_key(key);
    return (current == expected).then_some(entry);
}

fn action_key(key: &ReflogActionEntry) -> ReflogEntryKey {
    return ReflogEntryKey {
        tab_id: key.tab_id,
        path: key.path.clone(),
        index: key.index,
        sha: key.sha.clone(),
        action: key.action.clone(),
        summary: key.summary.clone(),
        timestamp: key.timestamp,
    };
}

fn select_entry(app: &AppApi, key: ReflogActionEntry) {
    let Some(entry) = entry_for_action(app, &key) else {
        return;
    };
    app.refs
        .select_reflog_entry(ReflogEntryKey::new(key.tab_id, key.path, key.index, &entry));
}

fn undo_entry(app: &AppApi, key: ReflogActionEntry) {
    if let Some(entry) = entry_for_action(app, &key) {
        app.refs.recovery.undo_reflog(key.tab_id, key.path, entry);
    }
}

fn context_menu(app: &AppApi, key: ReflogActionEntry, x: f32, y: f32) {
    let Some(entry) = entry_for_action(app, &key) else {
        return;
    };
    let language = app.settings.language.get_untracked().to_string();
    let undo = app.refs.recovery.clone();
    let search = app.search.clone();
    let history = app.history.clone();
    let copy_notice = app.refs.notice;
    let copy_language = app.settings.language;
    let undo_entry = entry.clone();
    let undo_path = key.path.clone();
    let tab_id_for_undo = key.tab_id;
    let items = vec![
        crate::ui::menu::action(i18n::t(&language, "reflog.undo"), true, move || {
            undo.undo_reflog(tab_id_for_undo, undo_path.clone(), undo_entry.clone())
        }),
        crate::ui::menu::action(i18n::t(&language, "menu.newBranchFromHere"), true, {
            let search = search.clone();
            let sha = entry.sha.clone();
            move || {
                search.open_form_from_tab(
                    key.tab_id,
                    crate::features::search::FormKind::NewBranch,
                    sha.clone(),
                )
            }
        }),
        crate::ui::menu::action(i18n::t(&language, "menu.showInHistory"), true, {
            let history = history.clone();
            let sha = entry.sha.clone();
            move || history.show_in_history(sha.clone())
        }),
        crate::ui::menu::divider(),
        crate::ui::menu::action(i18n::t(&language, "menu.copySha"), true, {
            let sha = entry.sha.clone();
            move || crate::shared::os::copy_text(copy_notice, copy_language, sha.clone())
        }),
        crate::ui::menu::action(i18n::t(&language, "menu.copyName"), true, {
            let short = entry.short.clone();
            move || crate::shared::os::copy_text(copy_notice, copy_language, short.clone())
        }),
    ];
    crate::ui::menu::popup_at(items, Point::new(Points(x), Points(y)));
}

fn select_file(app: &AppApi, payload: ReflogFileAction) {
    if entry_for_action(app, &payload.entry).is_none() {
        return;
    }
    app.refs
        .select_reflog_file(action_key(&payload.entry), payload.path);
}

fn file_context_menu(app: &AppApi, payload: ReflogFileContextAction) {
    if entry_for_action(app, &payload.entry).is_none() {
        return;
    }
    let key = action_key(&payload.entry);
    if app.refs.state.reflog_selection.get_untracked().as_ref() != Some(&key) {
        return;
    }
    let Some(relative) = payload
        .id
        .strip_prefix("file:")
        .or_else(|| payload.id.strip_prefix("directory:"))
    else {
        return;
    };
    let is_file = payload.id.starts_with("file:");
    let valid_path = app
        .refs
        .state
        .reflog_detail
        .get_untracked()
        .is_some_and(|detail| {
            matches!(detail, crate::features::refs::state::ReflogDetailState::Loaded { selection, files, .. }
                if selection == key && files.iter().any(|file| {
                    if is_file {
                        file.path == relative
                    } else {
                        file.path.starts_with(format!("{relative}/").as_str())
                    }
                }))
        });
    if !valid_path {
        return;
    }
    let absolute = std::path::Path::new(payload.entry.path.as_str())
        .join(relative)
        .to_string_lossy()
        .into_owned();
    let reveal = absolute.clone();
    let copy = absolute.clone();
    let open = absolute;
    let notice = app.refs.notice;
    let language = app.settings.language;
    let settings = app.settings.state.settings_state;
    let history = app.history.clone();
    let history_path = relative.to_string();
    let tab_id = key.tab_id;
    let sha = key.sha.clone();
    let menu_language = language.get_untracked().to_string();
    crate::ui::menu::popup_at(
        vec![
            crate::ui::menu::action(
                i18n::t(&menu_language, "files.revealInFinder"),
                true,
                move || crate::shared::os::reveal_path(notice, language, reveal.clone()),
            ),
            crate::ui::menu::action(i18n::t(&menu_language, "files.copyPath"), true, move || {
                crate::shared::os::copy_text(notice, language, copy.clone())
            }),
            crate::ui::menu::action(
                i18n::t(&menu_language, "files.openInEditor"),
                true,
                move || crate::shared::os::open_editor(notice, language, settings, open.clone()),
            ),
            crate::ui::menu::action(
                i18n::t(&menu_language, "shell.history"),
                is_file,
                move || history.show_file_history_at(tab_id, history_path.clone(), sha.clone()),
            ),
        ],
        Point::new(Points(payload.x), Points(payload.y)),
    );
}

pub(crate) fn inspector_action(app: &AppApi, action: String, value: String) {
    match action.as_str() {
        "copy-sha" => {
            let Ok(key) = serde_json::from_str::<ReflogActionEntry>(&value) else {
                return;
            };
            if entry_for_action(app, &key).is_some() {
                crate::shared::os::copy_text(app.refs.notice, app.settings.language, key.sha);
            }
        }
        "select-file" => {
            let Ok(payload) = serde_json::from_str::<ReflogFileAction>(&value) else {
                return;
            };
            select_file(app, payload);
        }
        "context-menu" => {
            let Ok(payload) = serde_json::from_str::<ReflogFileContextAction>(&value) else {
                return;
            };
            file_context_menu(app, payload);
        }
        _ => {}
    }
}

pub(crate) fn action(app: &AppApi, action: String, value: String) {
    match action.as_str() {
        "filter" => app.refs.state.reflog_query.set(value),
        "load-more" => app.refs.load_more_reflog(),
        "retry" => app.refs.retry_reflog_load(),
        "select" | "undo" => {
            let Ok(key) = serde_json::from_str::<ReflogActionEntry>(&value) else {
                return;
            };
            match action.as_str() {
                "select" => select_entry(app, key),
                "undo" => undo_entry(app, key),
                _ => {}
            }
        }
        "context-menu" => {
            let Ok(payload) = serde_json::from_str::<ReflogContextAction>(&value) else {
                return;
            };
            context_menu(app, payload.entry, payload.x, payload.y);
        }
        _ => {}
    }
}

/// Snapshot for the selected Reflog file Diff page.
pub(crate) fn diff_snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let labels: Map<String, Value> = [
        "reflog.backToList",
        "reflog.diffLoading",
        "reflog.diffFailed",
        "reflog.diffEmpty",
        "diff.openExternal",
        "diff.previousFile",
        "diff.nextFile",
        "diff.previousChange",
        "diff.nextChange",
        "diff.copy",
        "files.blame",
        "diff.switchToSplit",
        "diff.switchToUnified",
        "history.split",
        "history.unified",
        "diff.fold",
        "diff.unfold",
        "diff.wrap",
        "diff.showWhitespace",
        "diff.ignoreWhitespace",
        "diff.changePosition",
        "diff.noTextChanges",
        "diff.hiddenWhitespace",
    ]
    .into_iter()
    .map(|key| (key.to_string(), json!(i18n::t(&language, key))))
    .collect();
    let active = app.session.tabs.with_untracked(|tabs| {
        tabs.get(app.session.active.get_untracked())
            .map(|tab| (tab.id, tab.path.clone()))
    });
    let data = app
        .refs
        .state
        .reflog_file_diff
        .get_untracked()
        .and_then(|file_diff| {
            let (tab_id, path) = active.as_ref()?;
            if file_diff.selection.tab_id != *tab_id || file_diff.selection.path != *path {
                return None;
            }
            let options = app.history.diff.state.options.get_untracked();
            let (status, title, raw, displayed) = match file_diff.status.clone() {
                crate::features::refs::state::ReflogFileDiffStatus::Loading => (
                    "loading",
                    file_diff.selection.summary.clone(),
                    domain::diff::Patch::default(),
                    String::new(),
                ),
                crate::features::refs::state::ReflogFileDiffStatus::Failed => (
                    "failed",
                    file_diff.selection.summary.clone(),
                    domain::diff::Patch::default(),
                    String::new(),
                ),
                crate::features::refs::state::ReflogFileDiffStatus::Loaded { patch, raw_patch } => {
                    let title = match app.refs.state.reflog_detail.get_untracked() {
                        Some(crate::features::refs::state::ReflogDetailState::Loaded {
                            selection,
                            details,
                            ..
                        }) if selection == file_diff.selection => details.subject,
                        _ => file_diff.selection.summary.clone(),
                    };
                    let displayed_patch = if options.fold {
                        patch.raw.clone()
                    } else {
                        patch
                            .full_context
                            .clone()
                            .filter(|full| !full.trim().is_empty())
                            .unwrap_or_else(|| patch.raw.clone())
                    };
                    ("loaded", title, raw_patch, displayed_patch)
                }
            };
            let file_index = file_diff
                .files
                .iter()
                .position(|file| file.path == file_diff.path)
                .unwrap_or(0);
            let additions = raw.files.iter().map(|file| file.additions).sum::<u32>();
            let deletions = raw.files.iter().map(|file| file.deletions).sum::<u32>();
            let hunks = domain::stage::Sections::parse(raw.raw.as_str())
                .files
                .iter()
                .map(|file| file.hunks.len())
                .sum::<usize>();
            Some(json!({
                "status": status,
                "title": title,
                "fileName": file_diff.path,
                "patch": displayed,
                "preview": !raw.preview_files.is_empty(),
                "split": app.history.diff.state.split.get_untracked(),
                "fold": options.fold,
                "wrap": options.wrap,
                "whitespace": options.whitespace,
                "ignoreWhitespace": app.history.diff.state.ignore_whitespace.get_untracked(),
                "additions": additions,
                "deletions": deletions,
                "hunks": hunks,
                "fileIndex": file_index,
                "fileCount": file_diff.files.len(),
            }))
        });
    return json!({"labels": labels, "data": data}).to_string();
}

/// Dispatch Reflog Diff navigation and display preferences.
pub(crate) fn diff_action(app: &AppApi, action: &str, value: &str, enabled: bool) {
    match action {
        "back" => app.refs.return_to_reflog(),
        "previous-file" => app.refs.select_reflog_file_relative(-1),
        "next-file" => app.refs.select_reflog_file_relative(1),
        "copy-patch" => {
            if let Some(crate::features::refs::state::ReflogFileDiffState {
                status: crate::features::refs::state::ReflogFileDiffStatus::Loaded { raw_patch, .. },
                ..
            }) = app.refs.state.reflog_file_diff.get_untracked()
            {
                crate::shared::os::copy_text(
                    app.session.notice,
                    app.settings.language,
                    raw_patch.raw,
                );
            }
        }
        "layout" => app.history.diff.set_diff_split(enabled),
        "option" => match value {
            "fold" => app.history.diff.toggle_diff_option("fold"),
            "wrap" => app.history.diff.toggle_diff_option("wrap"),
            "whitespace" => app.history.diff.toggle_diff_option("whitespace"),
            "ignore-whitespace" => {
                app.history.diff.toggle_diff_option("ignore_whitespace");
                app.refs.reload_reflog_file_diff(
                    app.history.diff.state.ignore_whitespace.get_untracked(),
                );
            }
            _ => {}
        },
        _ => {}
    }
}
