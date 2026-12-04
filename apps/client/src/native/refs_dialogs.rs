//! Refs 确认对话框的 TSX 快照与动作入口。

use super::app::AppApi;
use crate::i18n;
use serde_json::{Value, json};

pub(crate) fn snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let push_tag = app
        .refs
        .state
        .push_tag
        .get_untracked()
        .map(|(tab_id, name)| {
            let (remotes, tag_exists) = app.session.tabs.with_untracked(|tabs| {
                tabs.iter()
                    .find(|tab| tab.id == tab_id)
                    .map(|tab| {
                        (
                            tab.refs.remotes.clone(),
                            tab.refs.tags.iter().any(|tag| tag == &name),
                        )
                    })
                    .unwrap_or_default()
            });
            let default_remote = remotes
                .iter()
                .find(|remote| remote.as_str() == "origin")
                .or_else(|| remotes.first())
                .cloned()
                .unwrap_or_default();
            json!({
                "tabId": tab_id,
                "name": name,
                "remotes": remotes,
                "defaultRemote": default_remote,
                "tagExists": tag_exists,
            })
        });
    let delete_branch = app.refs.state.delete_branch.get_untracked().map(|request| {
        let (title, message, confirm, remote_label) = if request.force {
            (
                "branch.forceDeleteTitle",
                "branch.forceDeleteMessage",
                "branch.confirmForceDelete",
                "branch.forceDeleteAction",
            )
        } else {
            (
                "branch.deleteTitle",
                "branch.deleteMessage",
                "branch.confirmDelete",
                "branch.deleteAction",
            )
        };
        let message = i18n::with_arguments(&language, message, &[("name", request.name.clone())]);
        let remote = request.remote.as_ref().map(|remote| {
            i18n::with_arguments(
                &language,
                "branch.deleteRemoteAlso",
                &[("name", remote.full_name())],
            )
        });
        json!({
            "tabId": request.tab_id,
            "name": request.name,
            "force": request.force,
            "error": request.error,
            "title": i18n::t(&language, title),
            "message": message,
            "confirmLabel": i18n::t(&language, confirm),
            "remoteLabel": remote.unwrap_or_else(|| i18n::t(&language, "branch.noRemoteToDelete")),
            "hasRemote": request.remote.is_some(),
            "remoteDefault": request.force,
            "submitLabel": i18n::t(&language, remote_label),
        })
    });
    let delete_tag = app
        .refs
        .state
        .delete_tag
        .get_untracked()
        .map(|(tab_id, name, _)| json!({ "tabId": tab_id, "name": name }));

    let labels = json!({
        "common.cancel": i18n::t(&language, "common.cancel"),
        "common.close": i18n::t(&language, "common.close"),
        "confirm.dropTagTitle": i18n::t(&language, "confirm.dropTagTitle"),
        "confirm.deleteAction": i18n::t(&language, "confirm.deleteAction"),
        "form.name": i18n::t(&language, "form.name"),
        "sync.pushRemote": i18n::t(&language, "sync.pushRemote"),
        "sync.push": i18n::t(&language, "sync.push"),
        "common.loading": i18n::t(&language, "common.loading"),
        "tag.pushTag": i18n::t(&language, "tag.pushTag"),
    });
    return json!({ "labels": labels, "pushTag": push_tag, "deleteBranch": delete_branch, "deleteTag": delete_tag }).to_string();
}

pub(crate) fn tag_info(app: &AppApi, tab_id: f64, name: String) -> String {
    let tab_id = tab_id as u64;
    let language = app.settings.language.get_untracked().to_string();
    let info = app.session.tabs.with_untracked(|tabs| {
        let Some(tab) = tabs.iter().find(|tab| tab.id == tab_id) else {
            return json!({ "localTarget": null, "error": null, "message": "", "remotes": [] });
        };
        match tab.open_repo().and_then(|repo| repo.ref_oid_snapshot()) {
            Ok(mut refs) => {
                let local_target = refs.remove(&format!("refs/tags/{name}"));
                let message_key = if local_target.is_some() {
                    "confirm.dropTagMessage"
                } else {
                    "tag.deleteRemoteOnly"
                };
                json!({
                    "localTarget": local_target,
                    "error": null,
                    "message": i18n::with_arguments(&language, message_key, &[("name", name.clone())]),
                    "remotes": tab.refs.remotes.iter().map(|remote| json!({
                        "value": remote,
                        "label": i18n::with_arguments(&language, "tag.deleteRemoteAlso", &[("remote", remote.clone())]),
                    })).collect::<Vec<_>>(),
                })
            }
            Err(error) => json!({
                "localTarget": null,
                "error": error.detail(),
                "message": "",
                "remotes": [],
            }),
        }
    });
    return info.to_string();
}

pub(crate) fn action(app: &AppApi, action: String, value: String) {
    match action.as_str() {
        "cancel-push-tag" => app.refs.state.push_tag.set(None),
        "confirm-push-tag" => {
            let Some((tab_id, name)) = app.refs.state.push_tag.get_untracked() else {
                return;
            };
            let remote = serde_json::from_str::<Value>(&value)
                .ok()
                .and_then(|payload| {
                    payload
                        .get("remote")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .unwrap_or_default();
            app.refs.push_tag_to_remote_at(tab_id, name, remote);
        }
        "cancel-delete-branch" => app.refs.state.delete_branch.set(None),
        "confirm-delete-branch" => {
            let Some(mut request) = app.refs.state.delete_branch.get_untracked() else {
                return;
            };
            let payload = serde_json::from_str::<Value>(&value).unwrap_or_default();
            if payload.get("remoteAlso").and_then(Value::as_bool) != Some(true) {
                request.remote = None;
            }
            app.refs.confirm_delete_branch(request);
        }
        "cancel-delete-tag" => app.refs.state.delete_tag.set(None),
        "confirm-delete-tag" => {
            let Some((tab_id, name, _)) = app.refs.state.delete_tag.get_untracked() else {
                return;
            };
            let payload = serde_json::from_str::<Value>(&value).unwrap_or_default();
            let local_target = payload
                .get("localTarget")
                .and_then(Value::as_str)
                .map(str::to_string);
            let remotes = payload
                .get("remotes")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect();
            app.refs
                .confirm_drop_tag(tab_id, name, local_target, remotes);
        }
        _ => {}
    }
}
