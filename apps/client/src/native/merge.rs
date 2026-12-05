//! TSX snapshot and constrained actions for the conflict resolution surface.

use super::app::AppApi;
use crate::app::session::{ConflictDraft, Tab};
use crate::features::merge::state::ConflictFilesMode;
use crate::i18n;
use domain::conflict::Side;
use serde_json::{Map, Value, json};

const LABEL_KEYS: &[&str] = &[
    "common.close",
    "common.cancel",
    "conflicts.abort",
    "conflicts.acceptOurs",
    "conflicts.acceptTheirs",
    "conflicts.acceptBoth",
    "conflicts.allResolved",
    "conflicts.applyContinue",
    "conflicts.binaryChooseSide",
    "conflicts.binaryPane",
    "conflicts.binarySelected",
    "conflicts.closeEditor",
    "conflicts.continueHasConflicts",
    "conflicts.continueHasDrafts",
    "conflicts.fileCounts",
    "conflicts.fileResolved",
    "conflicts.files",
    "conflicts.markResolved",
    "conflicts.markersRemain",
    "conflicts.nextBlock",
    "conflicts.nextFile",
    "conflicts.openExternal",
    "conflicts.operationSummary",
    "conflicts.ours",
    "conflicts.previousBlock",
    "conflicts.previousFile",
    "conflicts.resolveTitle",
    "conflicts.result",
    "conflicts.resultEditable",
    "conflicts.resultHint",
    "conflicts.resultPlaceholder",
    "conflicts.resultWillDelete",
    "conflicts.sideDeleted",
    "conflicts.theirs",
    "conflicts.unresolved",
    "conflicts.acceptBlockOurs",
    "conflicts.acceptBlockTheirs",
    "conflicts.acceptBlockBoth",
    "conflicts.noFiles",
    "conflicts.tree",
    "conflicts.list",
    "diff.externalFailed",
];

fn active_tab(api: &AppApi) -> Option<Tab> {
    api.session
        .tabs
        .with_untracked(|tabs| tabs.get(api.session.active.get_untracked()).cloned())
}

fn text(bytes: Option<&Vec<u8>>) -> Option<String> {
    let bytes = bytes?;
    if bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes.clone()).ok()
}

fn result_kind(tab: &Tab, path: &str) -> &'static str {
    let draft = tab
        .resolved_conflicts
        .get(path)
        .map(|resolved| &resolved.result)
        .or_else(|| tab.conflict_drafts.get(path));
    match draft {
        Some(ConflictDraft::Binary(_)) => "binary",
        Some(ConflictDraft::Delete) => "delete",
        Some(ConflictDraft::Text(_)) => "text",
        None if tab.conflict_binary => "binary",
        None => "text",
    }
}

pub(crate) fn snapshot(api: &AppApi) -> String {
    let language = api.session.language.get_untracked();
    let labels: Map<String, Value> = LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_owned(), json!(i18n::t(language.as_str(), key))))
        .collect();
    let data = active_tab(api).filter(|tab| tab.conflict_open).map(|tab| {
        let path = tab.conflict_paths.get(tab.conflict_index).cloned();
        let selected = path.as_deref();
        let sides = selected
            .and_then(|path| tab.conflict_sides.as_ref().filter(|sides| sides.path == path));
        let result = if selected.is_some() {
            crate::features::merge::ops::conflict_result(&tab)
        } else {
            String::new()
        };
        let unresolved_count = tab.conflicts.len();
        let operation = crate::features::merge::ops::operation_label(language.as_str(), tab.operation);
        let files = tab
            .conflict_paths
            .iter()
            .map(|path| {
                json!({
                    "path": path,
                    "unresolved": tab.conflicts.contains(path),
                    "selected": selected == Some(path.as_str()),
                })
            })
            .collect::<Vec<_>>();
        let draft_kind = selected.map_or("text", |path| result_kind(&tab, path));
        let binary_selected = selected.is_some_and(|path| {
            tab.resolved_conflicts
                .get(path)
                .is_some_and(|resolved| matches!(resolved.result, ConflictDraft::Binary(_)))
                || tab
                    .conflict_drafts
                    .get(path)
                    .is_some_and(|draft| matches!(draft, ConflictDraft::Binary(_)))
        });
        let is_unresolved = selected.is_some_and(|path| {
            tab.conflicts.iter().any(|item| item == path)
        });
        let can_continue = unresolved_count == 0
            && tab.conflict_drafts.is_empty()
            && tab.operation != git::Operation::None;
        json!({
            "tabId": tab.id,
            "open": true,
            "branch": tab.branch,
            "operation": operation,
            "hasOperation": tab.operation != git::Operation::None,
            "paths": files,
            "selectedPath": path,
            "selectedIndex": tab.conflict_index,
            "total": tab.conflict_paths.len(),
            "unresolved": unresolved_count,
            "result": result,
            "resultKind": draft_kind,
            "isUnresolved": is_unresolved,
            "hasMarkers": domain::conflict::has_markers(&result),
            "canContinue": can_continue,
            "canAcceptBoth": domain::conflict::has_markers(&result) && !tab.conflict_binary,
            "externalMerge": api.session.settings.with_untracked(|settings| settings.merge_tool != "builtin"),
            "ours": sides.and_then(|sides| text(sides.ours.as_ref())),
            "theirs": sides.and_then(|sides| text(sides.theirs.as_ref())),
            "base": sides.and_then(|sides| text(sides.base.as_ref())),
            "oursPresent": sides.is_some_and(|sides| sides.ours.is_some()),
            "theirsPresent": sides.is_some_and(|sides| sides.theirs.is_some()),
            "binary": tab.conflict_binary || draft_kind == "binary",
            "binarySelected": binary_selected,
            "error": tab.error,
        })
    });
    serde_json::to_string(&json!({
        "labels": labels,
        "filesMode": match api.merge.state.files_mode.get_untracked() {
            ConflictFilesMode::Tree => "tree",
            ConflictFilesMode::List => "list",
        },
        "filesOpen": api.merge.state.files_open.get_untracked(),
        "data": data,
    }))
    .unwrap_or_else(|_| "{}".to_owned())
}

pub(crate) fn action(api: &AppApi, action: &str, value: &str, index: usize) {
    match action {
        "close" => api.merge.close_conflict(),
        "select-file" => {
            if let Some(index) = active_tab(api).and_then(|tab| {
                tab.conflict_paths
                    .iter()
                    .position(|candidate| candidate == value)
            }) {
                api.merge.select_conflict(index);
            }
        }
        "previous-file" => api.merge.step_conflict(false),
        "next-file" => api.merge.step_conflict(true),
        "accept-ours" => api.merge.apply_side(Side::Ours),
        "accept-theirs" => api.merge.apply_side(Side::Theirs),
        "accept-both" => api.merge.apply_side(Side::Both),
        "update-result" => api.merge.update_result(value.to_owned()),
        "apply-block" => {
            let side = match value {
                "ours" => Side::Ours,
                "theirs" => Side::Theirs,
                "both" => Side::Both,
                _ => return,
            };
            api.merge.apply_conflict_block(index, side);
        }
        "mark-resolved" => api.merge.mark_resolved(),
        "continue" => api.merge.continue_op(),
        "abort" => api.merge.abort_operation(),
        "open-external" => api.merge.open_external_merge(),
        "toggle-files" => api.merge.state.files_open.update(|open| *open = !*open),
        "files-mode" => api.merge.state.files_mode.set(if value == "list" {
            ConflictFilesMode::List
        } else {
            ConflictFilesMode::Tree
        }),
        "resolve-ours" => api.merge.resolve_conflict(value.to_owned(), true),
        "resolve-theirs" => api.merge.resolve_conflict(value.to_owned(), false),
        _ => {}
    }
}
