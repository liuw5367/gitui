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
        "common.copy": i18n::t(language.as_str(), "common.copy"),
        "commit.logTitle": i18n::t(language.as_str(), "commit.logTitle"),
    });
    let data = active_tab(api).map(|tab| {
        json!({
            "open": tab.hook_open,
            "log": tab.hook_log.unwrap_or_default(),
        })
    });
    serde_json::to_string(&json!({"labels": labels, "data": data}))
        .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn dialogs_action(api: &AppApi, action: &str) {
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
        _ => {}
    }
}
