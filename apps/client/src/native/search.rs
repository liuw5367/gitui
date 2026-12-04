//! Command palette snapshots and actions for the TSX host.

use super::app::AppApi;
use crate::features::search::view::{self, RepoSource, Row};
use crate::i18n;
use serde_json::{Map, json};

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
