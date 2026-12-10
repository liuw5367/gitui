//! TSX 页面 API：Welcome、工具栏动作与操作日志展示快照。
//!
//! TSX 只接收可展示值和受限动作；Git、存储、目录选择与错误映射仍由现有用例处理。

use crate::askpass::AskPassUi;
use crate::features::SessionHandle;
use crate::features::agent::commands::AgentCommands;
use crate::features::changes::commands::ChangesCommands;
use crate::features::commit::commands::CommitCommands;
use crate::features::history::commands::HistoryCommands;
use crate::features::merge::commands::MergeCommands;
use crate::features::refs::commands::RefsCommands;
use crate::features::search::commands::SearchCommands;
use crate::features::settings::commands::SettingsCommands;
use crate::features::sync::commands::SyncCommands;
use crate::features::welcome::commands::WelcomeCommands;
use crate::features::welcome::state::{CloneProtocol, RepoForm};
use crate::i18n;
use nsh_core::prelude::*;
use serde_json::{Map, Value, json};
use std::cell::RefCell;

thread_local! {
    static CURRENT_APP_API: RefCell<Option<AppApi>> = const { RefCell::new(None) };
}

/// Install the active main-window bridge for native surface components mounted by TSX.
pub(crate) fn install_current(api: AppApi) {
    CURRENT_APP_API.with(|current| *current.borrow_mut() = Some(api));
}

/// Read the main-window bridge from a native surface hosted inside the TSX workspace.
pub(crate) fn current() -> Option<AppApi> {
    CURRENT_APP_API.with(|current| current.borrow().clone())
}

#[derive(Clone)]
pub(crate) struct AppApi {
    pub(crate) commands: WelcomeCommands,
    pub(crate) session: SessionHandle,
    pub(crate) mode: Signal<crate::Mode>,
    pub(crate) askpass: AskPassUi,
    pub(crate) search: SearchCommands,
    pub(crate) refs: RefsCommands,
    pub(crate) settings: SettingsCommands,
    pub(crate) sync: SyncCommands,
    pub(crate) commit: CommitCommands,
    pub(crate) changes: ChangesCommands,
    pub(crate) merge: MergeCommands,
    pub(crate) history: HistoryCommands,
    pub(crate) agent: AgentCommands,
    pub(crate) gallery_open: Signal<bool>,
    pub(crate) gallery_window: Signal<Option<nsh_core::element::desktop::WindowRef>>,
}

fn workspace_state_banner(language: &str, tab: &crate::app::session::Tab) -> Option<Value> {
    let action = |id: &str, key: &str, value: &str| json!({ "id": id, "label": i18n::t(language, key), "value": value });
    let (tone, icon, message, actions) = match tab.problem {
        crate::app::session::RepoProblem::NotFound => (
            "neutral",
            "info",
            i18n::with_arguments(
                language,
                "state.repoNotFound",
                &[("path", tab.path.clone())],
            ),
            vec![
                action("locate-repo", "state.locate", ""),
                action("close-tab", "common.close", ""),
            ],
        ),
        crate::app::session::RepoProblem::NotARepository => (
            "neutral",
            "info",
            i18n::with_arguments(
                language,
                "state.notARepository",
                &[("path", tab.path.clone())],
            ),
            vec![
                action("init-here", "state.initHere", ""),
                action("open-parent", "state.openParent", ""),
                action("close-tab", "common.close", ""),
            ],
        ),
        crate::app::session::RepoProblem::None => match tab.sync_fault {
            Some(fault) => {
                let message_key = match fault {
                    domain::NetworkFault::AuthRequired => "state.authRequired",
                    domain::NetworkFault::Offline => "state.offline",
                    domain::NetworkFault::Rejected => "state.rejected",
                };
                (
                    "neutral",
                    "globe",
                    i18n::t(language, message_key),
                    vec![
                        action("open-credentials", "state.openCredentials", ""),
                        action("dismiss-sync-fault", "state.dismiss", ""),
                    ],
                )
            }
            None => match &tab.head {
                git::HeadState::Detached { sha } => {
                    let short: String = sha.chars().take(7).collect();
                    (
                        "highlight",
                        "branch",
                        i18n::with_arguments(language, "state.detached", &[("short", short)]),
                        vec![
                            action("create-branch", "state.createBranch", sha),
                            action("checkout-default", "state.checkoutMain", ""),
                        ],
                    )
                }
                git::HeadState::Unborn { branch } => (
                    "neutral",
                    "plus",
                    i18n::with_arguments(language, "state.unborn", &[("branch", branch.clone())]),
                    vec![action("initial-commit", "state.createInitialCommit", "")],
                ),
                git::HeadState::Branch(_) => return None,
            },
        },
    };
    return Some(
        json!({ "tone": tone, "icon": icon, "message": message, "actions": actions, "tabId": tab.id }),
    );
}

fn agent_action_from_id(id: &str) -> Option<agent::Action> {
    agent::Action::ALL
        .into_iter()
        .find(|action| action.id() == id)
}

#[methods]
impl AppApi {
    /// Return the active file's blame source, history and diff display settings.
    pub fn blame_snapshot(&self) -> String {
        crate::native::blame::snapshot(self)
    }

    /// Return the active file's compact history panel snapshot while Blame is open.
    pub fn blame_history_snapshot(&self) -> String {
        crate::native::blame::history_snapshot(self)
    }

    /// Dispatch the limited navigation and display actions on the blame page.
    pub fn blame_action(&self, action: String, value: String) {
        crate::native::blame::action(self, &action, &value);
    }

    /// Return the current synchronization dialog and its target repository data.
    pub fn sync_panel_snapshot(&self) -> String {
        crate::native::sync::snapshot(self)
    }

    /// Dispatch synchronization dialog choices through the existing SyncCommands.
    pub fn sync_panel_action(&self, action: String, value: String, enabled: bool) {
        crate::native::sync::action(self, &action, &value, enabled);
    }

    /// Return the current changelists and file rows for the Changes panel.
    pub fn changes_panel_snapshot(&self) -> String {
        crate::native::changes::snapshot(self)
    }

    /// Dispatch a constrained Changes and changelist action.
    pub fn changes_panel_action(
        &self,
        action: String,
        value: String,
        second: String,
        enabled: bool,
    ) {
        crate::native::changes::action(self, &action, &value, &second, enabled);
    }

    /// Return the active Changes Diff page and shared display preferences.
    pub fn changes_diff_snapshot(&self) -> String {
        crate::native::changes::diff_snapshot(self)
    }

    /// Dispatch a constrained Changes Diff action through its existing commands.
    pub fn changes_diff_action(&self, action: String, value: String, index: f64, enabled: bool) {
        crate::native::changes::diff_action(
            self,
            &action,
            &value,
            index.max(0.0) as usize,
            enabled,
        );
    }

    /// Return the active conflict, its three sides and the current Result draft.
    pub fn merge_page_snapshot(&self) -> String {
        crate::native::merge::snapshot(self)
    }

    /// Dispatch conflict navigation and editing actions through MergeCommands.
    pub fn merge_page_action(&self, action: String, value: String, index: f64) {
        crate::native::merge::action(self, &action, &value, index.max(0.0) as usize);
    }

    /// Return the active repository's localized commit form state.
    pub fn commit_panel_snapshot(&self) -> String {
        crate::native::commit::snapshot(self)
    }

    /// Dispatch commit form edits and the limited set of commit panel actions.
    pub fn commit_panel_action(&self, action: String, value: String, enabled: bool) {
        crate::native::commit::action(self, &action, &value, enabled);
    }

    /// Return the open Commit log dialog and its display labels.
    pub fn commit_dialogs_snapshot(&self) -> String {
        crate::native::commit::dialogs_snapshot(self)
    }

    /// Close the Commit log dialog or copy its current log.
    pub fn commit_dialogs_action(&self, action: String, value: String, index: f64) {
        crate::native::commit::dialogs_action(self, &action, &value, index);
    }

    /// Return the command palette's current localized rows and selection.
    pub fn search_palette_snapshot(&self) -> String {
        crate::native::search::palette_snapshot(self)
    }

    /// Dispatch command palette query and row activation.
    pub fn search_palette_action(&self, action: String, index: f64, value: String) {
        crate::native::search::palette_action(self, action, index, value);
    }

    /// Return the active Search form's localized fields and associated choices.
    pub fn search_form_snapshot(&self) -> String {
        crate::native::search::form_snapshot(self)
    }

    /// Dispatch Search form edits and submit/cancel actions.
    pub fn search_form_action(&self, action: String, value: String, enabled: bool) {
        crate::native::search::form_action(self, action, value, enabled);
    }

    /// Return the visible ref collections and per-tab fold state for the TSX sidebar.
    pub fn refs_sidebar_snapshot(&self) -> String {
        crate::native::refs_sidebar::snapshot(self)
    }

    /// Dispatch sidebar row and fold actions into the existing Refs and Search commands.
    pub fn refs_sidebar_action(&self, action: String, tab_id: f64, value: String) {
        crate::native::refs_sidebar::action(self, action, tab_id, value);
    }

    /// Return the central Refs page's data and localized labels.
    pub fn refs_manager_snapshot(&self) -> String {
        crate::native::refs_manager::snapshot(self)
    }

    /// Dispatch Refs page actions to the existing feature commands.
    pub fn refs_manager_action(&self, action: String, tab_id: f64, value: String) {
        crate::native::refs_manager::action(self, action, tab_id, value);
    }

    /// Return the pending Refs confirmation dialogs for their TSX owner.
    pub fn refs_dialogs_snapshot(&self) -> String {
        crate::native::refs_dialogs::snapshot(self)
    }

    /// Resolve a tag's current local ref before showing the delete confirmation.
    pub fn refs_dialog_tag_info(&self, tab_id: f64, name: String) -> String {
        crate::native::refs_dialogs::tag_info(self, tab_id, name)
    }

    /// Dispatch Refs dialog confirmation and cancellation actions.
    pub fn refs_dialogs_action(&self, action: String, value: String) {
        crate::native::refs_dialogs::action(self, action, value);
    }

    /// Return paginated Reflog rows and page state for the TSX center view.
    pub fn reflog_snapshot(&self) -> String {
        crate::native::reflog::snapshot(self)
    }

    /// Return the selected original Reflog row without rebuilding its row snapshot.
    pub fn reflog_selection_snapshot(&self) -> String {
        crate::native::reflog::selection_snapshot(self)
    }

    /// Dispatch Reflog filter, paging, selection and context menu actions.
    pub fn reflog_action(&self, action: String, value: String) {
        crate::native::reflog::action(self, action, value);
    }

    /// Return the selected Reflog commit and file data for its TSX inspector.
    pub fn reflog_inspector_snapshot(&self) -> String {
        crate::native::reflog::inspector_snapshot(self)
    }

    /// Dispatch selected Reflog file actions through the existing Refs and History commands.
    pub fn reflog_inspector_action(&self, action: String, value: String) {
        crate::native::reflog::inspector_action(self, action, value);
    }

    /// Return History metadata and selection state for the TSX center page.
    pub fn history_snapshot(&self) -> String {
        crate::native::history::snapshot(self)
    }

    /// Return only the requested virtualized History row window.
    pub fn history_rows(&self, start: f64, end: f64) -> String {
        crate::native::history::rows(self, start.max(0.0) as usize, end.max(0.0) as usize)
    }

    /// Return the selected commit and its changed files for the TSX inspector.
    pub fn history_inspector_snapshot(&self) -> String {
        crate::native::history::inspector_snapshot(self)
    }

    /// Dispatch History list, filter, comparison and file inspector actions.
    pub fn history_action(&self, action: String, value: String, index: f64, enabled: bool) {
        crate::native::history::action(self, &action, &value, index.max(0.0) as usize, enabled);
    }

    /// Return the selected commit or comparison Diff page snapshot.
    pub fn history_diff_snapshot(&self) -> String {
        crate::native::history::diff_snapshot(self)
    }

    /// Dispatch a supported History Diff action.
    pub fn history_diff_action(&self, action: String, value: String, enabled: bool) {
        crate::native::history::diff_action(self, &action, &value, enabled);
    }

    /// Return the state needed to compose the TSX workspace columns and center route.
    pub fn workspace_snapshot(&self) -> String {
        let mode = match self.mode.get_untracked() {
            crate::Mode::History => "history",
            crate::Mode::Changes => "changes",
            crate::Mode::Refs => "refs",
            crate::Mode::GitLog => "git-log",
            crate::Mode::Agent => "agent",
            crate::Mode::Blame => "blame",
        };
        let (has_tab, status, history_diff, history_diff_key, changes_diff, changes_diff_key) =
            self.session.tabs.with_untracked(|tabs| {
                let Some(tab) = tabs.get(self.session.active.get_untracked()) else {
                    return (false, "empty", false, String::new(), false, String::new());
                };
                let status = if tab.error.is_some() {
                    "error"
                } else if !tab.loaded {
                    "loading"
                } else {
                    "ready"
                };
                let history_diff = tab.show_commit_diff
                    || (tab.compare_base.is_some() && tab.compare_target.is_some())
                    || (tab.compare_worktree && tab.compare_target.is_some())
                    || tab.compare_range().is_some()
                    || tab.file_patch.is_some();
                let history_key = if history_diff {
                    json!({
                        "tabId": tab.id,
                        "commit": tab.selected_commit().map(|commit| commit.sha.as_str()),
                        "file": tab.file_patch.as_ref().map(|(path, _)| path),
                        "selectedFile": tab.selected_file,
                        "compareBase": tab.compare_base,
                        "compareTarget": tab.compare_target,
                        "compareWorktree": tab.compare_worktree,
                        "compareRange": tab.compare_range(),
                    })
                    .to_string()
                } else {
                    String::new()
                };
                let saved = self.changes.state.saved_editor.get_untracked();
                let changes_diff =
                    crate::features::changes::view::diff_snapshot(tab, saved.as_ref()).is_some();
                let changes_key = if changes_diff {
                    let path = tab
                        .selected_change
                        .and_then(|index| tab.changes.get(index))
                        .map(|entry| entry.path.as_str())
                        .or_else(|| {
                            saved
                                .as_ref()
                                .filter(|(id, _)| *id == tab.id)
                                .map(|(_, path)| path.as_str())
                        });
                    format!("{}:{}", tab.id, path.unwrap_or_default())
                } else {
                    String::new()
                };
                (
                    true,
                    status,
                    history_diff,
                    history_key,
                    changes_diff,
                    changes_key,
                )
            });
        let refs_tab = match self.refs.state.selected_tab.get_untracked() {
            crate::features::refs::state::RefsTab::Refs => "refs",
            crate::features::refs::state::RefsTab::Reflog => "reflog",
        };
        let reflog_diff = self.refs.state.reflog_file_diff.with_untracked(|diff| {
            diff.as_ref().is_some_and(|diff| {
                self.session.tabs.with_untracked(|tabs| {
                    tabs.get(self.session.active.get_untracked())
                        .is_some_and(|tab| {
                            diff.selection.tab_id == tab.id && diff.selection.path == tab.path
                        })
                })
            })
        });
        let reflog_diff_key = self.refs.state.reflog_file_diff.with_untracked(|diff| {
            diff.as_ref()
                .map(|diff| {
                    json!({
                        "tabId": diff.selection.tab_id,
                        "path": diff.selection.path,
                        "index": diff.selection.index,
                        "sha": diff.selection.sha,
                        "file": diff.path,
                    })
                    .to_string()
                })
                .unwrap_or_default()
        });
        return json!({
            "mode": mode,
            "hasTab": has_tab,
            "status": status,
            "sidebarOpen": self.search.sidebar_open.get_untracked(),
            "rightPanelOpen": self.search.right_panel_open.get_untracked(),
            "refsTab": refs_tab,
            "historyDiff": history_diff,
            "historyDiffKey": history_diff_key,
            "changesDiff": changes_diff,
            "changesDiffKey": changes_diff_key,
            "reflogDiff": reflog_diff,
            "reflogDiffKey": reflog_diff_key,
        })
        .to_string();
    }

    /// Open the existing native commit action menu at the pointer location.
    pub fn history_context_menu(&self, sha: String, x: f64, y: f64) {
        crate::native::history::context_menu(self, &sha, x as f32, y as f32);
    }

    /// Open the existing file actions menu for a changed path in the selected commit.
    pub fn history_file_context_menu(&self, path: String, x: f64, y: f64) {
        crate::native::history::file_context_menu(self, &path, x as f32, y as f32);
    }

    /// Return the active center-panel state and localized recovery labels.
    pub fn workspace_status_snapshot(&self) -> String {
        let language = self.settings.language.get_untracked().to_string();
        let labels = json!({
            "errorTitle": i18n::t(&language, "error.title"),
            "retry": i18n::t(&language, "error.retry"),
            "close": i18n::t(&language, "error.close"),
            "empty": i18n::t(&language, "history.empty"),
            "loading": i18n::t(&language, "common.loading"),
        });
        let active = self.session.active.get_untracked();
        let state = self.session.tabs.with_untracked(|tabs| {
            let Some(tab) = tabs.get(active) else {
                return json!({ "kind": "empty", "detail": "" });
            };
            if let Some(detail) = tab.error.as_ref() {
                return json!({ "kind": "error", "detail": detail });
            }
            if !tab.loaded {
                return json!({ "kind": "loading", "detail": "" });
            }
            if tab.commits.is_empty() {
                return json!({ "kind": "empty", "detail": "" });
            }
            return json!({ "kind": "ready", "detail": "" });
        });
        return json!({ "state": state, "labels": labels }).to_string();
    }

    /// Retry loading the active repository or return to the Welcome page from its error state.
    pub fn workspace_status_action(&self, action: String) {
        match action.as_str() {
            "retry" => self.history.refresh(),
            "close" => self.session.go_welcome(),
            _ => {}
        }
    }

    /// Return whether the independent component gallery window should be visible.
    pub fn gallery_snapshot(&self) -> String {
        return json!({ "open": self.gallery_open.get_untracked() }).to_string();
    }

    /// Keep the native menu's focused-window routing pointed at the TSX gallery window.
    pub fn gallery_window_opened(&self) {
        self.gallery_window
            .set(Some(nsh_core::element::desktop::current_window()));
    }

    /// Close the gallery from a native window close request.
    pub fn gallery_window_closed(&self) {
        self.gallery_open.set(false);
        self.gallery_window.set(None);
    }

    /// Return the General settings values and translated labels for its TSX form.
    pub fn settings_general_snapshot(&self) -> String {
        let language = self.settings.language.get_untracked().to_string();
        let settings = self.settings.state.settings_state.get_untracked();
        let labels = [
            "updates",
            "updatesHint",
            "checkForUpdates",
            "updatesAuto",
            "updatesManual",
            "updatesNever",
            "status",
            "notChecked",
            "checkNow",
            "appearance",
            "appearanceHint",
            "theme",
            "themeHint",
            "themeAuto",
            "themeLight",
            "themeDark",
            "language",
            "languageHint",
            "languageEnglish",
            "languageChinese",
            "onLaunch",
            "onLaunchHint",
            "launchBehavior",
            "restoreSession",
            "showWelcome",
            "dates",
            "datesHint",
            "dateFormat",
            "dateFormatHint",
            "dateRelative",
            "dateAbsolute",
            "dateSystem",
            "dateCustom",
            "datePattern",
            "datePatternHint",
            "datePreview",
            "identity",
            "identityHint",
            "name",
            "namePlaceholder",
            "email",
            "emailPlaceholder",
            "useGlobalConfig",
            "useGlobalConfigHint",
            "fileTree",
            "fileTreeHint",
            "groupByFolder",
            "groupByFolderHint",
            "mergeEmptyDirs",
            "mergeEmptyDirsHint",
            "compactSingleChild",
            "compactSingleChildHint",
        ]
        .into_iter()
        .map(|suffix| {
            let key = format!("settings.{suffix}");
            let value = i18n::t(&language, key.as_str());
            (suffix.to_string(), json!(value))
        })
        .collect::<Map<String, Value>>();
        let now = store::now_unix();
        let has_repository = self
            .session
            .tabs
            .with_untracked(|tabs| tabs.get(self.session.active.get_untracked()).is_some());
        let date_preview = i18n::with_arguments(
            &language,
            "settings.datePreview",
            &[("value", crate::dates::format(&language, now, now))],
        );
        return json!({
            "labels": labels,
            "language": language,
            "theme": self.settings.theme_mode.get_untracked().id(),
            "updateMode": settings.update_mode,
            "restoreSession": settings.restore_session,
            "dateFormat": settings.date_format,
            "datePattern": self.settings.state.date_pattern.get_untracked(),
            "datePreview": date_preview,
            "identityName": self.settings.state.identity_name.get_untracked(),
            "identityEmail": self.settings.state.identity_email.get_untracked(),
            "identityUseGlobal": self.settings.state.identity_use_global.get_untracked(),
            "hasRepository": has_repository,
            "fileTree": settings.file_tree,
            "mergeEmptyDirs": settings.merge_empty_dirs,
            "compactSingleChild": settings.compact_single_child,
            "versionStatus": format!("{} · {}", crate::brand::version_line(), i18n::t(&language, "settings.notChecked")),
        }).to_string();
    }

    /// Dispatch one allowlisted General settings change to the existing Rust command surface.
    pub fn settings_general_action(&self, action: String, value: String, second: String) {
        match action.as_str() {
            "theme" => self
                .settings
                .set_theme(crate::brand::ThemeMode::from_id(&value)),
            "language" => match value.as_str() {
                "en" | "zh-Hans" => {
                    self.settings
                        .set_language(if value == "en" { "en" } else { "zh-Hans" })
                }
                _ => {}
            },
            "update-mode" => match value.as_str() {
                "auto" | "manual" | "never" => self.settings.set_update_mode(value),
                _ => {}
            },
            "launch" => self.settings.set_launch_restore(value == "restore"),
            "date-style" => self
                .settings
                .set_date_style(crate::i18n::DateStyle::from_id(&value)),
            "date-pattern" => self.settings.set_date_pattern(value),
            "identity" => self.settings.save_identity(value, second),
            "identity-global" => self.settings.set_use_global_identity(value == "true"),
            "check-updates" => self.settings.check_updates(),
            "file-tree" => self.settings.diff.set_file_tree(value == "true"),
            "merge-empty-dirs" => self
                .settings
                .diff
                .set_tree_flag("merge_empty_dirs", value == "true"),
            "compact-single-child" => self
                .settings
                .diff
                .set_tree_flag("compact_single_child", value == "true"),
            _ => {}
        }
    }

    /// Return Git executable and repository discovery values for the TSX settings page.
    pub fn settings_git_snapshot(&self) -> String {
        let language = self.settings.language.get_untracked().to_string();
        let settings = self.settings.state.settings_state.get_untracked();
        let labels = [
            "executable",
            "executableHint",
            "gitExecutable",
            "gitExecutableHint",
            "hookRuntime",
            "hookRuntimeHint",
            "nodeTool",
            "npmTool",
            "npxTool",
            "runtimeNotChecked",
            "runtimeNotAvailable",
            "choose",
            "detect",
            "notDetected",
            "useSystemGit",
            "useSystemGitHint",
            "discovery",
            "discoveryHint",
            "gitPathPlaceholder",
            "scanFolders",
            "scanFoldersEmpty",
            "folderRepos",
            "removeFolder",
            "addFolder",
            "scanNow",
            "lastScan",
            "neverScanned",
            "searchableCount",
            "selectAll",
            "deselectAll",
            "scanFound",
            "scanEmpty",
        ]
        .into_iter()
        .map(|suffix| {
            let key = format!("settings.{suffix}");
            let value = i18n::t(&language, key.as_str());
            (suffix.to_string(), json!(value))
        })
        .collect::<Map<String, Value>>();
        let version = self.settings.state.git_version.get_untracked();
        let version_status = if version.is_empty() {
            i18n::t(&language, "settings.notDetected")
        } else {
            let version = version
                .strip_prefix("git version ")
                .map(|rest| format!("Git {rest}"))
                .unwrap_or(version);
            i18n::with_arguments(&language, "settings.detected", &[("version", version)])
        };
        let hook_runtime = self.settings.state.hook_runtime_versions.get_untracked();
        let hook_runtime_checked = hook_runtime.is_some();
        let node_version = hook_runtime
            .as_ref()
            .and_then(|versions| versions.node.clone());
        let npm_version = hook_runtime
            .as_ref()
            .and_then(|versions| versions.npm.clone());
        let npx_version = hook_runtime
            .as_ref()
            .and_then(|versions| versions.npx.clone());
        let folders = self.settings.state.scan_folders.get_untracked();
        let counts = self.settings.state.scan_counts.get_untracked();
        let found = self.settings.state.scan_found.get_untracked();
        let selected = self.settings.state.scan_selected.get_untracked();
        let home = std::env::var_os("HOME").map(|value| value.to_string_lossy().to_string());
        let display_path = |path: &str| {
            home.as_deref()
                .and_then(|home| path.strip_prefix(home))
                .map(|rest| format!("~{rest}"))
                .unwrap_or_else(|| path.to_string())
        };
        let scan_folders = folders
            .iter()
            .enumerate()
            .map(|(index, folder)| {
                let path = folder.display().to_string();
                json!({
                    "path": path,
                    "displayPath": display_path(&path),
                    "count": counts.get(index).copied().unwrap_or(0),
                    "countLabel": i18n::with_arguments(
                        &language,
                        "settings.folderRepos",
                        &[("count", counts.get(index).copied().unwrap_or(0).to_string())],
                    ),
                })
            })
            .collect::<Vec<_>>();
        let scan_found = found
            .iter()
            .map(|path| {
                let name = std::path::Path::new(path)
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or(path)
                    .to_string();
                json!({
                    "path": path,
                    "displayPath": display_path(path),
                    "name": name,
                    "selected": selected.iter().any(|item| item == path),
                })
            })
            .collect::<Vec<_>>();
        let now = store::now_unix();
        let last_scan = self
            .settings
            .state
            .scan_last_at
            .get_untracked()
            .map(|at| {
                i18n::with_arguments(
                    &language,
                    "settings.lastScan",
                    &[("value", crate::dates::format(&language, at, now))],
                )
            })
            .unwrap_or_else(|| i18n::t(&language, "settings.neverScanned"));
        let found_count = found.len();
        let selected_count = selected.len();
        return json!({
            "labels": labels,
            "language": language,
            "useSystemGit": settings.use_system_git,
            "gitPath": self.settings.state.git_path.get_untracked(),
            "execPath": self.settings.state.git_exec_path.get_untracked(),
            "versionStatus": version_status,
            "hookRuntimeChecked": hook_runtime_checked,
            "nodeVersion": node_version,
            "npmVersion": npm_version,
            "npxVersion": npx_version,
            "scanFolders": scan_folders,
            "scanFound": scan_found,
            "scanFoundLabel": i18n::with_arguments(
                &language,
                "settings.scanFound",
                &[("count", found_count.to_string())],
            ),
            "searchableLabel": i18n::with_arguments(
                &language,
                "settings.searchableCount",
                &[("count", selected_count.to_string())],
            ),
            "lastScan": last_scan,
        })
        .to_string();
    }

    /// Dispatch the Git settings controls through existing, constrained SettingsCommands.
    pub fn settings_git_action(&self, action: String, value: String) {
        match action.as_str() {
            "git-path" => self.settings.set_git_path(value),
            "use-system-git" => self.settings.set_use_system_git(value == "true"),
            "choose-git" => self.settings.choose_git(),
            "detect-git" => self.settings.detect_git(),
            "detect-hook-runtime" => self.settings.detect_hook_runtime(),
            "add-scan-folder" => self.settings.add_scan_folder(),
            "scan-now" => self.settings.scan_now(),
            "remove-scan-folder" => self.settings.remove_scan_folder(value),
            "toggle-found" => self.settings.toggle_found(value),
            "select-all-found" => self.settings.select_all_found(value == "true"),
            _ => {}
        }
    }

    /// Return Credentials & tools values for the TSX Settings page.
    pub fn settings_credentials_snapshot(&self) -> String {
        let language = self.settings.language.get_untracked().to_string();
        let settings = self.settings.state.settings_state.get_untracked();
        let labels = [
            "gitCredentials",
            "gitCredentialsHint",
            "credentialHelper",
            "credentialHelperHint",
            "gitHelperNone",
            "sshForRemotes",
            "sshForRemotesHint",
            "sshKeys",
            "sshKeysHint",
            "sshNoKeys",
            "copyPublicKey",
            "tools",
            "toolsHint",
            "externalEditor",
            "externalEditorHint",
            "editorVscode",
            "editorCursor",
            "editorZed",
            "editorTerminal",
            "diffTool",
            "diffToolHint",
            "diffBuiltin",
            "diffFileMerge",
            "diffKaleidoscope",
            "mergeTool",
            "mergeToolHint",
            "mergeBuiltin",
            "mergeFileMerge",
            "terminal",
            "terminalHint",
            "terminalTerminal",
            "terminalIterm",
            "terminalWarp",
            "editorForMessages",
            "editorForMessagesHint",
            "network",
            "proxy",
            "proxyHint",
            "proxySystem",
            "proxyNone",
            "proxyManual",
            "proxyUrl",
            "verifySsl",
            "verifySslHint",
            "systemGitConfig",
            "systemGitConfigHint",
        ]
        .into_iter()
        .map(|suffix| {
            let key = format!("settings.{suffix}");
            let value = i18n::t(&language, key.as_str());
            (suffix.to_string(), json!(value))
        })
        .collect::<Map<String, Value>>();
        let helper = self.settings.state.credential_helper.get_untracked();
        let helper = if helper.trim().is_empty() {
            i18n::t(&language, "settings.gitHelperNone")
        } else {
            helper
        };
        let ssh_keys = self
            .settings
            .state
            .ssh_keys
            .get_untracked()
            .into_iter()
            .map(|entry| {
                json!({
                    "name": entry.name,
                    "fingerprint": entry.fingerprint,
                    "pathDisplay": entry.path_display,
                    "publicName": entry.public_name,
                })
            })
            .collect::<Vec<_>>();
        return json!({
            "labels": labels,
            "credentialHelper": helper,
            "sshForRemotes": settings.ssh_for_new_remotes,
            "sshKeys": ssh_keys,
            "externalEditor": settings.external_editor,
            "diffTool": settings.diff_tool,
            "mergeTool": settings.merge_tool,
            "terminal": settings.terminal,
            "editorForMessages": settings.external_editor_for_messages,
            "proxyMode": settings.proxy_mode,
            "proxyUrl": settings.proxy_url,
            "verifySsl": settings.verify_ssl,
            "systemGitConfig": settings.use_system_git_config,
        })
        .to_string();
    }

    /// Dispatch Credentials & tools edits through the existing settings persistence and key-copy code.
    pub fn settings_credentials_action(&self, action: String, value: String) {
        match action.as_str() {
            "ssh-for-remotes" => self
                .settings
                .update_settings(|settings| settings.ssh_for_new_remotes = value == "true"),
            "copy-public-key" => self.settings.copy_ssh_public_key(value),
            "external-editor" => match value.as_str() {
                "vscode" | "cursor" | "zed" | "terminal" => self
                    .settings
                    .update_settings(|settings| settings.external_editor = value),
                _ => {}
            },
            "diff-tool" => match value.as_str() {
                "builtin" | "filemerge" | "kaleidoscope" => self
                    .settings
                    .update_settings(|settings| settings.diff_tool = value),
                _ => {}
            },
            "merge-tool" => match value.as_str() {
                "builtin" | "filemerge" => self
                    .settings
                    .update_settings(|settings| settings.merge_tool = value),
                _ => {}
            },
            "terminal" => match value.as_str() {
                "terminal" | "iterm" | "warp" => self
                    .settings
                    .update_settings(|settings| settings.terminal = value),
                _ => {}
            },
            "editor-for-messages" => self.settings.update_settings(|settings| {
                settings.external_editor_for_messages = value == "true"
            }),
            "proxy-mode" => match value.as_str() {
                "system" | "none" | "manual" => self
                    .settings
                    .update_settings(|settings| settings.proxy_mode = value),
                _ => {}
            },
            "proxy-url" => {
                let value = value.trim().to_string();
                if self
                    .settings
                    .state
                    .settings_state
                    .with_untracked(|settings| settings.proxy_url != value)
                {
                    self.settings
                        .update_settings(|settings| settings.proxy_url = value);
                }
            }
            "verify-ssl" => self
                .settings
                .update_settings(|settings| settings.verify_ssl = value == "true"),
            "system-git-config" => self
                .settings
                .update_settings(|settings| settings.use_system_git_config = value == "true"),
            _ => {}
        }
    }

    /// Return the searchable shortcut catalog and recording state for the TSX Settings page.
    pub fn settings_shortcuts_snapshot(&self) -> String {
        let language = self.settings.language.get_untracked().to_string();
        let registry = self.settings.state.shortcut_registry.get_untracked();
        let actions = crate::shortcuts::ACTIONS
            .iter()
            .map(|action| {
                let scope = match action.scope {
                    crate::shortcuts::Scope::Global => "global",
                    crate::shortcuts::Scope::Repository => "repository",
                };
                let combo = registry.combo(action.id).to_string();
                json!({
                    "id": action.id,
                    "scope": scope,
                    "label": crate::shortcuts::label(action, &language),
                    "description": i18n::t(&language, action.desc),
                    "combo": combo,
                    "keycaps": crate::shortcuts::keycaps(&combo),
                })
            })
            .collect::<Vec<_>>();
        let recording_id = self
            .settings
            .state
            .recording_shortcut
            .get_untracked()
            .map(str::to_string);
        let recording_action = recording_id.as_deref().and_then(|id| {
            crate::shortcuts::ACTIONS
                .iter()
                .find(|action| action.id == id)
                .map(|action| crate::shortcuts::label(action, &language))
        });
        let pending = self.settings.state.pending_keystroke.get_untracked();
        let displayed_combo = pending.clone().or_else(|| {
            recording_id
                .as_deref()
                .map(|id| registry.combo(id).to_string())
        });
        let labels = [
            "record",
            "reset",
            "restoreDefaults",
            "search",
            "searchEmpty",
            "recordingHint",
            "recordingTitle",
            "pressNew",
            "cancel",
            "clear",
            "unassigned",
            "groupGlobal",
            "groupRepository",
            "count",
            "catalogHint",
        ]
        .into_iter()
        .map(|suffix| {
            let key = format!("shortcut.{suffix}");
            let value = i18n::t(&language, key.as_str());
            (suffix.to_string(), json!(value))
        })
        .collect::<Map<String, Value>>();
        let global_count = crate::shortcuts::ACTIONS
            .iter()
            .filter(|action| action.scope == crate::shortcuts::Scope::Global)
            .count();
        let repository_count = crate::shortcuts::ACTIONS
            .iter()
            .filter(|action| action.scope == crate::shortcuts::Scope::Repository)
            .count();
        return json!({
            "labels": labels,
            "actions": actions,
            "query": self.settings.state.shortcut_query.get_untracked(),
            "recordingId": recording_id,
            "recordingAction": recording_action,
            "keycaps": displayed_combo.map(|combo| crate::shortcuts::keycaps(&combo)).unwrap_or_default(),
            "error": self.settings.state.shortcut_error.get_untracked(),
            "blink": self.settings.state.blink_on.get_untracked(),
            "globalCount": i18n::with_arguments(
                &language,
                "shortcut.count",
                &[("count", global_count.to_string())],
            ),
            "repositoryCount": i18n::with_arguments(
                &language,
                "shortcut.count",
                &[("count", repository_count.to_string())],
            ),
        }).to_string();
    }

    /// Dispatch shortcut UI actions while validating action ids against the shared catalog.
    pub fn settings_shortcuts_action(&self, action: String, value: String) {
        match action.as_str() {
            "query" => self.settings.state.shortcut_query.set(value),
            "record" => {
                if let Some(action) = crate::shortcuts::ACTIONS
                    .iter()
                    .find(|candidate| candidate.id == value)
                {
                    self.settings.record_shortcut(action.id);
                }
            }
            "clear" => {
                if let Some(action) = crate::shortcuts::ACTIONS
                    .iter()
                    .find(|candidate| candidate.id == value)
                {
                    self.settings.clear_shortcut(action.id);
                }
            }
            "reset" => {
                if let Some(action) = crate::shortcuts::ACTIONS
                    .iter()
                    .find(|candidate| candidate.id == value)
                {
                    self.settings.reset_shortcut(action.id);
                }
            }
            "restore" => self.settings.state.restore_confirm.set(true),
            _ => {}
        }
    }

    /// Return static About content with the current application version and localized labels.
    pub fn settings_about_snapshot(&self) -> String {
        let language = self.settings.language.get_untracked().to_string();
        let architecture_key = if cfg!(target_arch = "aarch64") {
            "settings.appleSilicon"
        } else {
            "settings.intel"
        };
        let labels = [
            "links",
            "website",
            "visit",
            "source",
            "githubLink",
            "reportIssue",
            "reportIssueHint",
            "issues",
            "licenses",
            "licensesUnknown",
            "view",
            "credits",
            "builtWith",
            "builtWithHint",
            "copyright",
            "notChecked",
        ]
        .into_iter()
        .map(|suffix| {
            let key = format!("settings.{suffix}");
            let value = i18n::t(&language, key.as_str());
            (suffix.to_string(), json!(value))
        })
        .collect::<Map<String, Value>>();
        let version_line = i18n::with_arguments(
            &language,
            "settings.versionLine",
            &[
                ("version", crate::brand::VERSION.to_string()),
                ("build", crate::brand::BUILD.to_string()),
                ("arch", i18n::t(&language, architecture_key)),
                ("status", i18n::t(&language, "settings.notChecked")),
            ],
        );
        return json!({
            "labels": labels,
            "productName": crate::brand::PRODUCT_NAME,
            "versionLine": version_line,
            "links": [
                {
                    "id": "website",
                    "title": i18n::t(&language, "settings.website"),
                    "description": crate::brand::REPOSITORY_URL,
                    "actionLabel": i18n::t(&language, "settings.visit"),
                    "mono": true,
                },
                {
                    "id": "source",
                    "title": i18n::t(&language, "settings.source"),
                    "description": crate::brand::REPOSITORY_URL,
                    "actionLabel": i18n::t(&language, "settings.githubLink"),
                    "mono": true,
                },
                {
                    "id": "issues",
                    "title": i18n::t(&language, "settings.reportIssue"),
                    "description": i18n::t(&language, "settings.reportIssueHint"),
                    "actionLabel": i18n::t(&language, "settings.issues"),
                    "mono": false,
                },
                {
                    "id": "licenses",
                    "title": i18n::t(&language, "settings.licenses"),
                    "description": i18n::t(&language, "settings.licensesUnknown"),
                    "actionLabel": i18n::t(&language, "settings.view"),
                    "mono": false,
                },
            ],
        })
        .to_string();
    }

    /// Open only the known About destinations; the TSX page cannot pass arbitrary URLs.
    pub fn settings_about_action(&self, action: String) {
        let url = match action.as_str() {
            "website" | "source" | "licenses" => crate::brand::REPOSITORY_URL,
            "issues" => crate::brand::ISSUES_URL,
            _ => return,
        };
        crate::shared::os::open_browser(
            self.settings.notice,
            self.settings.language,
            url.to_string(),
        );
    }

    /// Return Agent provider preferences and session-only credential state for the TSX form.
    pub fn settings_agent_settings_snapshot(&self) -> String {
        let language = self.settings.language.get_untracked().to_string();
        let settings = self.settings.state.settings_state.get_untracked();
        let labels = [
            "agentProvider",
            "agentProviderHint",
            "agentEndpoint",
            "agentEndpointHint",
            "agentModelSection",
            "agentModelSectionHint",
            "agentPrivacy",
            "agentPrivacyHint",
            "agentOpenAI",
            "agentAnthropic",
            "agentProtocol",
            "agentProtocolHint",
            "agentWire",
            "agentWireHint",
            "agentBaseUrl",
            "agentBaseUrlHint",
            "agentBaseUrlPlaceholder",
            "agentResolved",
            "agentResolvedHint",
            "agentResolvedEmpty",
            "agentAppKey",
            "agentAppKeyHint",
            "agentAppKeyPlaceholder",
            "agentConnection",
            "agentConnectionHint",
            "agentTest",
            "agentNotTested",
            "agentModel",
            "agentModelHint",
            "agentTemperature",
            "agentTemperatureHint",
            "agentMaxTokens",
            "agentMaxTokensHint",
            "agentSendDiffs",
            "agentSendDiffsHint",
            "agentSendRepositoryPath",
            "agentSendRepositoryPathHint",
            "agentLocalLog",
            "agentLocalLogHint",
            "agentOpenLog",
            "modelGpt41",
            "modelGpt4oMini",
            "modelO4Mini",
            "modelClaudeSonnet",
            "modelClaudeOpus",
            "modelClaudeHaiku",
        ]
        .into_iter()
        .map(|suffix| {
            let key = format!("settings.{suffix}");
            let value = i18n::t(&language, key.as_str());
            (suffix.to_string(), json!(value))
        })
        .collect::<Map<String, Value>>();
        let protocol = settings.agent_protocol;
        let (wire_format, endpoint_path, models) = if protocol == "anthropic" {
            (
                "POST /v1/messages",
                "/v1/messages",
                vec![
                    (
                        "claude-sonnet-4-5",
                        i18n::t(&language, "settings.modelClaudeSonnet"),
                    ),
                    (
                        "claude-opus-4-1",
                        i18n::t(&language, "settings.modelClaudeOpus"),
                    ),
                    (
                        "claude-haiku-4-5",
                        i18n::t(&language, "settings.modelClaudeHaiku"),
                    ),
                ],
            )
        } else {
            (
                "POST /v1/chat/completions",
                "/v1/chat/completions",
                vec![
                    ("gpt-4.1", i18n::t(&language, "settings.modelGpt41")),
                    ("gpt-4o-mini", i18n::t(&language, "settings.modelGpt4oMini")),
                    ("o4-mini", i18n::t(&language, "settings.modelO4Mini")),
                ],
            )
        };
        let base = settings.agent_base_url.trim().trim_end_matches('/');
        let resolved_endpoint = if base.is_empty() {
            String::new()
        } else {
            format!("{base}{endpoint_path}")
        };
        let models = models
            .into_iter()
            .map(|(id, title)| json!({ "value": id, "title": title }))
            .collect::<Vec<_>>();
        return json!({
            "labels": labels,
            "protocol": protocol,
            "wireFormat": wire_format,
            "baseUrl": self.settings.state.agent_base_url.get_untracked(),
            "resolvedEndpoint": resolved_endpoint,
            "appKey": self.settings.state.agent_app_key.get_untracked(),
            "models": models,
            "model": settings.agent_model,
            "temperature": self.settings.state.agent_temperature.get_untracked(),
            "maxTokens": self.settings.state.agent_max_tokens.get_untracked(),
            "sendDiffs": settings.agent_send_diffs,
            "sendRepositoryPath": settings.agent_send_repository_path,
        })
        .to_string();
    }

    /// Apply Agent preference changes while keeping the App key in session memory only.
    pub fn settings_agent_settings_action(&self, action: String, value: String) {
        match action.as_str() {
            "protocol" => match value.as_str() {
                "openai" | "anthropic" => {
                    let models: &[&str] = if value == "anthropic" {
                        &["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"]
                    } else {
                        &["gpt-4.1", "gpt-4o-mini", "o4-mini"]
                    };
                    self.settings.update_settings(|settings| {
                        settings.agent_protocol = value;
                        if !models.contains(&settings.agent_model.as_str()) {
                            settings.agent_model = models[0].to_string();
                        }
                    });
                }
                _ => {}
            },
            "base-url-draft" => self.settings.state.agent_base_url.set(value),
            "base-url" => {
                let value = value.trim().trim_end_matches('/').to_string();
                self.settings.state.agent_base_url.set(value.clone());
                self.settings
                    .update_settings(|settings| settings.agent_base_url = value);
            }
            "app-key" => self.settings.state.agent_app_key.set(value),
            "model" => {
                let protocol = self
                    .settings
                    .state
                    .settings_state
                    .with_untracked(|settings| settings.agent_protocol.clone());
                let allowed: &[&str] = if protocol == "anthropic" {
                    &["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"]
                } else {
                    &["gpt-4.1", "gpt-4o-mini", "o4-mini"]
                };
                if allowed.contains(&value.as_str()) {
                    self.settings
                        .update_settings(|settings| settings.agent_model = value);
                }
            }
            "temperature-draft" => self.settings.state.agent_temperature.set(value),
            "temperature" => {
                let parsed = value.trim().parse::<f32>();
                if let Ok(number) = parsed {
                    let number = number.clamp(0.0, 2.0);
                    self.settings
                        .update_settings(|settings| settings.agent_temperature = number);
                    self.settings
                        .state
                        .agent_temperature
                        .set(number.to_string());
                } else {
                    let fallback = self
                        .settings
                        .state
                        .settings_state
                        .with_untracked(|settings| settings.agent_temperature.to_string());
                    self.settings.state.agent_temperature.set(fallback);
                }
            }
            "max-tokens-draft" => self.settings.state.agent_max_tokens.set(value),
            "max-tokens" => {
                let parsed = value.trim().parse::<u32>();
                if let Ok(number) = parsed {
                    let number = number.clamp(1, 32_768);
                    self.settings
                        .update_settings(|settings| settings.agent_max_tokens = number);
                    self.settings.state.agent_max_tokens.set(number.to_string());
                } else {
                    let fallback = self
                        .settings
                        .state
                        .settings_state
                        .with_untracked(|settings| settings.agent_max_tokens.to_string());
                    self.settings.state.agent_max_tokens.set(fallback);
                }
            }
            "send-diffs" => self
                .settings
                .update_settings(|settings| settings.agent_send_diffs = value == "true"),
            "send-repository-path" => self
                .settings
                .update_settings(|settings| settings.agent_send_repository_path = value == "true"),
            "test-connection" => self.settings.test_agent_connection(),
            "open-log" => self.settings.open_agent_log(),
            _ => {}
        }
    }

    /// Return the active Agent panel's plan, permissions and recent audit entries.
    pub fn agent_snapshot(&self) -> String {
        let language = self.commands.language.get_untracked().to_string();
        let now = store::now_unix();
        let policies = self.agent.state.policies.get_untracked();
        let plan = self.agent.state.plan.get_untracked().map(|plan| {
            json!({
                "summary": plan.summary,
                "steps": plan.steps.iter().map(|step| json!({
                    "id": step.action.id(),
                    "label": step.label,
                    "permission": policies.permission(step.action).id(),
                })).collect::<Vec<_>>(),
            })
        });
        let actions = agent::Action::ALL
            .into_iter()
            .map(|action| {
                json!({
                    "id": action.id(),
                    "label": i18n::t(&language, crate::features::agent::commands::action_key(action)),
                })
            })
            .collect::<Vec<_>>();
        let permissions = agent::Action::ALL
            .into_iter()
            .map(|action| {
                json!({
                    "id": action.id(),
                    "label": i18n::t(&language, crate::features::agent::commands::action_key(action)),
                    "permission": policies.permission(action).id(),
                })
            })
            .collect::<Vec<_>>();
        let audit = self
            .agent
            .state
            .audit
            .get_untracked()
            .into_iter()
            .take(8)
            .map(|entry| {
                json!({
                    "action": entry.action,
                    "ok": entry.ok,
                    "detail": entry.detail,
                    "time": crate::dates::format(&language, entry.timestamp, now),
                })
            })
            .collect::<Vec<_>>();
        return json!({
            "plan": plan,
            "actions": actions,
            "permissions": permissions,
            "audit": audit,
            "labels": {
                "name": i18n::t(&language, "agent.name"),
                "localOnly": i18n::t(&language, "agent.localOnly"),
                "intro": i18n::t(&language, "agent.intro"),
                "plan": i18n::t(&language, "agent.plan"),
                "replan": i18n::t(&language, "agent.replan"),
                "denied": i18n::t(&language, "agent.denied"),
                "run": i18n::t(&language, "agent.run"),
                "addStep": i18n::t(&language, "agent.addStep"),
                "approveRun": i18n::t(&language, "agent.approveRun"),
                "permissions": i18n::t(&language, "agent.permissions"),
                "audit": i18n::t(&language, "agent.audit"),
                "auditEmpty": i18n::t(&language, "agent.auditEmpty"),
                "ask": i18n::t(&language, "agent.ask"),
                "allow": i18n::t(&language, "agent.allow"),
                "deny": i18n::t(&language, "agent.deny"),
            },
        })
        .to_string();
    }

    /// Dispatch a visible Agent panel action to the existing Agent use case.
    pub fn agent_action(&self, action: String, index: f64, value: String) {
        let index = index.max(0.0) as usize;
        match action.as_str() {
            "propose-plan" => self.agent.propose_plan(),
            "run-step" => self.agent.run_agent_step(index),
            "remove-step" => self.agent.remove_agent_step(index),
            "add-step" => {
                if let Some(action) = agent_action_from_id(value.as_str()) {
                    self.agent.add_agent_step(action.id());
                }
            }
            "run-plan" => self.agent.run_plan(),
            "cycle-permission" => {
                let Some(action) = agent_action_from_id(value.as_str()) else {
                    return;
                };
                let next = match self.agent.state.policies.get_untracked().permission(action) {
                    agent::Permission::Ask => agent::Permission::Allow,
                    agent::Permission::Allow => agent::Permission::Deny,
                    agent::Permission::Deny => agent::Permission::Ask,
                };
                self.agent.set_agent_permission(action, next);
            }
            _ => {}
        }
    }

    /// Return the active Git/OpenSSH credential prompt for its TSX window.
    pub fn askpass_snapshot(&self) -> String {
        self.askpass
            .tsx_snapshot(self.commands.language.get_untracked().as_str())
    }

    /// Submit an answer to the matching active prompt.
    pub fn askpass_answer(&self, id: f64, answer: String) {
        self.askpass.tsx_answer(id.max(0.0) as u64, Some(answer));
    }

    /// Cancel the matching active prompt.
    pub fn askpass_cancel(&self, id: f64) {
        self.askpass.tsx_answer(id.max(0.0) as u64, None);
    }

    /// Register the TSX-owned AskPass window with native window actions.
    pub fn askpass_window_opened(&self, title: String) {
        self.askpass.tsx_window_opened(title);
    }

    /// Close the active prompt when the user closes its window.
    pub fn askpass_window_closed(&self, id: f64) {
        self.askpass.tsx_window_closed(id.max(0.0) as u64);
    }

    /// Return toolbar labels and the active workspace mode for the TSX shell.
    pub fn toolbar_snapshot(&self) -> String {
        let mode = match self.mode.get_untracked() {
            crate::Mode::History | crate::Mode::Blame => "history",
            crate::Mode::Changes => "changes",
            crate::Mode::Refs => "refs",
            crate::Mode::GitLog => "git-log",
            crate::Mode::Agent => "agent",
        };
        let change_count = self.session.tabs.with_untracked(|tabs| {
            tabs.get(self.session.active.get_untracked())
                .map(|tab| tab.status.len())
                .unwrap_or(0)
        });
        let language = self.commands.language.get_untracked().to_string();
        let labels = json!({
            "fetch": i18n::t(&language, "shell.fetch"),
            "pull": i18n::t(&language, "shell.pull"),
            "push": i18n::t(&language, "shell.push"),
            "stash": i18n::t(&language, "shell.stash"),
            "reflog": i18n::t(&language, "shell.reflog"),
            "gitLog": i18n::t(&language, "gitLog.title"),
            "history": i18n::t(&language, "shell.history"),
            "changes": i18n::t(&language, "shell.changes"),
            "showSidebar": i18n::t(&language, "shell.showSidebar"),
            "hideSidebar": i18n::t(&language, "shell.hideSidebar"),
            "showRightPanel": i18n::t(&language, "shell.showRightPanel"),
            "hideRightPanel": i18n::t(&language, "shell.hideRightPanel"),
        });
        return json!({
            "mode": mode,
            "changeCount": change_count,
            "sidebarOpen": self.search.sidebar_open.get_untracked(),
            "rightPanelOpen": self.search.right_panel_open.get_untracked(),
            "labels": labels,
        })
        .to_string();
    }

    /// Return the active Reflog file Diff page snapshot.
    pub fn reflog_diff_snapshot(&self) -> String {
        crate::native::reflog::diff_snapshot(self)
    }

    /// Dispatch a supported Reflog Diff action.
    pub fn reflog_diff_action(&self, action: String, value: String, enabled: bool) {
        crate::native::reflog::diff_action(self, &action, &value, enabled);
    }

    /// Run one of the existing workspace toolbar actions.
    pub fn toolbar_action(&self, action: String) {
        match action.as_str() {
            "toggle-sidebar" => self.search.sidebar_open.update(|open| *open = !*open),
            "toggle-right-panel" => self.search.right_panel_open.update(|open| *open = !*open),
            "fetch" => self.search.sync.open_sync(crate::app::session::Sync::Fetch),
            "pull" => self.search.sync.open_sync(crate::app::session::Sync::Pull),
            "push" => self.search.sync.open_sync(crate::app::session::Sync::Push),
            "stash" => self
                .search
                .open_form(crate::features::search::form_dialog::FormKind::NewStash),
            "reflog" => self.refs.open_reflog(),
            "git-log" => self.search.set_mode(crate::Mode::GitLog),
            "history" => self.search.set_mode(crate::Mode::History),
            "changes" => self.search.set_mode(crate::Mode::Changes),
            _ => {}
        }
    }

    /// Return titlebar labels, repository tabs and the active tab's branch choices.
    pub fn titlebar_snapshot(&self) -> String {
        let language = self.commands.language.get_untracked().to_string();
        let (tabs, active_id, current) = self.session.tabs.with_untracked(|tabs| {
            let active_index = self.session.active.get_untracked();
            (
                tabs.iter()
                    .map(|tab| {
                        json!({
                            "id": tab.id,
                            "name": tab.label(),
                            "path": tab.path,
                            "branch": tab.branch,
                            "ahead": tab.ahead,
                            "behind": tab.behind,
                        })
                    })
                    .collect::<Vec<_>>(),
                tabs.get(active_index).map(|tab| tab.id),
                tabs.get(active_index).cloned(),
            )
        });
        let branch_groups = current
            .as_ref()
            .map(|tab| {
                let mut local = tab
                    .refs
                    .branches
                    .iter()
                    .map(|branch| {
                        json!({
                            "label": branch.name,
                            "name": branch.name,
                            "reference": format!("refs/heads/{}", branch.name),
                            "remote": null,
                            "current": branch.current || branch.name == tab.branch,
                        })
                    })
                    .collect::<Vec<_>>();
                local.sort_by(|left, right| {
                    right["current"]
                        .as_bool()
                        .cmp(&left["current"].as_bool())
                        .then_with(|| left["name"].as_str().cmp(&right["name"].as_str()))
                });
                let mut groups = Vec::new();
                if !local.is_empty() {
                    groups.push(json!({
                        "kind": "local",
                        "name": "",
                        "choices": local,
                    }));
                }
                let mut remotes = std::collections::BTreeMap::<String, Vec<Value>>::new();
                for branch in &tab.refs.remote_branches {
                    let full_name = branch.full_name();
                    remotes
                        .entry(branch.remote.clone())
                        .or_default()
                        .push(json!({
                            "label": full_name,
                            "name": branch.name,
                            "reference": format!("refs/remotes/{full_name}"),
                            "remote": branch.remote,
                            "current": false,
                        }));
                }
                for (remote, mut choices) in remotes {
                    choices
                        .sort_by(|left, right| left["name"].as_str().cmp(&right["name"].as_str()));
                    groups.push(json!({
                        "kind": "remote",
                        "name": remote,
                        "choices": choices,
                    }));
                }
                groups
            })
            .unwrap_or_default();
        let current_branch = current
            .as_ref()
            .map(|tab| tab.branch.clone())
            .filter(|branch| !branch.is_empty());
        let branch_button_label = current_branch.as_ref().map_or_else(
            || i18n::t(&language, "branch.select"),
            |branch| {
                i18n::with_arguments(
                    &language,
                    "branch.selectCurrent",
                    &[("name", branch.clone())],
                )
            },
        );
        let (left_inset, right_inset) = crate::window_insets();
        return json!({
            "auxiliary": self.session.auxiliary,
            "title": current.as_ref().map(|tab| tab.name.clone()).unwrap_or_default(),
            "language": language,
            "languageToggle": if language == i18n::ZH_HANS_LANG { "EN" } else { "中" },
            "activeTabId": active_id,
            "tabs": tabs,
            "branchGroups": branch_groups,
            "branchName": current_branch.as_deref().unwrap_or_default(),
            "branchButtonLabel": branch_button_label,
            "leftInset": left_inset,
            "rightInset": right_inset,
            "labels": {
                "addTab": i18n::t(&language, "shell.addTab"),
                "closeRepository": i18n::t(&language, "shell.closeRepository"),
                "closeTab": i18n::t(&language, "menu.closeTab"),
                "copyPath": i18n::t(&language, "menu.copyPath"),
                "reveal": i18n::t(&language, "menu.reveal"),
                "closeTabsRight": i18n::t(&language, "menu.closeTabsRight"),
                "closeTabsLeft": i18n::t(&language, "menu.closeTabsLeft"),
                "closeAllTabs": i18n::t(&language, "menu.closeAllTabs"),
                "branchSearch": i18n::t(&language, "branch.search"),
                "branchNoMatches": i18n::t(&language, "branch.noMatches"),
                "localBranches": i18n::t(&language, "branch.localBranches"),
                "remoteBranches": i18n::t(&language, "branch.remoteBranches"),
                "currentBranch": i18n::t(&language, "branch.current"),
                "showInHistory": i18n::t(&language, "branch.showInHistory"),
            },
        })
        .to_string();
    }

    /// Return repository banners and status-bar values for the TSX workspace shell.
    pub fn workspace_chrome_snapshot(&self) -> String {
        let language = self.commands.language.get_untracked().to_string();
        let tab = self
            .session
            .tabs
            .with_untracked(|tabs| tabs.get(self.session.active.get_untracked()).cloned());
        let change_count = tab.as_ref().map_or(0, |tab| tab.status.len());
        let status_text = i18n::with_arguments(
            &language,
            "changes.changesCount",
            &[("count", change_count.to_string())],
        );
        let state_banner = tab
            .as_ref()
            .filter(|tab| tab.loaded)
            .and_then(|tab| workspace_state_banner(&language, tab));
        let operation_banner = tab
            .as_ref()
            .filter(|tab| tab.loaded && tab.operation != git::Operation::None)
            .map(|tab| {
                let conflicts = tab.conflicts.len();
                json!({
                    "message": i18n::with_arguments(
                        &language,
                        "operation.banner",
                        &[
                            ("operation", crate::features::merge::ops::operation_label(&language, tab.operation)),
                            ("files", conflicts.to_string()),
                        ],
                    ),
                    "conflicts": conflicts,
                    "hasPendingDrafts": !tab.conflict_drafts.is_empty(),
                    "resolveLabel": i18n::t(&language, "conflicts.resolve"),
                    "continueLabel": i18n::t(&language, "operation.continue"),
                    "abortLabel": i18n::t(&language, "operation.abort"),
                    "tabId": tab.id,
                })
            });
        return json!({
            "notice": self.session.notice.get_untracked(),
            "changeCount": change_count,
            "statusText": status_text,
            "stateBanner": state_banner,
            "operationBanner": operation_banner,
        })
        .to_string();
    }

    /// Dispatch one repository-banner action to the existing application command.
    pub fn workspace_action(&self, action: String, tab_id: f64, value: String) {
        let tab_id = tab_id.max(0.0) as u64;
        if !self.is_active_tab(tab_id) {
            return;
        }
        if action == "close-tab" {
            self.session.close_tab_id(tab_id);
            return;
        }
        match action.as_str() {
            "locate-repo" => self.session.locate_repo(),
            "init-here" => self.session.init_here(),
            "open-parent" => self.session.open_parent(),
            "open-credentials" => self
                .settings
                .go_settings_section(crate::features::settings::state::Section::Credentials),
            "dismiss-sync-fault" => self.sync.clear_sync_fault(),
            "create-branch" => self
                .search
                .open_form_from(crate::features::search::FormKind::NewBranch, value),
            "checkout-default" => self.refs.checkout_default_branch(),
            "initial-commit" => self.commit.create_initial_commit(),
            "resolve-conflicts" => self.merge.open_conflict(),
            "continue-operation" => self.merge.continue_op(),
            "abort-operation" => self.merge.abort_operation(),
            _ => {}
        }
    }

    fn is_active_tab(&self, tab_id: u64) -> bool {
        self.session.tabs.with_untracked(|tabs| {
            tabs.get(self.session.active.get_untracked())
                .is_some_and(|tab| tab.id == tab_id)
        })
    }

    /// Dispatch one supported titlebar or repository-tab action.
    pub fn titlebar_action(&self, action: String, tab_id: f64, value: String) {
        let tab_id = tab_id.max(0.0) as u64;
        match action.as_str() {
            "activate-tab" => self.session.activate_tab_id(tab_id),
            "close-tab" => self.session.close_tab_id(tab_id),
            "close-tabs-left" => self.session.close_tabs_left_of(tab_id),
            "close-tabs-right" => self.session.close_tabs_right_of(tab_id),
            "close-all-tabs" => {
                if self
                    .session
                    .tabs
                    .with_untracked(|tabs| tabs.iter().any(|tab| tab.id == tab_id))
                {
                    self.session.close_all_tabs();
                }
            }
            "copy-path" | "reveal" => {
                let path = self.session.tabs.with_untracked(|tabs| {
                    tabs.iter()
                        .find(|tab| tab.id == tab_id)
                        .map(|tab| tab.path.clone())
                });
                if let Some(path) = path {
                    if action == "copy-path" {
                        crate::shared::os::copy_text(
                            self.session.notice,
                            self.commands.language,
                            path,
                        );
                    } else {
                        crate::shared::os::reveal_path(
                            self.session.notice,
                            self.commands.language,
                            path,
                        );
                    }
                }
            }
            "add-tab" => self.session.go_repo_manager(),
            "toggle-language" => self.settings.toggle_language(),
            "checkout-branch" => self.refs.checkout_branch_at(tab_id, value),
            "show-reference-history" => self.refs.history.show_reference_at(tab_id, value),
            _ => {}
        }
    }

    /// Open the prefilled local tracking-branch form for a remote branch.
    pub fn titlebar_track_remote(&self, tab_id: f64, local_name: String, remote_reference: String) {
        self.refs.search.open_tracking_branch_form(
            tab_id.max(0.0) as u64,
            local_name,
            remote_reference,
        );
    }

    /// Reorder a repository tab while keeping the active repository identity.
    pub fn move_repository_tab(&self, tab_id: f64, destination: f64) {
        self.session
            .move_tab(tab_id.max(0.0) as u64, destination.max(0.0) as usize);
    }

    /// Return the current operation log page state for its TSX presentation.
    pub fn git_log_snapshot(&self, day: String, limit: f64, query: String) -> String {
        let repository = self.session.tabs.with_untracked(|tabs| {
            tabs.get(self.session.active.get_untracked())
                .map(|tab| tab.path.clone())
        });
        let language = self.commands.language.get_untracked().to_string();
        let visible = self.mode.get_untracked() == crate::Mode::GitLog;
        crate::app::git_log::tsx_snapshot(
            language.as_str(),
            visible,
            repository.as_deref(),
            day.as_str(),
            limit.max(1.0) as usize,
            query.as_str(),
        )
    }

    /// Return the current Welcome presentation state as JSON.
    pub fn snapshot(&self) -> String {
        let commands = &self.commands;
        let state = &commands.state;
        let language = commands.language.get_untracked().to_string();
        let recent = self.session.recent.get_untracked();
        let scanned = commands.settings.state.scan_found.get_untracked();
        let open_paths = self
            .session
            .tabs
            .with_untracked(|tabs| tabs.iter().map(|tab| tab.path.clone()).collect::<Vec<_>>());
        let options = state.clone_options.get_untracked();
        let init_files = state.init_files.get_untracked();
        let now = state.now.get_untracked();
        let mut labels = Map::new();
        for (name, key) in [
            ("windowTitle", "welcome.windowTitle"),
            ("repositories", "welcome.repositories"),
            ("search", "welcome.search"),
            ("groupToday", "welcome.groupToday"),
            ("groupWeek", "welcome.groupWeek"),
            ("groupScanned", "welcome.groupScanned"),
            ("groupEarlier", "welcome.groupEarlier"),
            ("checkUpdates", "welcome.checkUpdates"),
            ("cloneTitle", "welcome.cloneTitle"),
            ("cloneSub", "welcome.cloneSub"),
            ("url", "welcome.url"),
            ("destination", "welcome.destination"),
            ("choose", "welcome.choose"),
            ("clone", "welcome.clone"),
            ("cloneHint", "welcome.cloneHint"),
            ("noRecent", "welcome.noRecent"),
            ("openFolder", "welcome.openFolder"),
            ("init", "welcome.init"),
            ("cloneWorking", "welcome.cloneWorking"),
            ("noRecentHint", "welcome.noRecentHint"),
            ("scan", "welcome.scan"),
            ("settingsEntry", "welcome.settingsEntry"),
            ("moreActions", "welcome.moreActions"),
            ("removeFromList", "welcome.removeFromList"),
            ("scanFound", "welcome.scanFound"),
            ("branch", "welcome.branch"),
            ("branchHint", "welcome.branchHint"),
            ("depth", "welcome.depth"),
            ("depthFull", "welcome.depthFull"),
            ("depthOne", "welcome.depthOne"),
            ("depthFifty", "welcome.depthFifty"),
            ("recurse", "welcome.recurse"),
            ("openAfterClone", "welcome.openAfterClone"),
            ("gitignore", "welcome.gitignore"),
            ("readme", "welcome.readme"),
            ("license", "welcome.license"),
            ("missingUrl", "welcome.missingUrl"),
            ("missingDestination", "welcome.missingDestination"),
            ("missingDirectory", "welcome.missingDirectory"),
            ("cloneCancelled", "welcome.cloneCancelled"),
            ("recentSummary", "welcome.recentSummary"),
            ("noMatch", "welcome.noMatch"),
            ("noMatchHint", "welcome.noMatchHint"),
            ("removeRepo", "welcome.removeRepo"),
            ("updateUnavailable", "welcome.updateUnavailable"),
            ("repositoryPath", "welcome.repositoryPath"),
            ("openAction", "welcome.openAction"),
            ("repoName", "welcome.repoName"),
            ("initialBranch", "welcome.initialBranch"),
            ("initHint", "welcome.initHint"),
            ("missingPath", "welcome.missingPath"),
            ("cloneHttpHint", "welcome.cloneHttpHint"),
            ("cancel", "common.cancel"),
            ("close", "common.close"),
            ("open", "common.open"),
            ("settings", "common.settings"),
        ] {
            let label = if name == "cloneSub" {
                i18n::with_arguments(
                    language.as_str(),
                    key,
                    &[("appName", crate::brand::PRODUCT_NAME.to_string())],
                )
            } else {
                i18n::t(language.as_str(), key)
            };
            labels.insert(name.to_string(), Value::String(label));
        }

        let recent = recent
            .into_iter()
            .map(|repo| {
                json!({
                    "path": repo.path,
                    "openedAt": repo.opened_at,
                    "branch": repo.branch,
                    "relativeTime": i18n::relative_time(language.as_str(), repo.opened_at, now),
                })
            })
            .collect::<Vec<_>>();
        let form = match state.form.get_untracked() {
            RepoForm::Open => "open",
            RepoForm::Clone => "clone",
            RepoForm::Init => "init",
        };
        let protocol = match options.protocol {
            CloneProtocol::Https => "https",
            CloneProtocol::Ssh => "ssh",
        };
        let snapshot = json!({
            "visible": self.session.tabs.with_untracked(|tabs| tabs.is_empty())
                || self.session.welcome_open.get_untracked(),
            "modal": self.session.welcome_open.get_untracked()
                && self.session.tabs.with_untracked(|tabs| !tabs.is_empty()),
            "canDismiss": self.session.tabs.with_untracked(|tabs| !tabs.is_empty()),
            "language": language,
            "appName": crate::brand::PRODUCT_NAME,
            "query": state.query.get_untracked(),
            "selectedRepo": state.selected_repo.get_untracked(),
            "recent": recent,
            "scanned": scanned,
            "openPaths": open_paths,
            "now": now,
            "lastScanAt": commands.settings.state.scan_last_at.get_untracked(),
            "form": form,
            "openPath": state.open_path.get_untracked(),
            "openError": state.open_error.get_untracked(),
            "cloneUrl": state.clone_url.get_untracked(),
            "cloneDestination": state.clone_destination.get_untracked(),
            "cloneError": state.clone_error.get_untracked(),
            "cloneProgress": state.clone_progress.get_untracked(),
            "cloning": state.cloning.get_untracked(),
            "cloneOptions": {
                "protocol": protocol,
                "branch": options.branch,
                "depth": options.depth,
                "recurseSubmodules": options.recurse_submodules,
                "openAfterClone": options.open_after_clone,
            },
            "initPath": state.init_path.get_untracked(),
            "initName": state.init_name.get_untracked(),
            "initBranch": state.init_branch.get_untracked(),
            "initError": state.init_error.get_untracked(),
            "initFiles": {
                "gitignore": init_files.gitignore,
                "readme": init_files.readme,
                "license": init_files.license,
            },
            "labels": labels,
        });
        return snapshot.to_string();
    }

    /// Update a text field by its stable Welcome field name.
    pub fn set_text(&self, field: String, value: String) {
        let state = &self.commands.state;
        match field.as_str() {
            "query" => {
                state.query.set(value);
                state.selected_repo.set(None);
            }
            "openPath" => state.open_path.set(value),
            "cloneUrl" => state.clone_url.set(value),
            "cloneDestination" => state.clone_destination.set(value),
            "cloneBranch" => state.clone_options.update(|options| options.branch = value),
            "initPath" => state.init_path.set(value),
            "initName" => state.init_name.set(value),
            "initBranch" => state.init_branch.set(value),
            _ => {}
        }
    }

    /// Update a boolean Welcome option by its stable field name.
    pub fn set_flag(&self, field: String, value: bool) {
        let state = &self.commands.state;
        match field.as_str() {
            "recurseSubmodules" => state
                .clone_options
                .update(|options| options.recurse_submodules = value),
            "openAfterClone" => state
                .clone_options
                .update(|options| options.open_after_clone = value),
            "gitignore" => state.init_files.update(|files| files.gitignore = value),
            "readme" => state.init_files.update(|files| files.readme = value),
            "license" => state.init_files.update(|files| files.license = value),
            _ => {}
        }
    }

    /// Update the Clone depth option; only the page's supported presets are accepted.
    pub fn set_number(&self, field: String, value: f64) {
        if field == "cloneDepth" {
            let depth = match value as u32 {
                1 => 1,
                50 => 50,
                _ => 0,
            };
            self.commands
                .state
                .clone_options
                .update(|options| options.depth = depth);
        }
    }

    /// Select the Welcome form: `open`, `clone` or `init`.
    pub fn set_form(&self, form: String) {
        let form = match form.as_str() {
            "clone" => RepoForm::Clone,
            "init" => RepoForm::Init,
            _ => RepoForm::Open,
        };
        self.commands.set_repo_form(form);
    }

    /// Run a Welcome action by its stable action name.
    pub fn action(&self, action: String) {
        match action.as_str() {
            "chooseFolder" => self.commands.choose_folder(),
            "open" => self.commands.open_or_choose(),
            "scan" => self.commands.scan_repositories(),
            "chooseCloneDestination" => self.commands.choose_clone_destination(),
            "clone" => self.commands.clone_repository(),
            "cancelClone" => self.commands.cancel_clone(),
            "chooseInitFolder" => self.commands.choose_init_folder(),
            "init" => self.commands.init_repository(),
            "settings" => self
                .commands
                .open_settings(crate::features::settings::state::Section::General),
            "checkUpdates" => self.commands.check_updates(),
            _ => {}
        }
    }

    /// Open the recent repository at `path`.
    pub fn open_recent(&self, path: String) {
        self.commands.open_recent(path);
    }

    /// Remove the recent repository at `path` without closing an open tab.
    pub fn forget_recent(&self, path: String) {
        self.commands.forget_recent(path);
    }

    /// Dismiss the Welcome modal when a repository tab is open.
    pub fn close_welcome(&self) {
        if self.session.tabs.with_untracked(|tabs| !tabs.is_empty()) {
            self.session.welcome_open.set(false);
        }
    }
}
