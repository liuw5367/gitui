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

fn labels(language: &str) -> Map<String, Value> {
    [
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
    ]
    .into_iter()
    .map(|key| (key.to_string(), json!(i18n::t(language, key))))
    .collect()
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
    let expected = ReflogEntryKey {
        tab_id: key.tab_id,
        path: key.path.clone(),
        index: key.index,
        sha: key.sha.clone(),
        action: key.action.clone(),
        summary: key.summary.clone(),
        timestamp: key.timestamp,
    };
    return (current == expected).then_some(entry);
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
