//! History 列表和提交检查器的 TSX 快照与动作桥接。

use super::app::AppApi;
use crate::app::session::Tab;
use crate::features::history::graph;
use crate::filters::{FilterDraft, When};
use crate::{i18n, ui::menu::ContextItem};
use nsh_core::prelude::*;
use serde::Deserialize;
use serde_json::{Map, Value, json};

const LABEL_KEYS: &[&str] = &[
    "shell.history",
    "history.commits",
    "history.filter",
    "history.clear",
    "history.empty",
    "history.noMatch",
    "history.description",
    "history.author",
    "history.date",
    "filter.branch",
    "filter.author",
    "filter.search",
    "filter.remote",
    "filter.noResults",
    "filter.selectMatches",
    "filter.title",
    "filter.startDate",
    "filter.endDate",
    "filter.pathPlaceholder",
    "filter.messagePlaceholder",
    "filter.whenLabel",
    "filter.path",
    "filter.message",
    "filter.apply",
    "filter.reset",
    "filter.when.all",
    "filter.when.today",
    "filter.when.week",
    "filter.when.month",
    "filter.when.year",
    "filter.when.custom",
    "compare.mode",
    "compare.dialogTitle",
    "compare.base",
    "compare.target",
    "compare.done",
    "compare.clear",
    "compare.swap",
    "compare.twoDot",
    "compare.threeDot",
    "compare.withWorkingTree",
    "compare.searchRefs",
    "compare.noRefs",
    "time.selected",
    "common.loading",
    "common.cancel",
    "common.close",
    "menu.openDiff",
    "menu.checkout",
    "menu.cherryPick",
    "menu.revert",
    "menu.mergeIntoCurrent",
    "menu.copySha",
    "menu.copyMessage",
    "form.newBranch",
    "form.newTag",
    "rewrite.editMessage",
    "rewrite.squashTitle",
    "branch.resetSoft",
    "branch.resetMixed",
    "branch.resetHard",
    "files.empty",
    "files.changedCount",
    "files.expandAll",
    "files.collapseAll",
    "files.infoLoading",
    "files.infoUnavailable",
    "files.info.committedBy",
    "files.info.committedOn",
    "files.copySha",
    "files.copyPath",
    "files.openInEditor",
    "files.revealInFinder",
    "files.history",
    "files.blame",
    "files.showSnapshot",
    "files.showChanges",
    "changelists.flat",
    "changelists.tree",
    "history.resizeAuthor",
    "history.resizeDate",
    "error.retry",
];

fn labels(language: &str) -> Map<String, Value> {
    LABEL_KEYS
        .iter()
        .map(|key| ((*key).to_string(), json!(i18n::t(language, key))))
        .collect()
}

fn active_tab(app: &AppApi) -> Option<Tab> {
    app.session
        .tabs
        .with_untracked(|tabs| tabs.get(app.session.active.get_untracked()).cloned())
}

fn visible_indices(tab: &Tab, query: &str) -> Vec<usize> {
    let needle = query.trim().to_lowercase();
    tab.commits
        .iter()
        .enumerate()
        .filter_map(|(index, commit)| {
            (tab.selected == Some(index)
                || needle.is_empty()
                || crate::features::history::ops::commit_matches_query(commit, &needle)
                || commit
                    .refs
                    .iter()
                    .any(|reference| reference.to_lowercase().contains(&needle))
                || commit
                    .branches
                    .iter()
                    .any(|branch| branch.to_lowercase().contains(&needle)))
            .then_some(index)
        })
        .collect()
}

fn reference_choices(tab: &Tab) -> Vec<Value> {
    let mut refs = Vec::new();
    for branch in &tab.refs.branches {
        refs.push(json!({"label": branch.name, "value": format!("refs/heads/{}", branch.name), "kind": "branch"}));
    }
    for branch in &tab.refs.remote_branches {
        refs.push(json!({"label": branch.full_name(), "value": format!("refs/remotes/{}", branch.full_name()), "kind": "remote"}));
    }
    for tag in &tab.refs.tags {
        refs.push(json!({"label": tag, "value": format!("refs/tags/{tag}"), "kind": "tag"}));
    }
    for stash in &tab.refs.stashes {
        refs.push(json!({"label": stash.summary, "value": stash.oid, "kind": "stash"}));
    }
    refs
}

/// List metadata and localized labels; row data is returned separately for virtualization.
pub(crate) fn snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let label_map = labels(&language);
    let Some(tab) = active_tab(app) else {
        return json!({"labels": label_map, "data": null}).to_string();
    };
    let query = app.history.state.query.get_untracked();
    let indices = visible_indices(&tab, &query);
    let selected_sha = tab.selected_commit().map(|commit| commit.sha.clone());
    let fast = app
        .history
        .state
        .fast_selection
        .get_untracked()
        .filter(|(id, _)| *id == tab.id)
        .map(|(_, sha)| sha);
    let multi = app
        .history
        .state
        .multi_commit_selection
        .get_untracked()
        .filter(|selection| selection.tab_id == tab.id)
        .map(|selection| selection.shas);
    let selected = fast.or(selected_sha);
    let selected_row = selected.as_ref().and_then(|sha| {
        indices
            .iter()
            .position(|index| tab.commits[*index].sha == *sha)
    });
    let draft = app.history.state.draft.get_untracked();
    let draft_when = match draft.when {
        When::All => "all",
        When::Today => "today",
        When::Week => "week",
        When::Month => "month",
        When::Year => "year",
        When::Custom => "custom",
    };
    let filter = &tab.filter;
    let applied_references = if filter.references.is_empty() {
        filter.reference.iter().cloned().collect()
    } else {
        filter.references.clone()
    };
    let applied_authors = if filter.authors.is_empty() {
        filter.author.iter().cloned().collect()
    } else {
        filter.authors.clone()
    };
    let compare_refs_open = app.history.state.compare_refs_open.get_untracked();
    let compare_draft = app.history.state.compare_refs_draft.get_untracked();
    let compare_indices = tab.compare.clone();
    let compare_selected = tab
        .compare
        .iter()
        .filter_map(|index| tab.commits.get(*index).map(|commit| commit.sha.clone()))
        .collect::<Vec<_>>();
    let filter_active = !applied_references.is_empty()
        || !applied_authors.is_empty()
        || filter.since.is_some()
        || filter.until.is_some()
        || filter.path.is_some()
        || !filter.message.is_empty();
    json!({
        "labels": label_map,
        "data": {
            "tabId": tab.id,
            "loading": tab.loading,
            "rowCount": indices.len(),
            "total": tab.commits.len(),
            "query": query,
            "selectedSha": selected,
            "selectedRow": selected_row,
            "scrollRequest": app.history.state.scroll_request.get_untracked(),
            "focusQueryRequest": app.history.state.focus_query_request.get_untracked(),
            "multiSelection": multi,
            "compareIndices": compare_indices,
            "compareSelected": compare_selected,
            "compareMode": app.history.state.compare_mode.get_untracked(),
            "comparing": tab.comparing,
            "compareBase": tab.compare_base,
            "compareTarget": tab.compare_target,
            "compareThreeDot": tab.compare_three_dot,
            "compareWorktree": tab.compare_worktree,
            "compareRefsOpen": compare_refs_open,
            "compareRefsDraft": {"base": compare_draft.base, "target": compare_draft.target, "threeDot": compare_draft.three_dot, "worktree": compare_draft.worktree},
            "refs": reference_choices(&tab),
            "authors": tab.authors.iter().map(|author| json!({"name": author.name, "email": author.email})).collect::<Vec<_>>(),
            "filterActive": filter_active,
            "filterOpen": app.history.state.filter_open.get_untracked(),
            "draft": {"references": draft.references, "authors": draft.authors, "when": draft_when, "since": draft.since, "until": draft.until, "path": draft.path, "message": draft.message},
            "applied": {"references": applied_references, "authors": applied_authors, "since": filter.since, "until": filter.until, "path": filter.path, "message": filter.message},
            "unborn": matches!(tab.head, git::HeadState::Unborn { .. }),
        }
    }).to_string()
}

/// A bounded window of rows; hidden graph ancestors still reconnect visible lanes.
pub(crate) fn rows(app: &AppApi, start: usize, end: usize) -> String {
    let Some(tab) = active_tab(app) else {
        return json!({"start": 0, "rows": []}).to_string();
    };
    let query = app.history.state.query.get_untracked();
    let indices = visible_indices(&tab, &query);
    let start = start.min(indices.len());
    let end = end.max(start).min(indices.len());
    let selected_indices = &indices[start..end];
    let visible_commits = selected_indices
        .iter()
        .filter_map(|index| tab.commits.get(*index).cloned())
        .collect::<Vec<_>>();
    let graph_rows = graph::layout_filtered(&visible_commits, tab.graph_source());
    let rows = selected_indices.iter().enumerate().filter_map(|(window_index, index)| {
        let commit = tab.commits.get(*index)?;
        let graph = graph_rows.get(window_index).cloned().unwrap_or_default();
        let mut refs = commit.refs.clone();
        if tab.head_oid.as_deref() == Some(commit.sha.as_str()) && !refs.iter().any(|label| label == "HEAD" || label.starts_with("HEAD -> ")) {
            refs.insert(0, match &tab.head { git::HeadState::Branch(name) => format!("HEAD -> {name}"), _ => "HEAD".to_string() });
        }
        Some(json!({
            "index": index,
            "sha": commit.sha,
            "short": commit.short,
            "summary": commit.summary,
            "author": commit.author,
            "authorEmail": commit.author_email,
            "date": commit.date,
            "refs": refs,
            "branches": commit.branches,
            "graph": {"nodeLane": graph.node_lane, "topLanes": graph.top_lanes, "bottomLanes": graph.bottom_lanes, "parentLanes": graph.parent_lanes, "laneCount": graph.lane_count},
        }))
    }).collect::<Vec<_>>();
    json!({"start": start, "rows": rows}).to_string()
}

fn tree_json(items: &[crate::ui::tree::TreeItem]) -> Vec<Value> {
    items.iter().map(|item| json!({"id": item.id.as_ref(), "label": item.label.as_ref(), "children": tree_json(&item.children)})).collect()
}

/// Selected commit data for the right inspector; detail loading remains in HistoryCommands.
pub(crate) fn inspector_snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let label_map = labels(&language);
    let Some(tab) = active_tab(app) else {
        return json!({"labels": label_map, "data": {"status": "empty"}}).to_string();
    };
    let Some(commit) = tab.selected_commit() else {
        return json!({"labels": label_map, "data": {"status": "empty", "tabId": tab.id}})
            .to_string();
    };
    let loading = app
        .history
        .state
        .commit_info_loading
        .get_untracked()
        .contains(&(tab.id, commit.sha.clone()));
    let details = tab
        .details
        .as_ref()
        .filter(|details| details.sha == commit.sha);
    let status = if details.is_some() {
        "loaded"
    } else if loading {
        "loading"
    } else if tab.error.is_some() {
        "failed"
    } else {
        "loading"
    };
    let settings = app.settings.state.settings_state.get_untracked();
    let tree_options = crate::app::session::TreeOptions::from_settings(&settings);
    let paths = tab
        .files
        .iter()
        .map(|file| file.path.clone())
        .collect::<Vec<_>>();
    let (tree, expanded) = crate::ui::tree::file_tree(
        paths,
        tree_options.merge_empty_dirs,
        tree_options.compact_single_child,
    );
    let files = tab.files.iter().map(|file| json!({"path": file.path, "status": file.status.to_string(), "additions": file.additions, "deletions": file.deletions})).collect::<Vec<_>>();
    let summary = details
        .map(|details| details.subject.clone())
        .unwrap_or_else(|| commit.summary.clone());
    let body = details
        .map(|details| details.body.clone())
        .unwrap_or_default();
    let author = details
        .map(|details| details.author.as_str())
        .unwrap_or(commit.author.as_str());
    let author_email = details
        .map(|details| details.author_email.as_str())
        .unwrap_or(commit.author_email.as_str());
    let authored_at = details
        .map(|details| crate::dates::format(&language, details.authored_at, store::now_unix()))
        .unwrap_or_else(|| commit.date.clone());
    let committer = details.map(|details| details.committer.clone());
    let committed_at = details
        .map(|details| crate::dates::format(&language, details.committed_at, store::now_unix()));
    let references = details
        .map(|details| details.refs.clone())
        .unwrap_or_else(|| commit.refs.clone());
    let additions = tab.files.iter().map(|file| file.additions).sum::<u32>();
    let deletions = tab.files.iter().map(|file| file.deletions).sum::<u32>();
    json!({"labels": label_map, "data": {
        "status": status,
        "tabId": tab.id,
        "sha": commit.sha,
        "short": commit.short,
        "summary": summary,
        "body": body,
        "author": author,
        "authorEmail": author_email,
        "authoredAt": authored_at,
        "committer": committer,
        "committedAt": committed_at,
        "parents": details.map(|details| details.parents.clone()).unwrap_or_else(|| commit.parents.clone()),
        "refs": references,
        "files": files,
        "tree": tree_json(&tree),
        "expanded": expanded.iter().map(ToString::to_string).collect::<Vec<_>>(),
        "selectedPath": tab.selected_file.and_then(|index| tab.files.get(index).map(|file| file.path.clone())),
        "fileCount": tab.files.len(),
        "additions": additions,
        "deletions": deletions,
        "error": tab.error,
    }}).to_string()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct DraftUpdate {
    references: Vec<String>,
    authors: Vec<String>,
    when: String,
    since: String,
    until: String,
    path: String,
    message: String,
}
impl Default for DraftUpdate {
    fn default() -> Self {
        Self {
            references: vec![],
            authors: vec![],
            when: "all".into(),
            since: String::new(),
            until: String::new(),
            path: String::new(),
            message: String::new(),
        }
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct CompareUpdate {
    base: Option<String>,
    target: Option<String>,
    three_dot: bool,
    worktree: bool,
}

/// Dispatch only the stable History page actions into existing feature commands/state.
pub(crate) fn action(app: &AppApi, action: &str, value: &str, index: usize, enabled: bool) {
    let command = &app.history;
    match action {
        "query" => {
            command.state.query.set(value.to_string());
            command.state.keyboard_focus.set(None);
        }
        "select-row" => {
            if let Some(tab) = active_tab(app) {
                if let Some(commit) = visible_indices(&tab, &command.state.query.get_untracked())
                    .get(index)
                    .and_then(|index| tab.commits.get(*index))
                {
                    command.request_commit_selection(tab.id, commit.sha.clone());
                    command
                        .state
                        .keyboard_focus
                        .set(Some((tab.id, commit.sha.clone())));
                }
            }
        }
        "select-range" => {
            if let Some(tab) = active_tab(app) {
                let visible = visible_indices(&tab, &command.state.query.get_untracked());
                if let Some(target_sha) = visible
                    .get(index)
                    .and_then(|index| tab.commits.get(*index))
                    .map(|commit| commit.sha.clone())
                {
                    command
                        .state
                        .keyboard_focus
                        .set(Some((tab.id, target_sha.clone())));
                    let anchor_sha = command
                        .state
                        .multi_anchor
                        .get_untracked()
                        .filter(|(tab_id, _)| *tab_id == tab.id)
                        .map(|(_, sha)| sha)
                        .or_else(|| tab.selected_commit().map(|commit| commit.sha.clone()));
                    if let Some(anchor_index) = anchor_sha.and_then(|sha| {
                        visible
                            .iter()
                            .position(|visible_index| tab.commits[*visible_index].sha == sha)
                    }) {
                        let start = anchor_index.min(index);
                        let end = anchor_index.max(index);
                        let shas = visible[start..=end]
                            .iter()
                            .filter_map(|visible_index| {
                                tab.commits
                                    .get(*visible_index)
                                    .map(|commit| commit.sha.clone())
                            })
                            .collect();
                        command.select_commit_range(tab.id, shas, enabled);
                    } else {
                        command.request_commit_selection(tab.id, target_sha);
                    }
                }
            }
        }
        "toggle-multi" => {
            if let Some(tab) = active_tab(app) {
                command.toggle_multi_commit_selection(tab.id, value.to_string());
                command
                    .state
                    .keyboard_focus
                    .set(Some((tab.id, value.to_string())));
            }
        }
        "toggle-compare" => {
            command.toggle_compare(index);
            if let Some(tab) = active_tab(app) {
                if let Some(commit) = tab.commits.get(index) {
                    command
                        .state
                        .keyboard_focus
                        .set(Some((tab.id, commit.sha.clone())));
                }
            }
        }
        "compare-mode" => command.set_compare_mode(enabled),
        "clear-selection" => {
            command.state.multi_commit_selection.set(None);
            command.state.multi_commit_data.set(None);
            command.state.multi_anchor.set(None);
            command.set_compare_mode(false);
        }
        "begin-filter" => command.begin_filter(),
        "filter-open" => command.state.filter_open.set(enabled),
        "draft" => {
            if let Ok(update) = serde_json::from_str::<DraftUpdate>(value) {
                command.state.draft.set(FilterDraft {
                    references: update.references,
                    authors: update.authors,
                    when: match update.when.as_str() {
                        "today" => When::Today,
                        "week" => When::Week,
                        "month" => When::Month,
                        "year" => When::Year,
                        "custom" => When::Custom,
                        _ => When::All,
                    },
                    since: update.since,
                    until: update.until,
                    path: update.path,
                    message: update.message,
                });
            }
        }
        "apply-filter" => command.apply_filter(),
        "clear-filter" => command.clear_filter(),
        "begin-quick-filter" => {
            if let Ok(tab_id) = value.parse::<u64>() {
                command.begin_quick_filter(tab_id);
            }
        }
        "toggle-branch-filter" => {
            command.toggle_branch_filter(value.to_string());
            command.apply_quick_filter();
        }
        "toggle-author-filter" => {
            command.toggle_author_filter(value.to_string());
            command.apply_quick_filter();
        }
        "apply-quick-filter" => command.apply_quick_filter(),
        "clear-branch-filter" => {
            command.clear_branch_filter();
            command.apply_quick_filter();
        }
        "clear-author-filter" => {
            command.clear_author_filter();
            command.apply_quick_filter();
        }
        "compare-dialog-open" => {
            if let Some(tab) = active_tab(app) {
                command.state.compare_refs_draft.set(
                    crate::features::history::state::CompareRefsDraft {
                        base: tab.compare_base.clone(),
                        target: tab.compare_target.clone(),
                        three_dot: tab.compare_three_dot,
                        worktree: tab.compare_worktree,
                    },
                );
            }
            command.state.compare_refs_open.set(true);
        }
        "compare-dialog-close" => command.state.compare_refs_open.set(false),
        "compare-draft" => {
            if let Ok(update) = serde_json::from_str::<CompareUpdate>(value) {
                command.state.compare_refs_draft.set(
                    crate::features::history::state::CompareRefsDraft {
                        base: update.base,
                        target: update.target,
                        three_dot: update.three_dot,
                        worktree: update.worktree,
                    },
                );
            }
        }
        "apply-compare" => {
            if let Ok(update) = serde_json::from_str::<CompareUpdate>(value) {
                command.apply_compare_refs(
                    update.base,
                    update.target,
                    update.three_dot,
                    update.worktree,
                );
                command.state.compare_refs_open.set(false);
            }
        }
        "return-history" => command.return_to_history(),
        "select-file" => command.select_tree_path(format!("file:{value}")),
        "show-file-history" => {
            if let Some(tab) = active_tab(app) {
                command.show_file_history(tab.id, value.to_string());
            }
        }
        "open-blame" => command.open_blame(),
        "show-diff" => command.show_commit_diff(index),
        "show-reference" => {
            if let Some(tab) = active_tab(app) {
                command.show_reference_at(tab.id, value.to_string());
            }
        }
        "copy-sha" => crate::shared::os::copy_text(
            app.session.notice,
            app.settings.language,
            value.to_string(),
        ),
        "copy-path" => crate::shared::os::copy_text(
            app.session.notice,
            app.settings.language,
            value.to_string(),
        ),
        "open-editor" | "reveal-path" => {
            if let Some(tab) = active_tab(app) {
                if tab.files.iter().any(|file| file.path == value) {
                    let path = std::path::Path::new(&tab.path)
                        .join(&value)
                        .to_string_lossy()
                        .to_string();
                    if action == "open-editor" {
                        crate::shared::os::open_editor(
                            app.session.notice,
                            app.settings.language,
                            app.settings.state.settings_state,
                            path,
                        );
                    } else {
                        crate::shared::os::reveal_path(
                            app.session.notice,
                            app.settings.language,
                            path,
                        );
                    }
                }
            }
        }
        "retry-details" => {
            command.state.commit_info_loading.set(Vec::new());
            command.load_visible_inspector();
        }
        "clear-scroll-request" => command.state.scroll_request.set(None),
        "clear-focus-query-request" => command.state.focus_query_request.set(false),
        "refresh" => command.refresh(),
        _ => {}
    }
}

/// Open a platform menu for the selected commit row.
pub(crate) fn context_menu(app: &AppApi, sha: &str, x: f32, y: f32) {
    let Some(tab) = active_tab(app) else {
        return;
    };
    let Some(commit) = tab.commits.iter().find(|commit| commit.sha == sha).cloned() else {
        return;
    };
    let language = app.settings.language.get_untracked().to_string();
    let short = commit.short.clone();
    let summary = commit.summary.clone();
    let sha = commit.sha.clone();
    let tab_id = tab.id;
    let history = app.history.clone();
    let search = app.search.clone();
    let refs = app.refs.clone();
    let recovery = app.history.recovery.clone();
    let commit_commands = app.commit.clone();
    let items = vec![
        ContextItem::new(i18n::t(&language, "menu.openDiff")).on_select({
            let history = history.clone();
            let index = tab
                .commits
                .iter()
                .position(|entry| entry.sha == sha)
                .unwrap_or(0);
            move || history.show_commit_diff(index)
        }),
        ContextItem::separator(),
        ContextItem::new(i18n::t(&language, "menu.checkout")).on_select({
            let refs = refs.clone();
            let sha = short.clone();
            move || refs.checkout_commit(sha.clone())
        }),
        ContextItem::new(i18n::t(&language, "form.newBranch")).on_select({
            let search = search.clone();
            let sha = sha.clone();
            move || search.open_form_from(crate::features::search::FormKind::NewBranch, sha.clone())
        }),
        ContextItem::new(i18n::t(&language, "form.newTag")).on_select({
            let search = search.clone();
            let sha = sha.clone();
            move || search.open_form_from(crate::features::search::FormKind::NewTag, sha.clone())
        }),
        ContextItem::separator(),
        ContextItem::new(i18n::t(&language, "menu.cherryPick")).on_select({
            let recovery = recovery.clone();
            let sha = sha.clone();
            move || recovery.cherry_pick(sha.clone())
        }),
        ContextItem::new(i18n::t(&language, "menu.revert")).on_select({
            let recovery = recovery.clone();
            let sha = sha.clone();
            move || recovery.revert_commit(sha.clone())
        }),
        ContextItem::new(i18n::t(&language, "menu.mergeIntoCurrent")).on_select({
            let refs = refs.clone();
            let sha = sha.clone();
            move || refs.merge_reference(sha.clone())
        }),
        ContextItem::new(i18n::t(&language, "rewrite.editMessage")).on_select({
            let commands = commit_commands.clone();
            let sha = sha.clone();
            let short = short.clone();
            let summary = summary.clone();
            move || commands.open_reword(sha.clone(), short.clone(), summary.clone())
        }),
        ContextItem::separator(),
        ContextItem::new(i18n::t(&language, "branch.resetSoft")).on_select({
            let recovery = recovery.clone();
            let sha = sha.clone();
            move || recovery.reset_to(tab_id, sha.clone(), git::ResetMode::Soft)
        }),
        ContextItem::new(i18n::t(&language, "branch.resetMixed")).on_select({
            let recovery = recovery.clone();
            let sha = sha.clone();
            move || recovery.reset_to(tab_id, sha.clone(), git::ResetMode::Mixed)
        }),
        ContextItem::new(i18n::t(&language, "branch.resetHard")).on_select({
            let recovery = recovery.clone();
            let sha = sha.clone();
            move || recovery.reset_to(tab_id, sha.clone(), git::ResetMode::Hard)
        }),
        ContextItem::separator(),
        ContextItem::new(i18n::t(&language, "menu.copySha")).on_select({
            let search = search.clone();
            let sha = sha.clone();
            move || {
                crate::shared::os::copy_text(search.session.notice, search.language, sha.clone())
            }
        }),
        ContextItem::new(i18n::t(&language, "menu.copyMessage")).on_select({
            let search = search.clone();
            let summary = summary.clone();
            move || {
                crate::shared::os::copy_text(
                    search.session.notice,
                    search.language,
                    summary.clone(),
                )
            }
        }),
    ];
    crate::ui::menu::popup_at(
        items,
        nsh_core::Point {
            x: Points(x),
            y: Points(y),
        },
    );
}

/// Open a file-path menu only for a path in the selected commit's current file snapshot.
pub(crate) fn file_context_menu(app: &AppApi, path: &str, x: f32, y: f32) {
    let Some(tab) = active_tab(app) else {
        return;
    };
    if !tab.files.iter().any(|file| file.path == path) {
        return;
    }
    let language = app.settings.language.get_untracked().to_string();
    let path = path.to_string();
    let absolute = std::path::Path::new(&tab.path)
        .join(&path)
        .to_string_lossy()
        .to_string();
    let history = app.history.clone();
    let tab_id = tab.id;
    let settings = app.settings.state.settings_state;
    let notice = app.session.notice;
    let language_signal = app.settings.language;
    let items = vec![
        ContextItem::new(i18n::t(&language, "files.history")).on_select({
            let history = history.clone();
            let path = path.clone();
            move || history.show_file_history(tab_id, path.clone())
        }),
        ContextItem::new(i18n::t(&language, "files.openInEditor")).on_select({
            let path = absolute.clone();
            move || crate::shared::os::open_editor(notice, language_signal, settings, path.clone())
        }),
        ContextItem::new(i18n::t(&language, "files.revealInFinder")).on_select({
            let path = absolute.clone();
            move || crate::shared::os::reveal_path(notice, language_signal, path.clone())
        }),
        ContextItem::new(i18n::t(&language, "files.blame")).on_select({
            let history = history.clone();
            let path = path.clone();
            move || {
                history.select_tree_path(format!("file:{path}"));
                history.open_blame();
            }
        }),
        ContextItem::new(i18n::t(&language, "files.copyPath")).on_select({
            let path = path.clone();
            move || crate::shared::os::copy_text(notice, language_signal, path.clone())
        }),
    ];
    crate::ui::menu::popup_at(
        items,
        nsh_core::Point {
            x: Points(x),
            y: Points(y),
        },
    );
}

/// Snapshot for the selected commit or comparison Diff page.
pub(crate) fn diff_snapshot(app: &AppApi) -> String {
    let language = app.settings.language.get_untracked().to_string();
    let labels: Map<String, Value> = [
        "history.backToList",
        "diff.openExternal",
        "diff.previousFile",
        "diff.nextFile",
        "diff.previousChange",
        "diff.nextChange",
        "diff.copy",
        "files.blame",
        "diff.switchToSplit",
        "diff.switchToUnified",
        "history.split",
        "history.unified",
        "diff.fold",
        "diff.unfold",
        "diff.wrap",
        "diff.showWhitespace",
        "diff.ignoreWhitespace",
        "diff.changePosition",
        "diff.noTextChanges",
        "diff.hiddenWhitespace",
        "compare.noChanges",
        "compare.sameEndpoint",
        "compare.unrelated",
        "compare.failed",
    ]
    .into_iter()
    .map(|key| (key.to_string(), json!(i18n::t(&language, key))))
    .collect();
    let data = active_tab(app).and_then(|tab| {
        let reference_compare = tab.compare_base.is_some() && tab.compare_target.is_some();
        let worktree_compare = tab.compare_worktree && tab.compare_target.is_some();
        let compare_range = tab.compare_range();
        let compare_active = reference_compare || worktree_compare || compare_range.is_some();
        let mut feedback: Option<String> = None;
        let (title, raw_patch) = if compare_active {
            let (from, to) = if let Some((newer, older)) = compare_range {
                (
                    tab.commits
                        .get(older)
                        .map(|commit| commit.short.clone())
                        .unwrap_or_default(),
                    tab.commits
                        .get(newer)
                        .map(|commit| commit.short.clone())
                        .unwrap_or_default(),
                )
            } else {
                (
                    tab.compare_base
                        .as_deref()
                        .map(|reference| {
                            crate::app::workspace::comparison_endpoint_label(
                                &tab, &language, reference,
                            )
                        })
                        .unwrap_or_default(),
                    tab.compare_target
                        .as_deref()
                        .map(|reference| {
                            crate::app::workspace::comparison_endpoint_label(
                                &tab, &language, reference,
                            )
                        })
                        .unwrap_or_default(),
                )
            };
            let title = if worktree_compare {
                i18n::with_arguments(&language, "compare.worktreeRange", &[("target", to)])
            } else {
                i18n::with_arguments(&language, "compare.range", &[("from", from), ("to", to)])
            };
            let (patch, reason) = match crate::features::history::ops::comparison_patch(&tab, false)
            {
                Ok(patch) if patch.raw.trim().is_empty() => (patch, Some("compare.noChanges")),
                Ok(patch) => (patch, None),
                Err(crate::features::history::ops::CompareFailure::IdenticalEndpoints) => {
                    (domain::diff::Patch::default(), Some("compare.sameEndpoint"))
                }
                Err(crate::features::history::ops::CompareFailure::UnrelatedHistories) => {
                    (domain::diff::Patch::default(), Some("compare.unrelated"))
                }
                Err(crate::features::history::ops::CompareFailure::Git) => {
                    (domain::diff::Patch::default(), Some("compare.failed"))
                }
            };
            feedback = reason.map(|reason| i18n::t(&language, reason));
            (title, patch)
        } else {
            match tab.file_patch.clone() {
                Some((path, patch)) => (path, patch),
                None => (
                    tab.selected_commit()
                        .map(|commit| commit.summary.clone())
                        .unwrap_or_default(),
                    tab.patch.clone(),
                ),
            }
        };
        let options = app.history.diff.state.options.get_untracked();
        let ignore_whitespace = app.history.diff.state.ignore_whitespace.get_untracked();
        let patch = if ignore_whitespace {
            crate::features::history::ops::diff_patch_for_tab(&tab, true)
        } else {
            raw_patch.clone()
        };
        let displayed = if options.fold {
            patch.raw.clone()
        } else {
            patch
                .full_context
                .clone()
                .filter(|full| !full.trim().is_empty())
                .unwrap_or_else(|| patch.raw.clone())
        };
        let selected_commit = tab.selected_commit().is_some();
        let tool = app
            .settings
            .state
            .settings_state
            .with_untracked(|settings| settings.diff_tool.clone());
        let can_external = matches!(tool.as_str(), "filemerge" | "kaleidoscope")
            && feedback.is_none()
            && (compare_active || selected_commit);
        let (file_index, file_count, file_name) = if !compare_active {
            tab.file_patch
                .as_ref()
                .map(|(path, _)| {
                    (
                        Some(tab.selected_file.unwrap_or(0)),
                        tab.files.len(),
                        Some(path.clone()),
                    )
                })
                .unwrap_or((None, 0, None))
        } else {
            (None, 0, None)
        };
        let additions = raw_patch
            .files
            .iter()
            .map(|file| file.additions)
            .sum::<u32>();
        let deletions = raw_patch
            .files
            .iter()
            .map(|file| file.deletions)
            .sum::<u32>();
        let hunks = domain::stage::Sections::parse(raw_patch.raw.as_str())
            .files
            .iter()
            .map(|file| file.hunks.len())
            .sum::<usize>();
        Some(json!({
            "title": title,
            "fileName": file_name,
            "feedback": feedback,
            "patch": displayed,
            "preview": !raw_patch.preview_files.is_empty(),
            "split": app.history.diff.state.split.get_untracked(),
            "fold": options.fold,
            "wrap": options.wrap,
            "whitespace": options.whitespace,
            "ignoreWhitespace": ignore_whitespace,
            "additions": additions,
            "deletions": deletions,
            "hunks": hunks,
            "fileIndex": file_index,
            "fileCount": file_count,
            "externalDiff": can_external,
            "canBlame": tab.file_patch.is_some(),
        }))
    });
    return json!({"labels": labels, "data": data}).to_string();
}

/// Dispatch Diff page actions through the existing History and shared Diff commands.
pub(crate) fn diff_action(app: &AppApi, action: &str, value: &str, enabled: bool) {
    match action {
        "back" => app.history.return_to_history(),
        "previous-file" => {
            if let Some(tab) = active_tab(app) {
                app.history.select_file_relative(tab.id, -1);
            }
        }
        "next-file" => {
            if let Some(tab) = active_tab(app) {
                app.history.select_file_relative(tab.id, 1);
            }
        }
        "blame" => app.history.open_blame(),
        "layout" => app.history.diff.set_diff_split(enabled),
        "option" => match value {
            "fold" => app.history.diff.toggle_diff_option("fold"),
            "wrap" => app.history.diff.toggle_diff_option("wrap"),
            "whitespace" => app.history.diff.toggle_diff_option("whitespace"),
            "ignore-whitespace" => app.history.diff.toggle_diff_option("ignore_whitespace"),
            _ => {}
        },
        "copy-patch" => {
            if let Some(tab) = active_tab(app) {
                let patch = crate::features::history::ops::diff_patch_for_tab(&tab, false);
                crate::shared::os::copy_text(app.session.notice, app.settings.language, patch.raw);
            }
        }
        "external" => {
            let Some(tab) = active_tab(app) else {
                return;
            };
            let tool = app
                .settings
                .state
                .settings_state
                .with_untracked(|settings| settings.diff_tool.clone());
            if !matches!(tool.as_str(), "filemerge" | "kaleidoscope") {
                return;
            }
            let compare = tab.compare_range().is_some()
                || (tab.compare_base.is_some() && tab.compare_target.is_some())
                || (tab.compare_worktree && tab.compare_target.is_some());
            let ignore_whitespace = app.history.diff.state.ignore_whitespace.get_untracked();
            crate::shared::diff::launch_external_diff(
                app.session.notice,
                app.settings.language,
                move || {
                    crate::features::history::ops::open_history_difftool(
                        &tab,
                        &tool,
                        compare,
                        ignore_whitespace,
                    )
                },
            );
        }
        _ => {}
    }
}
