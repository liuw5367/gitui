//! Command palette snapshots and actions for the TSX host.

use super::app::AppApi;
use crate::features::search::form_dialog::{FormKind, FormState};
use crate::features::search::view::{self, RepoSource, Row};
use crate::i18n;
use nsh_core::prelude::*;
use serde_json::{Map, Value, json};

pub(crate) fn palette_snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let open_paths = app
        .session
        .tabs
        .get_untracked()
        .iter()
        .map(|tab| tab.path.clone())
        .collect::<Vec<_>>();
    let recent_paths = app
        .session
        .recent
        .get_untracked()
        .iter()
        .map(|entry| entry.path.clone())
        .collect::<Vec<_>>();
    let rows = view::rows(
        app.search.state.palette_query.get_untracked().as_str(),
        language.as_str(),
        &open_paths,
        &recent_paths,
        &app.settings.state.scan_selected.get_untracked(),
    );
    let commands = view::commands();
    let rows = rows
        .into_iter()
        .enumerate()
        .map(|(index, row)| match row {
            Row::Repo { path, open, source } => json!({
                "index": index,
                "group": match source {
                    RepoSource::Open => "palette.groupOpen",
                    RepoSource::Recent => "palette.groupRecent",
                    RepoSource::Scanned => "palette.groupScanned",
                },
                "kind": "repo",
                "label": path.rsplit('/').next().unwrap_or(path.as_str()),
                "hint": path,
                "icon": match source {
                    RepoSource::Open => "folder",
                    RepoSource::Recent if open => "folder",
                    RepoSource::Recent => "clock",
                    RepoSource::Scanned => "search",
                },
                "open": open,
            }),
            Row::Command(id) => {
                let Some(command) = commands.iter().find(|command| command.id == id) else {
                    return json!({ "index": index, "kind": "invalid" });
                };
                json!({
                    "index": index,
                    "group": "palette.groupCommands",
                    "kind": "command",
                    "id": id,
                    "label": i18n::t(&language, command.key),
                    "hint": i18n::t(&language, "palette.commandHint"),
                    "icon": command_icon(id),
                    "shortcut": command.shortcut,
                })
            }
        })
        .collect::<Vec<_>>();
    let label_keys = [
        "palette.placeholder",
        "palette.groupOpen",
        "palette.groupRecent",
        "palette.groupScanned",
        "palette.groupCommands",
        "palette.empty",
        "palette.emptyHint",
        "palette.navigate",
        "palette.openSelected",
        "palette.close",
    ];
    let labels = label_keys
        .into_iter()
        .map(|key| (key.to_string(), json!(i18n::t(&language, key))))
        .collect::<Map<String, serde_json::Value>>();
    return json!({
        "open": app.search.state.palette_open.get_untracked(),
        "query": app.search.state.palette_query.get_untracked(),
        "selected": app.search.state.palette_selected.get_untracked(),
        "rows": rows,
        "labels": labels,
    })
    .to_string();
}

pub(crate) fn palette_action(app: &AppApi, action: String, index: f64, value: String) {
    match action.as_str() {
        "query" => {
            app.search.state.palette_query.set(value);
            app.search.state.palette_selected.set(0);
        }
        "activate" if index.is_finite() && index >= 0.0 => {
            app.search.activate_row(index as usize);
        }
        "close" => app.search.state.palette_open.set(false),
        _ => {}
    }
}

pub(crate) fn form_snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let Some(form) = app.search.state.form.get_untracked() else {
        return json!({ "open": false }).to_string();
    };
    let kind = form.kind;
    let ssh_for_new_remotes = app
        .settings
        .state
        .settings_state
        .get_untracked()
        .ssh_for_new_remotes;
    let mut remotes = Vec::new();
    if kind == FormKind::NewTag {
        remotes = app.session.tabs.with_untracked(|tabs| {
            let tab = match form.target_tab_id {
                Some(id) => tabs.iter().find(|tab| tab.id == id),
                None => tabs.get(app.session.active.get_untracked()),
            };
            tab.map(|tab| tab.refs.remotes.clone()).unwrap_or_default()
        });
    }
    let first_label = kind.first_label();
    let first_placeholder = if kind == FormKind::AddRemote && ssh_for_new_remotes {
        "form.placeholders.remoteSshUrl"
    } else {
        kind.placeholder(first_label)
    };
    let second = kind.second_label().map(|label| {
        json!({
            "label": i18n::t(&language, label),
            "placeholder": i18n::t(&language, kind.placeholder(label)),
            "value": form.second,
        })
    });
    let third = if kind == FormKind::NewTag && form.flag {
        Some(json!({
            "label": i18n::t(&language, "form.message"),
            "placeholder": i18n::t(&language, "form.placeholders.tagMessage"),
            "value": form.third,
        }))
    } else if kind == FormKind::NewWorktree && form.flag {
        kind.third_label().map(|label| {
            json!({
                "label": i18n::t(&language, label),
                "placeholder": i18n::t(&language, kind.placeholder(label)),
                "value": form.third,
            })
        })
    } else {
        None
    };
    let flag_label = if form.track_upstream {
        None
    } else {
        kind.flag_label()
    };
    let selected_stash_count = form.selected_stash_paths().len();
    let stash_files = form
        .stash_paths
        .iter()
        .map(|(path, untracked)| {
            let label = if *untracked {
                i18n::with_arguments(&language, "stash.untrackedFile", &[("path", path.clone())])
            } else {
                path.clone()
            };
            json!({
                "path": path,
                "label": label,
                "untracked": untracked,
                "checked": form.stash_selected_paths.contains(path),
                "disabled": *untracked && !form.flag,
            })
        })
        .collect::<Vec<_>>();
    let invalid_tag_remote = form
        .tag_push_remote
        .as_ref()
        .is_some_and(|remote| !remotes.contains(remote));
    let confirm_key = if kind == FormKind::NewTag && form.tag_push_remote.is_some() {
        "form.createAndPushTag"
    } else {
        kind.confirm()
    };
    let labels = [
        "common.cancel",
        "common.close",
        "form.annotatedHelp",
        "form.pushTagAfter",
        "sync.pushRemote",
        "worktree.choosePath",
        "stash.selectAll",
        "stash.clearSelection",
        "stash.noChangedFiles",
        "stash.selectFiles",
    ]
    .into_iter()
    .map(|key| (key.to_string(), json!(i18n::t(&language, key))))
    .collect::<Map<String, Value>>();
    let stash_selected_label = i18n::with_arguments(
        &language,
        "stash.selectFiles",
        &[("count", selected_stash_count.to_string())],
    );
    return json!({
        "open": true,
        "kind": form_kind_id(kind),
        "title": i18n::t(&language, kind.title()),
        "confirm": i18n::t(&language, confirm_key),
        "first": {
            "label": i18n::t(&language, first_label),
            "placeholder": i18n::t(&language, first_placeholder),
            "value": form.first,
        },
        "second": second,
        "third": third,
        "flag": flag_label.map(|label| json!({
            "label": i18n::t(&language, label),
            "checked": form.flag,
        })),
        "trackUpstream": form.track_upstream,
        "tagPushEnabled": form.tag_push_remote.is_some(),
        "tagPushRemote": form.tag_push_remote,
        "tagPushDisabled": remotes.is_empty(),
        "remotes": remotes,
        "stashFiles": stash_files,
        "stashSelectedCount": selected_stash_count,
        "stashSelectedLabel": stash_selected_label,
        "stashCanSelectAll": form.stash_paths.iter().any(|(_, untracked)| !*untracked || form.flag),
        "stashCanClear": selected_stash_count > 0,
        "error": form.error,
        "confirmDisabled": (kind == FormKind::StashSelectedFiles && selected_stash_count == 0)
            || invalid_tag_remote,
        "labels": labels,
    })
    .to_string();
}

pub(crate) fn form_action(app: &AppApi, action: String, value: String, enabled: bool) {
    match action.as_str() {
        "cancel" => app.search.cancel_form(),
        "submit" => {
            if let Some(form) = app.search.state.form.get_untracked() {
                app.search.submit_form(form, &app.refs);
            }
        }
        "field" => {
            if let Ok(payload) = serde_json::from_str::<Value>(&value) {
                let field = payload
                    .get("field")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let next = payload
                    .get("value")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                app.search.state.form.update(|form| {
                    if let Some(form) = form {
                        match field {
                            "first" => form.first = next,
                            "second" => form.second = next,
                            "third" => form.third = next,
                            _ => return,
                        }
                        form.error = None;
                    }
                });
            }
        }
        "flag" => app.search.state.form.update(|form| {
            if let Some(form) = form {
                if form.kind.flag_label().is_some() {
                    form.flag = enabled;
                    form.error = None;
                }
            }
        }),
        "tag-push-toggle" => {
            let available = form_remotes(app);
            app.search.state.form.update(|form| {
                if let Some(form) = form.as_mut().filter(|form| form.kind == FormKind::NewTag) {
                    form.tag_push_remote = if enabled {
                        available
                            .iter()
                            .find(|remote| remote.as_str() == "origin")
                            .or_else(|| available.first())
                            .cloned()
                    } else {
                        None
                    };
                    form.error = None;
                }
            });
        }
        "tag-push-remote" => {
            let available = form_remotes(app);
            app.search.state.form.update(|form| {
                if let Some(form) = form.as_mut().filter(|form| form.kind == FormKind::NewTag)
                    && available.contains(&value)
                {
                    form.tag_push_remote = Some(value);
                    form.error = None;
                }
            });
        }
        "stash-select" => app.search.state.form.update(|form| {
            if let Some(form) = form
                .as_mut()
                .filter(|form| form.kind == FormKind::StashSelectedFiles)
                && form.stash_paths.iter().any(|(path, _)| path == &value)
            {
                if enabled {
                    form.stash_selected_paths.insert(value);
                } else {
                    form.stash_selected_paths.remove(&value);
                }
                form.error = None;
            }
        }),
        "stash-select-all" => app.search.state.form.update(|form| {
            if let Some(form) = form
                .as_mut()
                .filter(|form| form.kind == FormKind::StashSelectedFiles)
            {
                form.stash_selected_paths = form
                    .stash_paths
                    .iter()
                    .filter(|(_, untracked)| !*untracked || form.flag)
                    .map(|(path, _)| path.clone())
                    .collect();
            }
        }),
        "stash-clear" => app.search.state.form.update(|form| {
            if let Some(form) = form
                .as_mut()
                .filter(|form| form.kind == FormKind::StashSelectedFiles)
            {
                form.stash_selected_paths.clear();
            }
        }),
        "browse-path" => browse_worktree_path(app),
        _ => {}
    }
}

fn form_remotes(app: &AppApi) -> Vec<String> {
    let form = app.search.state.form.get_untracked();
    let Some(form) = form.filter(|form| form.kind == FormKind::NewTag) else {
        return Vec::new();
    };
    return app.session.tabs.with_untracked(|tabs| {
        match form.target_tab_id {
            Some(id) => tabs.iter().find(|tab| tab.id == id),
            None => tabs.get(app.session.active.get_untracked()),
        }
        .map(|tab| tab.refs.remotes.clone())
        .unwrap_or_default()
    });
}

fn browse_worktree_path(app: &AppApi) {
    let state = app.search.state.form;
    let Some(form) = state
        .get_untracked()
        .filter(|form| form.kind == FormKind::NewWorktree)
    else {
        return;
    };
    let target_tab_id = form.target_tab_id;
    let answer = pick_paths(nsh_core::file_dialog::OpenDialog::folders());
    spawn(async move {
        let Ok(Some(paths)) = answer.await else {
            return;
        };
        let Some(path) = paths.first() else {
            return;
        };
        state.update(|current| {
            if let Some(current) = current.as_mut().filter(|current| {
                current.kind == FormKind::NewWorktree && current.target_tab_id == target_tab_id
            }) {
                current.first = path.display().to_string();
                current.error = None;
            }
        });
    });
}

fn form_kind_id(kind: FormKind) -> &'static str {
    match kind {
        FormKind::NewBranch => "new-branch",
        FormKind::NewTag => "new-tag",
        FormKind::AddRemote => "add-remote",
        FormKind::NewStash => "new-stash",
        FormKind::StashSelectedFiles => "stash-selected-files",
        FormKind::RenameBranch => "rename-branch",
        FormKind::EditRemote => "edit-remote",
        FormKind::Identity => "identity",
        FormKind::NewWorktree => "new-worktree",
    }
}

fn command_icon(id: &str) -> &'static str {
    match id {
        "open" | "repoManager" => "folder",
        "openPalette" => "search",
        "closeTab" => "file",
        "refresh" => "refresh",
        "history" => "clock",
        "changes" => "diff",
        "inspector" => "sidebar",
        "compare" => "split",
        "fetch" | "pull" => "down",
        "push" => "up",
        "toggleLanguage" => "globe",
        "toggleTheme" => "sparkle",
        "settings" => "gear",
        _ => "search",
    }
}
