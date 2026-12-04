//! Narrow snapshot and actions for the TSX commit panel.

use super::app::AppApi;
use crate::app::session::{CommitFeedbackKind, Tab};
use crate::i18n;
use serde_json::{Map, Value, json};

const LABEL_KEYS: &[&str] = &[
    "common.cancel",
    "common.close",
    "commit.actionShort",
    "commit.amendShort",
    "commit.amendTooltip",
    "commit.commitFailed",
    "commit.descriptionCompactPlaceholder",
    "commit.editExternalMessage",
    "commit.forcePushShort",
    "commit.forcePushTooltip",
    "commit.hooksFailed",
    "commit.hooksPassed",
    "commit.importExternalMessage",
    "commit.noVerifyShort",
    "commit.noVerifyTooltip",
    "commit.pushAfterShort",
    "commit.pushAfterTooltip",
    "commit.pushFailed",
    "commit.pushPassed",
    "commit.pushRunning",
    "commit.retryHooks",
    "commit.signoffShort",
    "commit.signoffTooltip",
    "commit.summaryCompactPlaceholder",
    "commit.viewLog",
    "commit.withoutHooks",
];

fn feedback_kind(kind: CommitFeedbackKind, ok: bool) -> &'static str {
    match kind {
        CommitFeedbackKind::Hooks if ok => "hooks-passed",
        CommitFeedbackKind::Hooks => "hooks-failed",
        CommitFeedbackKind::Commit => "commit-failed",
        CommitFeedbackKind::PushRunning => "push-running",
        CommitFeedbackKind::Push if ok => "push-passed",
        CommitFeedbackKind::Push => "push-failed",
    }
}

fn active_tab(api: &AppApi) -> Option<Tab> {
    api.session
        .tabs
        .with_untracked(|tabs| tabs.get(api.session.active.get_untracked()).cloned())
}

pub(crate) fn snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels: Map<String, Value> = LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_owned(), json!(i18n::t(language.as_str(), key))))
        .collect();
    let tab = active_tab(api);
    let data = tab.map(|tab| {
        let log = tab.hook_log.clone();
        let progress = tab.commit_feedback_progress;
        json!({
            "summary": api.commit.state.summary.get_untracked(),
            "description": api.commit.state.description.get_untracked(),
            "amend": tab.amend,
            "signoff": tab.signoff,
            "noVerify": tab.no_verify,
            "pushAfter": tab.push_after_commit,
            "forcePush": tab.force_push_after_commit,
            "canCommit": tab.amend || tab.changes.iter().any(|entry| entry.staged),
            "externalMessageActive": api.commit.state.external_message
                .with_untracked(|drafts| drafts.contains_key(&tab.id)),
            "externalEditorEnabled": api.session.settings
                .with_untracked(|settings| settings.external_editor_for_messages),
            "feedback": log.map(|log| json!({
                "log": log,
                "ok": tab.hook_ok,
                "kind": feedback_kind(tab.commit_feedback_kind, tab.hook_ok),
                "progress": progress.and_then(|value| value.label()),
                "running": progress.is_some_and(|value| value.running),
            })),
        })
    });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn action(api: &AppApi, action: &str, value: &str, enabled: bool) {
    match action {
        "summary" => api.commit.state.summary.set(value.to_owned()),
        "description" => api.commit.state.description.set(value.to_owned()),
        "option" => match value {
            "amend" => api.commit.set_commit_option("amend", enabled),
            "signoff" => api.commit.set_commit_option("signoff", enabled),
            "noVerify" => api.commit.set_commit_option("noVerify", enabled),
            "pushAfter" => api.commit.set_commit_option("pushAfter", enabled),
            "forcePush" => api.commit.set_commit_option("forcePush", enabled),
            _ => {}
        },
        "commit" => api.commit.commit(),
        "commit-without-hooks" => api.commit.commit_without_hooks(),
        "external-open" => {
            if let Some(tab) = active_tab(api) {
                api.commit.open_external_message(tab.id);
            }
        }
        "external-import" => {
            if let Some(tab) = active_tab(api) {
                api.commit.import_external_message(tab.id);
            }
        }
        "external-cancel" => {
            if let Some(tab) = active_tab(api) {
                api.commit.discard_external_message(tab.id);
            }
        }
        "hook-open" => api.commit.toggle_hook_log(true),
        "hook-close" => api.commit.toggle_hook_log(false),
        "feedback-dismiss" => api.commit.dismiss_hook_status(),
        _ => {}
    }
}

pub(crate) fn dialogs_snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels = json!({
        "common.close": i18n::t(language.as_str(), "common.close"),
        "common.cancel": i18n::t(language.as_str(), "common.cancel"),
        "common.copy": i18n::t(language.as_str(), "common.copy"),
        "commit.logTitle": i18n::t(language.as_str(), "commit.logTitle"),
        "rewrite.rebaseTitle": i18n::t(language.as_str(), "rewrite.rebaseTitle"),
        "rewrite.rebasePick": i18n::t(language.as_str(), "rewrite.rebasePick"),
        "rewrite.rebaseFixup": i18n::t(language.as_str(), "rewrite.rebaseFixup"),
        "rewrite.rebaseDrop": i18n::t(language.as_str(), "rewrite.rebaseDrop"),
        "rewrite.rebaseMoveUp": i18n::t(language.as_str(), "rewrite.rebaseMoveUp"),
        "rewrite.rebaseMoveDown": i18n::t(language.as_str(), "rewrite.rebaseMoveDown"),
        "rewrite.rebaseAction": i18n::t(language.as_str(), "rewrite.rebaseAction"),
        "rewrite.placeholder": i18n::t(language.as_str(), "rewrite.placeholder"),
    });
    let tab = active_tab(api);
    let hook_log = tab.as_ref().and_then(|tab| {
        tab.hook_open.then(|| {
            json!({
                "log": tab.hook_log.clone().unwrap_or_default(),
            })
        })
    });
    let rewrite = api.commit.state.rewrite.get_untracked().map(|state| {
        let (kind, title, action, range, commits) = match state.kind {
            crate::features::commit::state::RewriteKind::Reword { short, summary, .. } => (
                "reword",
                i18n::t(language.as_str(), "rewrite.rewordTitle"),
                i18n::t(language.as_str(), "rewrite.rewordAction"),
                String::new(),
                vec![json!({"sha": short, "summary": summary})],
            ),
            crate::features::commit::state::RewriteKind::Squash { from, to, commits } => {
                let range = format!(
                    "{}..{}",
                    from.chars().take(7).collect::<String>(),
                    to.chars().take(7).collect::<String>()
                );
                let range_label = i18n::with_arguments(
                    language.as_str(),
                    "rewrite.squashRange",
                    &[("range", range), ("count", commits.len().to_string())],
                );
                (
                    "squash",
                    i18n::t(language.as_str(), "rewrite.squashTitle"),
                    i18n::t(language.as_str(), "rewrite.squashAction"),
                    range_label,
                    commits
                        .into_iter()
                        .map(|(sha, summary)| json!({"sha": sha, "summary": summary}))
                        .collect(),
                )
            }
        };
        json!({
            "kind": kind,
            "title": title,
            "action": action,
            "message": state.message,
            "blocker": state.blocker,
            "error": state.error,
            "range": range,
            "commits": commits,
        })
    });
    let rebase_todo = api.commit.state.rebase_todo.get_untracked().map(|todo| {
        let branch = todo.branch;
        let hint = i18n::with_arguments(
            language.as_str(),
            "rewrite.rebaseHint",
            &[("branch", branch.clone())],
        );
        let can_submit = todo
            .rows
            .iter()
            .find(|(_, _, action)| *action != git::RebaseAction::Drop)
            .is_some_and(|(_, _, action)| *action == git::RebaseAction::Pick);
        json!({
            "branch": branch,
            "hint": hint,
            "error": todo.error,
            "canSubmit": can_submit,
            "rows": todo.rows.into_iter().map(|(sha, subject, action)| json!({
                "sha": sha.chars().take(7).collect::<String>(),
                "subject": subject,
                "action": match action {
                    git::RebaseAction::Pick => "pick",
                    git::RebaseAction::Fixup => "fixup",
                    git::RebaseAction::Drop => "drop",
                },
            })).collect::<Vec<_>>(),
        })
    });
    let data = json!({
        "hookLog": hook_log,
        "rewrite": rewrite,
        "rebaseTodo": rebase_todo,
    });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn dialogs_action(api: &AppApi, action: &str, value: &str, index: f64) {
    match action {
        "close-hook-log" => api.commit.toggle_hook_log(false),
        "copy-hook-log" => {
            if let Some(tab) = active_tab(api) {
                crate::shared::os::copy_text(
                    api.session.notice,
                    api.session.language,
                    tab.hook_log.unwrap_or_default(),
                );
            }
        }
        "rewrite-message" => api.commit.set_rewrite_message(value.to_owned()),
        "rewrite-submit" => api.commit.submit_rewrite(),
        "rewrite-close" => api.commit.close_rewrite(),
        "rebase-action" => {
            let index = index.max(0.0) as usize;
            let action = match value {
                "fixup" => git::RebaseAction::Fixup,
                "drop" => git::RebaseAction::Drop,
                _ => git::RebaseAction::Pick,
            };
            api.commit.state.rebase_todo.update(|todo| {
                if let Some(row) = todo.as_mut().and_then(|todo| todo.rows.get_mut(index)) {
                    row.2 = action;
                }
            });
        }
        "rebase-move-up" | "rebase-move-down" => {
            let index = index.max(0.0) as usize;
            api.commit.state.rebase_todo.update(|todo| {
                let Some(todo) = todo else {
                    return;
                };
                if action == "rebase-move-up" && index > 0 && index < todo.rows.len() {
                    todo.rows.swap(index - 1, index);
                } else if action == "rebase-move-down" && index + 1 < todo.rows.len() {
                    todo.rows.swap(index, index + 1);
                }
            });
        }
        "rebase-submit" => api.commit.submit_rebase_todo(),
        "rebase-close" => api.commit.state.rebase_todo.set(None),
        _ => {}
    }
}
