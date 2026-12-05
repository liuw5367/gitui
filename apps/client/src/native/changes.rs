//! Snapshot and constrained actions for the TSX changelist panel.

use super::app::AppApi;
use crate::app::session::Tab;
use crate::i18n;
use serde_json::{Map, Value, json};

const LABEL_KEYS: &[&str] = &[
    "changelists.collapseAll",
    "changelists.create",
    "changelists.default",
    "changelists.delete",
    "changelists.deleteDefault",
    "changelists.deleteNamed",
    "changelists.dragHint",
    "changelists.expandAll",
    "changelists.files",
    "changelists.filter",
    "changelists.flat",
    "changelists.manage",
    "changelists.moveHere",
    "changelists.moveTo",
    "changelists.newName",
    "changelists.rename",
    "changelists.renameAction",
    "changelists.setActive",
    "changelists.setDefault",
    "changelists.title",
    "changelists.tree",
    "changes.deleteFile",
    "changes.discardAction",
    "changes.revert",
    "changes.stage",
    "changes.stageAll",
    "changes.summary",
    "changes.unstage",
    "changes.unstageAll",
    "common.cancel",
    "common.close",
    "common.copy",
    "conflicts.ours",
    "conflicts.theirs",
    "conflicts.title",
    "files.copyPath",
    "files.openInEditor",
    "files.revealInFinder",
    "history.clear",
    "history.backToList",
    "stash.backToChanges",
    "diff.switchToUnified",
    "diff.switchToSplit",
    "history.split",
    "history.unified",
    "diff.fold",
    "diff.unfold",
    "diff.wrap",
    "diff.showWhitespace",
    "diff.ignoreWhitespace",
    "diff.previousChange",
    "diff.nextChange",
    "diff.changePosition",
    "diff.noTextChanges",
    "diff.hiddenWhitespace",
    "diff.copy",
    "diff.moreActions",
    "diff.openExternal",
    "diff.showPatch",
    "diff.showPreview",
    "changes.selectFile",
    "stash.diffEmpty",
    "files.blame",
    "changes.stage",
    "changes.unstage",
    "changes.revert",
    "common.loading",
    "diff.editWorkingFile",
    "diff.reviewWorkingFile",
];

fn active_tab(api: &AppApi) -> Option<Tab> {
    api.session
        .tabs
        .with_untracked(|tabs| tabs.get(api.session.active.get_untracked()).cloned())
}

fn group_key(name: Option<&str>) -> String {
    name.map(|name| format!("list:{name}"))
        .unwrap_or_else(|| "default".to_owned())
}

fn group_name(key: &str) -> Option<String> {
    if key == "default" {
        None
    } else {
        key.strip_prefix("list:").map(str::to_owned)
    }
}

fn tree_item_json(item: &crate::ui::tree::TreeItem) -> Value {
    json!({
        "id": item.id.to_string(),
        "label": item.label.to_string(),
        "children": item.children.iter().map(tree_item_json).collect::<Vec<_>>(),
    })
}

fn group_snapshot(
    api: &AppApi,
    tab: &Tab,
    key: String,
    name: Option<String>,
    label: String,
    changes: Vec<&crate::app::session::ChangeEntry>,
    merge_empty_dirs: bool,
    compact_single_child: bool,
) -> Value {
    let mut changes = changes;
    changes.sort_by_key(|entry| entry.path.clone());
    let paths = changes
        .iter()
        .map(|entry| entry.path.clone())
        .collect::<Vec<_>>();
    let (tree, default_expanded) =
        crate::ui::tree::file_tree(paths.clone(), merge_empty_dirs, compact_single_child);
    let tree_key = (tab.id, name.clone());
    let expanded = api
        .changes
        .state
        .changelist_tree_expanded
        .with_untracked(|by_group| by_group.get(&tree_key).cloned())
        .unwrap_or(default_expanded);
    let collapsed = api
        .changes
        .state
        .collapsed_changelists
        .with_untracked(|by_repo| {
            by_repo
                .get(&tab.id)
                .is_some_and(|groups| groups.contains(&name))
        });
    let active = tab.active_changelist == name;
    let items = changes
        .into_iter()
        .map(|entry| {
            json!({
                "path": entry.path,
                "status": entry.status_letter().to_string(),
                "additions": entry.additions,
                "deletions": entry.deletions,
                "staged": entry.is_fully_staged(),
                "partial": entry.is_partially_staged(),
                "untracked": entry.untracked,
                "newFile": entry.untracked || entry.index == 'A',
            })
        })
        .collect::<Vec<_>>();
    json!({
        "id": key,
        "name": name,
        "label": label,
        "active": active,
        "collapsed": collapsed,
        "count": items.len(),
        "items": items,
        "tree": tree.iter().map(tree_item_json).collect::<Vec<_>>(),
        "expanded": expanded.iter().map(ToString::to_string).collect::<Vec<_>>(),
    })
}

pub(crate) fn snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels: Map<String, Value> = LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_owned(), json!(i18n::t(language.as_str(), key))))
        .collect();
    let tab = active_tab(api);
    let data = tab.map(|tab| {
        let settings = api.session.settings.get_untracked();
        let tree_options = crate::app::session::TreeOptions::from_settings(&settings);
        let mut names = vec![None];
        names.extend(tab.changelists.iter().map(|list| Some(list.name.clone())));
        let mut groups = names
            .into_iter()
            .map(|name| {
                let key = group_key(name.as_deref());
                let label = name
                    .clone()
                    .unwrap_or_else(|| i18n::t(language.as_str(), "changelists.default"));
                let changes = tab
                    .changes
                    .iter()
                    .filter(|entry| entry.changelist == name)
                    .collect::<Vec<_>>();
                group_snapshot(
                    api,
                    &tab,
                    key,
                    name,
                    label,
                    changes,
                    tree_options.merge_empty_dirs,
                    tree_options.compact_single_child,
                )
            })
            .collect::<Vec<_>>();
        groups.sort_by_key(|group| {
            let active = group["active"].as_bool().unwrap_or(false);
            let default = group["name"].is_null();
            if active {
                0
            } else if default {
                1
            } else {
                2
            }
        });
        let selected = tab
            .selected_change
            .and_then(|index| tab.changes.get(index))
            .map(|entry| entry.path.clone());
        let staged = tab.changes.iter().filter(|entry| entry.staged).count();
        let unstaged = tab
            .changes
            .iter()
            .filter(|entry| entry.has_unstaged_changes())
            .count();
        json!({
            "tabId": tab.id,
            "loaded": tab.loaded,
            "path": tab.path,
            "selectedPath": selected,
            "showTree": settings.file_tree,
            "groups": groups,
            "conflicts": tab.conflicts,
            "total": tab.changes.len(),
            "staged": staged,
            "unstaged": unstaged,
            "manageOpen": api.changes.state.changelist_open.get_untracked(),
            "renameTarget": api.changes.state.rename_changelist.get_untracked(),
            "renameValue": api.changes.state.rename_changelist_value.get_untracked(),
        })
    });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

/// Snapshot for the active Changes Diff page. It contains only display values; every
/// repository mutation remains behind `ChangesCommands` below.
pub(crate) fn diff_snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels: Map<String, Value> = LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_owned(), json!(i18n::t(language.as_str(), key))))
        .collect();
    let options = api.history.diff.state.options.get_untracked();
    let split = api.history.diff.state.split.get_untracked();
    let ignore_whitespace = api.history.diff.state.ignore_whitespace.get_untracked();
    let saved = api.changes.state.saved_editor.get_untracked();
    let data = active_tab(api).and_then(|tab| {
        let shared = |patch: &domain::diff::Patch, kind: &str, path: String| {
            let hunks = domain::stage::Sections::parse(patch.raw.as_str())
                .files
                .first()
                .map_or(0, |file| file.hunks.len());
            json!({
                "kind": kind,
                "tabId": tab.id,
                "path": path,
                "patch": patch.raw,
                "fullPatch": patch.full_context,
                "additions": patch.files.iter().map(|file| file.additions).sum::<u32>(),
                "deletions": patch.files.iter().map(|file| file.deletions).sum::<u32>(),
                "hunks": hunks,
                "preview": !patch.preview_files.is_empty(),
            })
        };
        let current = if let Some(stash) = tab.stash_diff.clone() {
            let mut data = shared(&stash.patch, "stash", stash.label);
            data["oid"] = json!(stash.oid);
            Some(data)
        } else {
            let selected = tab
                .selected_change
                .and_then(|index| tab.changes.get(index))
                .map(|entry| entry.path.clone())
                .or_else(|| {
                    saved
                        .as_ref()
                        .filter(|(id, _)| *id == tab.id)
                        .map(|(_, path)| path.clone())
                });
            selected.map(|path| {
                let mut data = shared(&tab.change_diff, "change", path.clone());
                data["hunkStaged"] = json!(tab.change_hunk_staged);
                data["loaded"] = json!(tab.loaded);
                let saved = saved
                    .as_ref()
                    .is_some_and(|(id, saved_path)| *id == tab.id && saved_path == &path);
                let has_draft = api
                    .changes
                    .state
                    .edits
                    .with_untracked(|drafts| drafts.contains_key(&(tab.id, path.clone())));
                let textual = tab.change_diff.preview_files.is_empty()
                    && (tab
                        .change_diff
                        .lines
                        .iter()
                        .any(|line| line.kind == domain::diff::DiffLineKind::Hunk)
                        || (ignore_whitespace && tab.change_diff.raw.is_empty()));
                let change_is_editable = tab.changes.iter().any(|entry| {
                    entry.path == path
                        && !tab.conflicts.contains(&path)
                        && entry.worktree != 'D'
                        && entry.index != 'D'
                });
                data["editSupported"] =
                    json!((saved || has_draft || textual) && change_is_editable);
                data["externalDiff"] = json!(
                    api.session
                        .settings
                        .with_untracked(|s| s.diff_tool != "builtin")
                );
                data
            })
        };
        current.map(|mut data| {
            data["split"] = json!(split);
            data["fold"] = json!(options.fold);
            data["wrap"] = json!(options.wrap);
            data["whitespace"] = json!(options.whitespace);
            data["ignoreWhitespace"] = json!(ignore_whitespace);
            let target = api.changes.state.tsx_editor_target.get_untracked();
            data["nativeEditor"] = json!(
                data["kind"] == "change"
                    && target.as_ref().is_some_and(|(id, path)| {
                        *id == tab.id && path == data["path"].as_str().unwrap_or_default()
                    })
            );
            data
        })
    });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn diff_action(api: &AppApi, action: &str, value: &str, index: usize, enabled: bool) {
    match action {
        "back" => {
            api.changes.state.tsx_editor_target.set(None);
            if let Some(tab) = active_tab(api) {
                if tab.stash_diff.is_some() {
                    api.changes.clear_stash_diff_at(tab.id);
                } else {
                    api.changes.clear_selected_change();
                }
            }
        }
        "edit-working-file" => {
            if let Some(tab) = active_tab(api) {
                api.changes
                    .state
                    .tsx_editor_target
                    .set(Some((tab.id, value.to_owned())));
            }
        }
        "review-diff" => api.changes.state.tsx_editor_target.set(None),
        "layout" => api.history.diff.set_diff_split(enabled),
        "option" => {
            let option = match value {
                "fold" => "fold",
                "wrap" => "wrap",
                "whitespace" => "whitespace",
                "ignore-whitespace" => "ignore_whitespace",
                _ => return,
            };
            api.history.diff.toggle_diff_option(option);
            if option == "ignore_whitespace" {
                if let Some(tab) = active_tab(api) {
                    if let Some(stash) = tab.stash_diff {
                        api.changes.reload_stash_diff_at(
                            tab.id,
                            stash.oid,
                            api.history.diff.state.ignore_whitespace.get_untracked(),
                        );
                    } else {
                        api.changes.reload_selected_diff(
                            api.history.diff.state.ignore_whitespace.get_untracked(),
                        );
                    }
                }
            }
        }
        "stage-hunk" | "unstage-hunk" => api.changes.apply_piece(
            index,
            action == "unstage-hunk",
            api.history.diff.state.ignore_whitespace.get_untracked(),
        ),
        "discard-hunk" => api.changes.discard_hunk(
            index,
            api.history.diff.state.ignore_whitespace.get_untracked(),
        ),
        "open-external" => {
            if let Some(tab) = active_tab(api) {
                api.changes.open_external_diff(tab.id, value.to_owned());
            }
        }
        "open-blame" => api.changes.open_blame(value.to_owned()),
        "copy-patch" => {
            crate::shared::os::copy_text(api.session.notice, api.session.language, value.to_owned())
        }
        "open-editor" | "reveal-path" | "copy-path" => {
            let Some(tab) = active_tab(api) else {
                return;
            };
            let path = format!("{}/{}", tab.path.trim_end_matches('/'), value);
            match action {
                "open-editor" => crate::shared::os::open_editor(
                    api.session.notice,
                    api.session.language,
                    api.session.settings,
                    path,
                ),
                "reveal-path" => {
                    crate::shared::os::reveal_path(api.session.notice, api.session.language, path)
                }
                _ => crate::shared::os::copy_text(api.session.notice, api.session.language, path),
            }
        }
        _ => {}
    }
}

pub(crate) fn action(api: &AppApi, action: &str, value: &str, second: &str, enabled: bool) {
    match action {
        "stage-all" => api.changes.stage_all(),
        "unstage-all" => api.changes.unstage_all(),
        "select-file" => api.changes.select_change_path(value.to_owned()),
        "set-stage" => api.changes.set_stage_path(value.to_owned(), enabled),
        "stage-list" => api.changes.stage_changelist(group_name(value), enabled),
        "stage-directory" => {
            api.changes
                .stage_directory(value.to_owned(), group_name(second), enabled)
        }
        "move-file" => api
            .changes
            .move_to_changelist(value.to_owned(), group_name(second)),
        "set-active" => api.changes.set_active_changelist(group_name(value)),
        "collapse-group" => {
            let Some(tab) = active_tab(api) else {
                return;
            };
            let name = group_name(value);
            api.changes.state.collapsed_changelists.update(|by_repo| {
                let groups = by_repo.entry(tab.id).or_default();
                if enabled {
                    groups.insert(name);
                } else {
                    groups.remove(&name);
                }
            });
        }
        "collapse-all" => {
            let Some(tab) = active_tab(api) else {
                return;
            };
            let names = std::iter::once(None)
                .chain(tab.changelists.iter().map(|list| Some(list.name.clone())))
                .collect::<std::collections::BTreeSet<_>>();
            api.changes.state.collapsed_changelists.update(|by_repo| {
                let groups = by_repo.entry(tab.id).or_default();
                if enabled {
                    groups.extend(names);
                } else {
                    groups.retain(|name| !names.contains(name));
                }
            });
        }
        "tree-expanded" => {
            let Some(tab) = active_tab(api) else {
                return;
            };
            let Some(name) = group_name(value) else {
                api.changes
                    .state
                    .changelist_tree_expanded
                    .update(|by_group| {
                        if let Ok(expanded) = serde_json::from_str::<Vec<String>>(second) {
                            by_group.insert(
                                (tab.id, None),
                                expanded.into_iter().map(Into::into).collect(),
                            );
                        }
                    });
                return;
            };
            api.changes
                .state
                .changelist_tree_expanded
                .update(|by_group| {
                    if let Ok(expanded) = serde_json::from_str::<Vec<String>>(second) {
                        by_group.insert(
                            (tab.id, Some(name)),
                            expanded.into_iter().map(Into::into).collect(),
                        );
                    }
                });
        }
        "resolve-conflict" => api
            .merge
            .resolve_conflict(value.to_owned(), second == "ours"),
        "discard-file" => {
            if let Some(index) = active_tab(api)
                .and_then(|tab| tab.changes.iter().position(|entry| entry.path == value))
            {
                api.changes.discard_change(index);
            }
        }
        "delete-new-file" => api.changes.delete_new_file(value.to_owned()),
        "open-external-diff" => {
            if let Some(tab) = active_tab(api) {
                api.changes.open_external_diff(tab.id, value.to_owned());
            }
        }
        "open-blame" => api.changes.open_blame(value.to_owned()),
        "open-editor" | "reveal-path" | "copy-path" => {
            let Some(tab) = active_tab(api) else {
                return;
            };
            let path = format!("{}/{}", tab.path.trim_end_matches('/'), value);
            match action {
                "open-editor" => crate::shared::os::open_editor(
                    api.session.notice,
                    api.session.language,
                    api.session.settings,
                    path,
                ),
                "reveal-path" => {
                    crate::shared::os::reveal_path(api.session.notice, api.session.language, path)
                }
                _ => crate::shared::os::copy_text(api.session.notice, api.session.language, path),
            }
        }
        "manage-open" => api
            .changes
            .state
            .changelist_open
            .set(!api.changes.state.changelist_open.get_untracked()),
        "set-manage-open" => api.changes.state.changelist_open.set(enabled),
        "open-rename" => api.changes.open_rename_changelist(value.to_owned()),
        "rename-value" => api
            .changes
            .state
            .rename_changelist_value
            .set(value.to_owned()),
        "rename-cancel" => api.changes.close_rename_changelist(),
        "rename-submit" => {
            if api.changes.rename_changelist() {
                api.changes.close_rename_changelist();
            }
        }
        "create-list" => api.changes.create_changelist(value.to_owned()),
        "delete-list" => api.changes.delete_changelist(value.to_owned()),
        _ => {}
    }
}
