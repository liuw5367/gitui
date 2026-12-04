//! Snapshot and constrained actions for the TSX synchronization dialog.

use super::app::AppApi;
use crate::app::session::{Sync, Tab};
use crate::features::sync::state::SyncSummary;
use crate::i18n;
use serde_json::{Map, Value, json};

const LABEL_KEYS: &[&str] = &[
    "common.cancel",
    "sync.activity",
    "sync.allRemotes",
    "sync.aheadCount",
    "sync.background",
    "sync.behindCount",
    "sync.cancelAction",
    "sync.cancelled",
    "sync.close",
    "sync.createTargetBranch",
    "sync.emptyOutput",
    "sync.failed",
    "sync.fetch",
    "sync.fetchHint",
    "sync.forceWarning",
    "sync.incoming",
    "sync.logHint",
    "sync.merge",
    "sync.newTargetName",
    "sync.noOutput",
    "sync.ok",
    "sync.optAllBranches",
    "sync.optAllRemotes",
    "sync.optAutostash",
    "sync.optAutostashPop",
    "sync.optForceLease",
    "sync.optPrune",
    "sync.optPushTags",
    "sync.optRebaseLocal",
    "sync.optTags",
    "sync.pull",
    "sync.pullHint",
    "sync.push",
    "sync.pushHint",
    "sync.pushRemote",
    "sync.ready",
    "sync.rebase",
    "sync.remoteRefs",
    "sync.retry",
    "sync.running",
    "sync.runningDetail",
    "sync.sourceBranch",
    "sync.strategy",
    "sync.targetBranch",
    "sync.ffOnly",
    "sync.title",
];

fn active_tab(api: &AppApi, target_tab_id: Option<u64>) -> Option<Tab> {
    api.session.tabs.with_untracked(|tabs| {
        target_tab_id
            .and_then(|id| tabs.iter().find(|tab| tab.id == id))
            .or_else(|| tabs.get(api.session.active.get_untracked()))
            .cloned()
    })
}

fn sync_kind(kind: Sync) -> &'static str {
    match kind {
        Sync::Fetch => "fetch",
        Sync::Pull => "pull",
        Sync::Push => "push",
    }
}

fn parse_kind(value: &str) -> Option<Sync> {
    match value {
        "fetch" => Some(Sync::Fetch),
        "pull" => Some(Sync::Pull),
        "push" => Some(Sync::Push),
        _ => None,
    }
}

fn summary_text(api: &AppApi, summary: &SyncSummary, failed: bool) -> String {
    let language = api.session.language.get_untracked();
    crate::features::sync::view::sync_summary_text(language.as_str(), summary, failed)
}

pub(crate) fn snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels: Map<String, Value> = LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_owned(), json!(i18n::t(language.as_str(), key))))
        .collect();
    let dialog = api.sync.state.dialog.get_untracked();
    let data = dialog.map(|dialog| {
        let tab = active_tab(api, dialog.target_tab_id);
        let path = dialog
            .target_path
            .clone()
            .or_else(|| tab.as_ref().map(|tab| tab.path.clone()));
        let remote = dialog.remote.clone().unwrap_or_else(|| {
            tab.as_ref()
                .and_then(|tab| tab.refs.remotes.first().cloned())
                .unwrap_or_else(|| "origin".to_owned())
        });
        let branch = tab
            .as_ref()
            .map(|tab| tab.branch.clone())
            .unwrap_or_default();
        let remote_url = tab.as_ref().and_then(|tab| {
            tab.remote_urls
                .iter()
                .find(|(name, _)| name == &remote)
                .map(|(_, url)| url.clone())
        });
        let local_branches = tab
            .as_ref()
            .map(|tab| {
                tab.refs
                    .branches
                    .iter()
                    .map(|branch| branch.name.clone())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let remote_branches = tab
            .as_ref()
            .map(|tab| {
                tab.refs
                    .remote_branches
                    .iter()
                    .filter(|branch| branch.remote == remote)
                    .map(|branch| branch.name.clone())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let pair = if dialog.kind == Sync::Push && !dialog.options.push.all_branches {
            Some(dialog.options.push.branches.clone().unwrap_or_else(|| {
                let source = if local_branches.contains(&branch) {
                    branch.clone()
                } else {
                    local_branches.first().cloned().unwrap_or_default()
                };
                let target = if remote_branches.contains(&source) {
                    source.clone()
                } else {
                    String::new()
                };
                (source, target)
            }))
        } else {
            None
        };
        let result = dialog.result.as_ref().map(|result| match result {
            Ok(output) => json!({"ok": true, "output": output}),
            Err(error) => json!({"ok": false, "output": error}),
        });
        let result_failed = dialog.result.as_ref().is_some_and(Result::is_err);
        let summary = dialog
            .summary
            .as_ref()
            .map(|summary| summary_text(api, summary, result_failed));
        let task = api.sync.state.task.get_untracked().filter(|task| {
            Some(task.target_tab_id) == dialog.target_tab_id
                && Some(task.path.as_str()) == path.as_deref()
                && task.kind == dialog.kind
                && task.remote == dialog.remote
        });
        let (progress, cancelled, workflow) =
            task.as_ref().map_or((String::new(), false, None), |task| {
                (
                    task.progress.clone(),
                    task.cancelled,
                    task.workflow_progress.and_then(|progress| progress.label()),
                )
            });
        json!({
            "kind": sync_kind(dialog.kind),
            "tabId": dialog.target_tab_id,
            "path": path,
            "remote": remote,
            "remoteUrl": remote_url,
            "branch": branch,
            "ahead": tab.as_ref().map_or(0, |tab| tab.ahead),
            "behind": tab.as_ref().map_or(0, |tab| tab.behind),
            "remotes": tab.as_ref().map(|tab| tab.refs.remotes.clone()).unwrap_or_default(),
            "localBranches": local_branches,
            "remoteBranches": remote_branches,
            "pair": pair,
            "fetch": {
                "prune": dialog.options.fetch.prune,
                "tags": dialog.options.fetch.tags,
                "allRemotes": dialog.options.fetch.all_remotes,
            },
            "pull": {
                "strategy": match dialog.options.pull.strategy {
                    git::PullStrategy::Merge => "merge",
                    git::PullStrategy::Rebase => "rebase",
                    git::PullStrategy::FfOnly => "ffOnly",
                },
                "autostash": dialog.options.pull.autostash,
                "autostashPop": dialog.options.pull.autostash_pop,
                "rebaseLocal": dialog.options.pull.rebase_local,
            },
            "push": {
                "tags": dialog.options.push.tags,
                "forceWithLease": dialog.options.push.force_with_lease,
                "allBranches": dialog.options.push.all_branches,
            },
            "destructive": dialog.options.is_destructive(dialog.kind),
            "running": dialog.running,
            "result": result,
            "summary": summary,
            "progress": progress,
            "workflow": workflow,
            "cancelled": cancelled,
        })
    });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn action(api: &AppApi, action: &str, value: &str, enabled: bool) {
    match action {
        "open-kind" => {
            if let Some(kind) = parse_kind(value) {
                api.sync.open_sync(kind);
            }
        }
        "set-option" => {
            let key = match value {
                "prune" => "prune",
                "fetchTags" => "fetchTags",
                "allRemotes" => "allRemotes",
                "autostash" => "autostash",
                "autostashPop" => "autostashPop",
                "rebaseLocal" => "rebaseLocal",
                "pushTags" => "pushTags",
                "forceLease" => "forceLease",
                "allBranches" => "allBranches",
                "strategyMerge" => "strategyMerge",
                "strategyRebase" => "strategyRebase",
                "strategyFfOnly" => "strategyFfOnly",
                _ => return,
            };
            api.sync.set_sync_option(key, enabled);
        }
        "set-remote" => {
            api.sync.state.dialog.update(|dialog| {
                if let Some(dialog) = dialog.as_mut().filter(|dialog| !dialog.running) {
                    dialog.remote = Some(value.to_owned());
                    if dialog.kind == Sync::Push && !dialog.options.push.all_branches {
                        let pair = dialog.options.push.branches.clone().unwrap_or_default();
                        let tab = active_tab(api, dialog.target_tab_id);
                        let target = tab
                            .as_ref()
                            .and_then(|tab| {
                                tab.refs
                                    .remote_branches
                                    .iter()
                                    .find(|branch| branch.remote == value && branch.name == pair.0)
                                    .map(|branch| branch.name.clone())
                            })
                            .unwrap_or_default();
                        dialog.options.push.branches = Some((pair.0, target));
                    }
                    dialog.result = None;
                    dialog.summary = None;
                }
            });
        }
        "set-pair" => {
            let Ok((source, target)) = serde_json::from_str::<(String, String)>(value) else {
                return;
            };
            api.sync.state.dialog.update(|dialog| {
                if let Some(dialog) = dialog.as_mut().filter(|dialog| !dialog.running) {
                    dialog.options.push.branches = Some((source, target));
                    dialog.result = None;
                    dialog.summary = None;
                }
            });
        }
        "run" => {
            #[derive(serde::Deserialize)]
            struct RunOptions {
                pair: Option<(String, String)>,
                new_target: String,
            }
            let Some(dialog) = api.sync.state.dialog.get_untracked() else {
                return;
            };
            let Ok(options) = serde_json::from_str::<RunOptions>(value) else {
                return;
            };
            api.sync
                .run_sync_to(dialog.kind, options.pair, options.new_target);
        }
        "cancel" => api.sync.cancel_sync(),
        "close" => api.sync.close_sync(),
        _ => {}
    }
}
