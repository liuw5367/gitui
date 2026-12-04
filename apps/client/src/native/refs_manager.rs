//! Refs 主区的 TSX 快照与动作入口。

use super::app::AppApi;
use crate::features::refs::state::RefsTab;
use crate::{i18n, native::refs_sidebar};
use serde_json::{Map, Value, json};

pub(crate) fn snapshot(app: &AppApi) -> String {
    let mut root = serde_json::from_str::<Value>(&refs_sidebar::snapshot(app))
        .unwrap_or_else(|_| json!({ "labels": {}, "data": {} }));
    let language = app.settings.language.get_untracked().to_string();
    let extra_labels = [
        "refs.title",
        "refs.writeHint",
        "reflog.title",
        "form.newBranch",
        "form.newTag",
        "form.addRemote",
        "form.newStash",
        "branch.checkout",
        "branch.checkoutAsNew",
        "menu.openCompare",
        "branch.mergeInto",
        "branch.rename",
        "menu.copyName",
        "branch.delete",
        "menu.editRemoteUrl",
        "sync.fetch",
        "menu.copyUrl",
        "form.dropRemote",
        "menu.pushTag",
        "form.dropTag",
        "menu.stashApply",
        "menu.stashPop",
        "form.dropStash",
        "common.menuHint",
    ]
    .into_iter()
    .map(|key| (key.to_string(), json!(i18n::t(&language, key))))
    .collect::<Map<String, Value>>();
    if let Some(labels) = root.get_mut("labels").and_then(Value::as_object_mut) {
        labels.extend(extra_labels);
    }
    let selected_tab = match app.refs.state.selected_tab.get_untracked() {
        RefsTab::Refs => "refs",
        RefsTab::Reflog => "reflog",
    };
    if let Some(data) = root.get_mut("data").and_then(Value::as_object_mut) {
        data.insert("selectedTab".to_string(), json!(selected_tab));
        let compare_base = app.session.tabs.with_untracked(|tabs| {
            tabs.iter()
                .find(|tab| {
                    tab.id
                        == data
                            .get("tabId")
                            .and_then(Value::as_u64)
                            .unwrap_or_default()
                })
                .and_then(|tab| match &tab.head {
                    git::HeadState::Branch(name) => Some(format!("refs/heads/{name}")),
                    git::HeadState::Detached { .. } | git::HeadState::Unborn { .. } => None,
                })
        });
        data.insert("compareBase".to_string(), json!(compare_base));
    }
    return root.to_string();
}

pub(crate) fn action(app: &AppApi, action: String, tab_id: f64, value: String) {
    let tab_id = tab_id as u64;
    match action.as_str() {
        "select-tab" => match value.as_str() {
            "refs" => app.refs.select_refs_tab(RefsTab::Refs),
            "reflog" => app.refs.select_refs_tab(RefsTab::Reflog),
            _ => {}
        },
        "new-stash" => refs_sidebar::action(
            app,
            "stash-changes".to_string(),
            tab_id as f64,
            String::new(),
        ),
        "row-action" => {
            if let Ok(payload) = serde_json::from_str::<Value>(&value)
                && payload.get("action").and_then(Value::as_str) == Some("branch-compare")
            {
                let base = payload
                    .get("compareBase")
                    .and_then(Value::as_str)
                    .filter(|base| !base.is_empty())
                    .map(str::to_string);
                let branch = payload
                    .get("value")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                app.refs.history.set_compare_refs_at(
                    tab_id,
                    base,
                    Some(format!("refs/heads/{branch}")),
                );
            } else {
                refs_sidebar::action(app, "item-action".to_string(), tab_id as f64, value);
            }
        }
        "new-branch" | "new-tag" | "add-remote" | "stash-changes" => {
            refs_sidebar::action(app, action, tab_id as f64, value)
        }
        _ => {}
    }
}
