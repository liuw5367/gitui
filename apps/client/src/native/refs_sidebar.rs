//! Refs 左侧引用树的 TSX 数据快照和既有命令分发。

use super::app::AppApi;
use crate::i18n;
use serde_json::{Map, Value, json};

pub(crate) fn snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let labels = [
        "sidebar.branches",
        "sidebar.remotes",
        "sidebar.tags",
        "sidebar.stashes",
        "sidebar.submodules",
        "sidebar.worktrees",
        "sidebar.expandGroup",
        "sidebar.collapseGroup",
        "sidebar.expandAllDescendants",
        "sidebar.collapseAllDescendants",
        "sidebar.empty",
        "remote.fetch",
        "remote.editUrl",
        "remote.copyName",
        "remote.copyUrl",
        "remote.remove",
        "remote.checkoutAsNew",
        "remote.compareCurrent",
        "remote.mergeInto",
        "remote.rebaseCurrent",
        "remote.pullIntoCurrent",
        "remote.deleteBranch",
        "branch.menuCheckout",
        "branch.checkout",
        "branch.current",
        "branch.newFrom",
        "branch.compareCurrent",
        "branch.rebaseCurrentOnto",
        "branch.mergeNamedIntoCurrent",
        "branch.newTag",
        "branch.rename",
        "branch.deleteMenu",
        "branch.copyName",
        "branch.pushBranch",
        "tag.pushTag",
        "tag.copyName",
        "tag.deleteTag",
        "stash.stashChanges",
        "stash.stashSelectedFiles",
        "stash.apply",
        "stash.pop",
        "stash.drop",
        "stash.showDiff",
        "stash.copyName",
        "submodule.update",
        "submodule.updateLatest",
        "submodule.syncUrl",
        "submodule.open",
        "submodule.stageChange",
        "submodule.remove",
        "submodule.copyPath",
        "submodule.updateAll",
        "submodule.clean",
        "submodule.changed",
        "submodule.dirty",
        "submodule.uninitialized",
        "worktree.openNewWindow",
        "worktree.new",
        "worktree.remove",
        "worktree.prune",
        "form.newBranch",
        "remote.addRemote",
        "tag.newTag",
        "worktree.detached",
        "common.loading",
        "common.copy",
        "menu.copyPath",
        "menu.reveal",
    ]
    .into_iter()
    .map(|key| {
        let value = i18n::t(&language, key);
        (key.to_string(), json!(value))
    })
    .collect::<Map<String, Value>>();
    let active = app.session.active.get_untracked();
    let snapshot = app.session.tabs.with_untracked(|tabs| {
            let Some(tab) = tabs.get(active) else {
                return json!({
                    "loaded": false,
                    "loading": false,
                    "error": null,
                    "tabId": 0,
                    "groups": [],
                });
            };
            if !tab.loaded {
                return json!({
                    "loaded": false,
                    "loading": tab.loading,
                    "error": tab.error,
                    "tabId": tab.id,
                    "groups": [],
                    "labels": labels,
                });
            }
            let refs = &tab.refs;
            let mut branches = refs.branches.clone();
            branches.sort_by(|left, right| {
                left.name
                    .to_lowercase()
                    .cmp(&right.name.to_lowercase())
                    .then_with(|| left.name.cmp(&right.name))
            });
            let remote_infos = if refs.remote_info.is_empty() {
                refs.remotes
                    .iter()
                    .map(|name| {
                        let url = tab
                            .remote_urls
                            .iter()
                            .find(|(remote, _)| remote == name)
                            .map(|(_, url)| url.clone())
                            .into_iter()
                            .collect::<Vec<_>>();
                        git::RemoteInfo {
                            name: name.clone(),
                            fetch_urls: url.clone(),
                            push_urls: url,
                        }
                    })
                    .collect::<Vec<_>>()
            } else {
                refs.remote_info.clone()
            };
            let mut remote_infos = remote_infos;
            remote_infos.sort_by(|left, right| {
                left.name
                    .to_lowercase()
                    .cmp(&right.name.to_lowercase())
                    .then_with(|| left.name.cmp(&right.name))
            });
            let remotes = remote_infos
                .iter()
                .map(|remote| {
                    let mut remote_branches = refs
                        .remote_branches
                        .iter()
                        .filter(|branch| branch.remote == remote.name)
                        .map(|branch| branch.name.clone())
                        .collect::<Vec<_>>();
                    remote_branches.sort_by(|left, right| {
                        left.to_lowercase()
                            .cmp(&right.to_lowercase())
                            .then_with(|| left.cmp(right))
                    });
                    json!({
                        "name": remote.name,
                        "fetchUrl": remote.fetch_urls.first().cloned().unwrap_or_default(),
                        "branches": remote_branches,
                    })
                })
                .collect::<Vec<_>>();
            let mut tags = refs.tags.clone();
            let mut remote_tags = tab
                .remote_tags
                .iter()
                .filter(|(remote, _)| refs.remotes.contains(remote))
                .flat_map(|(_, tags)| tags.iter())
                .filter(|tag| !tab.hidden_remote_tags.contains(&tag.name))
                .map(|tag| (tag.name.clone(), tag.target.clone()))
                .collect::<Vec<_>>();
            remote_tags.sort_by(|left, right| left.0.cmp(&right.0));
            for (tag, _) in &remote_tags {
                if !tags.contains(tag) {
                    tags.push(tag.clone());
                }
            }
            tags.sort_by(|left, right| {
                left.to_lowercase()
                    .cmp(&right.to_lowercase())
                    .then_with(|| left.cmp(right))
            });
            let tags = tags
                .into_iter()
                .map(|name| {
                    let local = refs.tags.contains(&name);
                    let remote_target = remote_tags
                        .iter()
                        .find(|(tag, _)| tag == &name)
                        .map(|(_, target)| target.clone());
                    let remote = remote_target.is_some();
                    json!({ "name": name, "remote": remote, "local": local, "target": remote_target })
                })
                .collect::<Vec<_>>();
            let mut stashes = refs.stashes.clone();
            stashes.sort_by(|left, right| {
                left.summary
                    .to_lowercase()
                    .cmp(&right.summary.to_lowercase())
                    .then_with(|| left.summary.cmp(&right.summary))
                    .then_with(|| left.oid.cmp(&right.oid))
            });
            let stashes = stashes
                .iter()
                .map(|stash| json!({ "reference": stash.reference, "oid": stash.oid, "summary": stash.summary }))
                .collect::<Vec<_>>();
            let mut submodules = refs.submodules.clone();
            submodules.sort_by(|left, right| {
                left.path
                    .to_lowercase()
                    .cmp(&right.path.to_lowercase())
                    .then_with(|| left.path.cmp(&right.path))
            });
            let submodules = submodules
                .iter()
                .map(|module| json!({
                    "path": module.path,
                    "initialized": module.initialized,
                    "dirty": module.dirty,
                    "branch": module.branch,
                    "canStage": module.initialized && module.current_oid != module.index_oid,
                    "status": if !module.initialized { "uninitialized" } else if module.dirty { "dirty" } else if module.current_oid != module.index_oid { "changed" } else { "clean" },
                }))
                .collect::<Vec<_>>();
            let mut worktrees = refs.worktrees.clone();
            worktrees.sort_by(|left, right| {
                left.path
                    .to_lowercase()
                    .cmp(&right.path.to_lowercase())
                    .then_with(|| left.path.cmp(&right.path))
            });
            let worktrees = worktrees
                .iter()
                .map(|worktree| json!({
                    "path": worktree.path,
                    "name": std::path::Path::new(&worktree.path).file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_else(|| worktree.path.clone()),
                    "branch": worktree.branch,
                    "main": worktree.main,
                    "locked": worktree.locked,
                    "prunable": worktree.prunable,
                    "exists": worktree.exists,
                    "dirty": worktree.dirty,
                    "open": app.refs.worktree_is_open(&worktree.path),
                }))
                .collect::<Vec<_>>();
            let changed_paths = tab
                .changes
                .iter()
                .map(|change| json!({ "path": change.path, "untracked": change.untracked }))
                .collect::<Vec<_>>();
            return json!({
                "loaded": true,
                "loading": false,
                "error": null,
                "tabId": tab.id,
                "branch": tab.branch,
                "canRebase": matches!(&tab.head, git::HeadState::Branch(_))
                    && tab.operation == git::Operation::None
                    && tab.status.is_empty(),
                "hasRemotes": !refs.remotes.is_empty(),
                "collapsed": tab.sidebar_collapsed,
                "branches": branches.iter().map(|branch| json!({
                    "name": branch.name,
                    "current": branch.current,
                    "ahead": branch.ahead,
                    "behind": branch.behind,
                })).collect::<Vec<_>>(),
                "remotes": remotes,
                "tags": tags,
                "stashes": stashes,
                "submodules": submodules,
                "worktrees": worktrees,
                "changedPaths": changed_paths,
                "hasPrunable": refs.worktrees.iter().any(|worktree| worktree.prunable && !worktree.locked),
            });
        });
    return json!({ "labels": labels, "data": snapshot }).to_string();
}

pub(crate) fn action(app: &AppApi, action: String, tab_id: f64, value: String) {
    let tab_id = tab_id as u64;
    match action.as_str() {
        "toggle-fold" => app.refs.toggle_sidebar_fold(tab_id, value),
        "set-expanded" => {
            let Ok(payload) = serde_json::from_str::<Value>(&value) else {
                return;
            };
            let keys = payload
                .get("known")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect::<Vec<_>>();
            let expanded = payload
                .get("expanded")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect::<std::collections::HashSet<_>>();
            let (expanded_keys, collapsed_keys): (Vec<_>, Vec<_>) =
                keys.into_iter().partition(|key| expanded.contains(key));
            app.refs.set_sidebar_folds(tab_id, expanded_keys, false);
            app.refs.set_sidebar_folds(tab_id, collapsed_keys, true);
        }
        "select" | "activate" => {
            let Ok(payload) = serde_json::from_str::<Value>(&value) else {
                return;
            };
            let kind = payload
                .get("kind")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let item = payload
                .get("value")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let remote = payload
                .get("remote")
                .and_then(Value::as_str)
                .unwrap_or_default();
            match kind {
                "branch" => app
                    .refs
                    .history
                    .show_reference_at(tab_id, format!("refs/heads/{item}")),
                "remote-branch" => app
                    .refs
                    .history
                    .show_reference_at(tab_id, format!("refs/remotes/{remote}/{item}")),
                "tag" => {
                    let remote_target = app.session.tabs.with_untracked(|tabs| {
                        tabs.iter()
                            .find(|tab| tab.id == tab_id)
                            .and_then(|tab| {
                                tab.remote_tags
                                    .values()
                                    .flatten()
                                    .find(|tag| tag.name == item)
                            })
                            .map(|tag| tag.target.clone())
                    });
                    let has_local = app.session.tabs.with_untracked(|tabs| {
                        tabs.iter()
                            .find(|tab| tab.id == tab_id)
                            .is_some_and(|tab| tab.refs.tags.contains(&item))
                    });
                    if has_local {
                        app.refs
                            .history
                            .show_reference_at(tab_id, format!("refs/tags/{item}"));
                    } else if let Some(sha) = remote_target {
                        app.refs.history.show_commit_at(tab_id, sha);
                    }
                }
                "stash" => app.refs.history.show_commit_at(tab_id, item),
                "submodule" => {
                    let initialized = app.session.tabs.with_untracked(|tabs| {
                        tabs.iter()
                            .find(|tab| tab.id == tab_id)
                            .and_then(|tab| {
                                tab.refs
                                    .submodules
                                    .iter()
                                    .find(|module| module.path == item)
                            })
                            .is_some_and(|module| module.initialized)
                    });
                    if initialized {
                        app.refs.open_submodule_at(tab_id, item);
                    }
                }
                _ => {}
            }
        }
        "show-branch" => app
            .refs
            .history
            .show_reference_at(tab_id, format!("refs/heads/{value}")),
        "show-remote-branch" => app
            .refs
            .history
            .show_reference_at(tab_id, format!("refs/remotes/{value}")),
        "show-tag" => app
            .refs
            .history
            .show_reference_at(tab_id, format!("refs/tags/{value}")),
        "show-stash" => app.refs.show_stash_diff_at(tab_id, value),
        "open-submodule" => app.refs.open_submodule_at(tab_id, value),
        "open-worktree" => app.refs.open_worktree_window_at(tab_id, value),
        "new-branch" => {
            let from = app.session.tabs.with_untracked(|tabs| {
                tabs.iter()
                    .find(|tab| tab.id == tab_id)
                    .map(|tab| tab.branch.clone())
                    .unwrap_or_default()
            });
            app.search.open_form_from_tab(
                tab_id,
                crate::features::search::FormKind::NewBranch,
                from,
            );
        }
        "add-remote" => app.search.open_form_from_tab(
            tab_id,
            crate::features::search::FormKind::AddRemote,
            String::new(),
        ),
        "new-tag" => app.search.open_form_from_tab(
            tab_id,
            crate::features::search::FormKind::NewTag,
            String::new(),
        ),
        "stash-changes" => app.search.open_form_from_tab(
            tab_id,
            crate::features::search::FormKind::NewStash,
            String::new(),
        ),
        "stash-selected" => {
            let paths = app.session.tabs.with_untracked(|tabs| {
                tabs.iter()
                    .find(|tab| tab.id == tab_id)
                    .map(|tab| {
                        tab.changes
                            .iter()
                            .map(|change| (change.path.clone(), change.untracked))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default()
            });
            app.search.open_stash_selected_from_tab(tab_id, paths);
        }
        "new-worktree" => app.refs.new_worktree_form_at(tab_id),
        "prune-worktrees" => app.refs.prune_worktrees_at(tab_id),
        "update-all-submodules" => {
            let paths = app.session.tabs.with_untracked(|tabs| {
                tabs.iter()
                    .find(|tab| tab.id == tab_id)
                    .map(|tab| {
                        tab.refs
                            .submodules
                            .iter()
                            .map(|module| module.path.clone())
                            .collect()
                    })
                    .unwrap_or_default()
            });
            app.refs.update_all_submodules_at(tab_id, paths);
        }
        "item-action" => {
            let Ok(payload) = serde_json::from_str::<Value>(&value) else {
                return;
            };
            let kind = payload
                .get("kind")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let selected_action = payload
                .get("action")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let item = payload
                .get("value")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let reference = payload
                .get("reference")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let target = payload
                .get("target")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let remote = payload
                .get("remote")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let current_branch = app.session.tabs.with_untracked(|tabs| {
                tabs.iter()
                    .find(|tab| tab.id == tab_id)
                    .map(|tab| tab.branch.clone())
                    .unwrap_or_default()
            });
            match (kind, selected_action) {
                ("branch", "branch-checkout") => app.refs.checkout_branch_at(tab_id, item),
                ("branch", "branch-checkout-as-new") => {
                    app.refs.checkout_new_branch(item.clone(), item)
                }
                ("branch", "branch-new-from") => app.search.open_form_from_tab(
                    tab_id,
                    crate::features::search::FormKind::NewBranch,
                    item,
                ),
                ("branch", "branch-compare") => app.refs.history.set_compare_refs_at(
                    tab_id,
                    Some(format!("refs/heads/{current_branch}")),
                    Some(format!("refs/heads/{item}")),
                ),
                ("branch", "branch-rebase") => {
                    app.refs.rebase_current_on(tab_id, current_branch, item)
                }
                ("branch", "branch-merge") => app.refs.merge_reference_at(tab_id, item),
                ("branch", "branch-new-tag") => app.search.open_form_from_tab(
                    tab_id,
                    crate::features::search::FormKind::NewTag,
                    item,
                ),
                ("branch", "branch-rename") => app.search.open_form_from_tab(
                    tab_id,
                    crate::features::search::FormKind::RenameBranch,
                    item,
                ),
                ("branch", "branch-delete") => app.refs.delete_branch_at(tab_id, item),
                ("branch", "branch-push") => app.refs.push_branch_at(tab_id, item),
                ("branch", "branch-copy") => {
                    crate::shared::os::copy_text(app.refs.notice, app.refs.language, item)
                }
                ("remote-branch", "remote-checkout") => app.search.open_tracking_branch_form(
                    tab_id,
                    item.clone(),
                    format!("{remote}/{item}"),
                ),
                ("remote-branch", "remote-compare") => app.refs.history.set_compare_refs_at(
                    tab_id,
                    (!current_branch.is_empty()).then(|| format!("refs/heads/{current_branch}")),
                    Some(format!("refs/remotes/{remote}/{item}")),
                ),
                ("remote-branch", "remote-merge") => app
                    .refs
                    .merge_reference_at(tab_id, format!("{remote}/{item}")),
                ("remote-branch", "remote-rebase") => {
                    app.refs
                        .rebase_current_on(tab_id, current_branch, format!("{remote}/{item}"))
                }
                ("remote-branch", "remote-pull") => {
                    app.refs.pull_remote_branch_at(tab_id, remote, item)
                }
                ("remote-branch", "remote-delete") => {
                    app.refs.delete_remote_branch_at(tab_id, remote, item)
                }
                ("remote-branch", "remote-copy") => crate::shared::os::copy_text(
                    app.refs.notice,
                    app.refs.language,
                    format!("{remote}/{item}"),
                ),
                ("tag", "tag-push") => app.refs.open_push_tag_at(tab_id, item),
                ("tag", "tag-delete") => app.refs.drop_tag_at(tab_id, item),
                ("tag", "tag-copy") => {
                    crate::shared::os::copy_text(app.refs.notice, app.refs.language, item)
                }
                ("stash", "stash-changes") => app.search.open_form_from_tab(
                    tab_id,
                    crate::features::search::FormKind::NewStash,
                    String::new(),
                ),
                ("stash", "stash-selected") => {
                    let paths = app.session.tabs.with_untracked(|tabs| {
                        tabs.iter()
                            .find(|tab| tab.id == tab_id)
                            .map(|tab| {
                                tab.changes
                                    .iter()
                                    .map(|change| (change.path.clone(), change.untracked))
                                    .collect::<Vec<_>>()
                            })
                            .unwrap_or_default()
                    });
                    app.search.open_stash_selected_from_tab(tab_id, paths);
                }
                ("stash", "stash-show") => app.refs.show_stash_diff_at(tab_id, item),
                ("stash", "stash-apply") => app.refs.apply_stash_at(tab_id, item),
                ("stash", "stash-pop") => app.refs.pop_stash_at(tab_id, item),
                ("stash", "stash-drop") => {
                    let stash = app.session.tabs.with_untracked(|tabs| {
                        tabs.iter().find(|tab| tab.id == tab_id).and_then(|tab| {
                            tab.refs
                                .stashes
                                .iter()
                                .find(|stash| stash.oid == item)
                                .cloned()
                        })
                    });
                    if let Some(stash) = stash {
                        app.refs
                            .drop_stash_at(tab_id, stash.oid, stash.reference, stash.summary);
                    }
                }
                ("stash", "stash-copy") => {
                    crate::shared::os::copy_text(app.refs.notice, app.refs.language, reference)
                }
                ("submodule", "submodule-open") => app.refs.open_submodule_at(tab_id, item),
                ("submodule", "submodule-update") => {
                    app.refs.update_submodule_at(tab_id, item, false)
                }
                ("submodule", "submodule-update-latest") => {
                    app.refs.update_submodule_at(tab_id, item, true)
                }
                ("submodule", "submodule-sync") => app.refs.sync_submodule_at(tab_id, item),
                ("submodule", "submodule-stage") => {
                    app.refs.stage_submodule_change_at(tab_id, item)
                }
                ("submodule", "submodule-remove") => app.refs.remove_submodule_at(tab_id, item),
                ("worktree", "worktree-open") => app.refs.open_worktree_window_at(tab_id, item),
                ("worktree", "worktree-new") => app.refs.new_worktree_form_at(tab_id),
                ("worktree", "worktree-remove") => app.refs.remove_worktree_at(tab_id, item),
                ("worktree", "worktree-prune") => app.refs.prune_worktrees_at(tab_id),
                ("worktree", "worktree-reveal") => {
                    crate::shared::os::reveal_path(app.session.notice, app.settings.language, item)
                }
                ("remote", "remote-fetch") => app.refs.sync.open_sync_for_remote(
                    tab_id,
                    crate::app::session::Sync::Fetch,
                    item,
                ),
                ("remote", "remote-edit") => {
                    let url = app.session.tabs.with_untracked(|tabs| {
                        tabs.iter()
                            .find(|tab| tab.id == tab_id)
                            .and_then(|tab| tab.remote_urls.iter().find(|(name, _)| name == &item))
                            .map(|(_, url)| url.clone())
                            .unwrap_or_default()
                    });
                    app.search.open_form_prefilled_from_tab(
                        tab_id,
                        crate::features::search::FormKind::EditRemote,
                        url,
                        item,
                    );
                }
                ("remote", "remote-remove") => app.refs.drop_remote_at(tab_id, item),
                ("remote", "remote-copy") => {
                    crate::shared::os::copy_text(app.session.notice, app.settings.language, item)
                }
                ("remote", "remote-copy-url") => {
                    crate::shared::os::copy_text(app.session.notice, app.settings.language, target)
                }
                ("submodule", "submodule-copy") | ("worktree", "worktree-copy") => {
                    crate::shared::os::copy_text(app.session.notice, app.settings.language, item)
                }
                _ => {}
            }
        }
        _ => {}
    }
}
