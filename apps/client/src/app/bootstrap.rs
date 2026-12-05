//! 应用引导：建窗口、装主题与语言、构造各功能状态与句柄，再组装首屏。
//!
//! 本文件是原 `lib.rs` 的 `App()` 主体；页面版式在 `app/workspace.rs`，菜单、快捷键
//! 与窗口函数分别在 `menu.rs`、`hotkeys.rs`、`windows.rs`。

use crate::app::handles::AppHandles;
use crate::app::session::Tab;
use crate::brand::ThemeMode;
use crate::filters::FilterDraft;
use crate::{Mode, acceptance, brand, design, features, i18n, shortcuts, ui};
use git::LogFilter;
use nsh_base::theme_overrides;
use nsh_core::desktop::{CloseReason, TitleBarOptions, TitleBarStyle, WindowAttributes};
use nsh_core::element::desktop::{current_window, on_reopen, window};
use nsh_core::element::set_tokens;
use nsh_core::prelude::*;
use std::sync::Arc;

/// `theme.json` 与设计稿 CSS 的 light/dark 值一一对应。
const THEME_JSON: &str = include_str!("../../theme.json");

/// 应用根组件的实体：构造状态与句柄，再把首屏交给 `app::workspace` 组装。
pub(crate) fn app() -> impl IntoElement {
    let mut title_bar = TitleBarOptions::default();
    title_bar.style = TitleBarStyle::Hidden;
    title_bar.height = Some(Points(crate::design::metrics::TITLEBAR_H));
    let mut attributes = WindowAttributes::default();
    attributes.title = Some(brand::PRODUCT_NAME.to_string());
    attributes.title_bar = Some(title_bar);
    attributes.min_size = Some(Some(size(px(1100.0), px(700.0))));
    attributes.close_on_press = Some(false);
    window()
        .id("main")
        // 设计板内容区：1440×900 视口减四边 24px 桌面留白。
        .default_size(size(px(1392.0), px(852.0)))
        .attributes(attributes)
        .content(app_content)
}

pub(crate) fn app_content() -> impl IntoElement {
    return app_content_inner(
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        Children::default(),
    );
}

/// TSX 宿主入口：与原生根组件共用同一引导流程，并注册页面用例 API。
pub(crate) fn app_content_for_tsx(
    cx: Scope<NoEvent>,
    titlebar: Option<Slot>,
    toolbar: Option<Slot>,
    banners: Option<Slot>,
    statusbar: Option<Slot>,
    right_panel: Option<Slot>,
    blame_panel: Option<Slot>,
    commit_panel: Option<Slot>,
    commit_dialogs: Option<Slot>,
    settings_general: Option<Slot>,
    settings_git: Option<Slot>,
    settings_credentials: Option<Slot>,
    settings_shortcuts: Option<Slot>,
    settings_about: Option<Slot>,
    settings_agent: Option<Slot>,
    workspace_status: Option<Slot>,
    refs_sidebar: Option<Slot>,
    refs_manager: Option<Slot>,
    refs_dialogs: Option<Slot>,
    refs_reflog: Option<Slot>,
    reflog_inspector: Option<Slot>,
    history_page: Option<Slot>,
    history_inspector: Option<Slot>,
    search_palette: Option<Slot>,
    search_form: Option<Slot>,
    merge_page: Option<Slot>,
    children: Children,
) -> impl IntoElement {
    return app_content_inner(
        Some(cx),
        titlebar,
        toolbar,
        banners,
        statusbar,
        right_panel,
        blame_panel,
        commit_panel,
        commit_dialogs,
        settings_general,
        settings_git,
        settings_credentials,
        settings_shortcuts,
        settings_about,
        settings_agent,
        workspace_status,
        refs_sidebar,
        refs_manager,
        refs_dialogs,
        refs_reflog,
        reflog_inspector,
        history_page,
        history_inspector,
        search_palette,
        search_form,
        merge_page,
        children,
    );
}

fn app_content_inner(
    cx: Option<Scope<NoEvent>>,
    tsx_titlebar: Option<Slot>,
    tsx_toolbar: Option<Slot>,
    tsx_banners: Option<Slot>,
    tsx_statusbar: Option<Slot>,
    tsx_right_panel: Option<Slot>,
    tsx_blame_panel: Option<Slot>,
    tsx_commit_panel: Option<Slot>,
    tsx_commit_dialogs: Option<Slot>,
    tsx_settings_general: Option<Slot>,
    tsx_settings_git: Option<Slot>,
    tsx_settings_credentials: Option<Slot>,
    tsx_settings_shortcuts: Option<Slot>,
    tsx_settings_about: Option<Slot>,
    tsx_settings_agent: Option<Slot>,
    tsx_workspace_status: Option<Slot>,
    tsx_refs_sidebar: Option<Slot>,
    tsx_refs_manager: Option<Slot>,
    tsx_refs_dialogs: Option<Slot>,
    tsx_refs_reflog: Option<Slot>,
    tsx_reflog_inspector: Option<Slot>,
    tsx_history_page: Option<Slot>,
    tsx_history_inspector: Option<Slot>,
    tsx_search_palette: Option<Slot>,
    tsx_search_form: Option<Slot>,
    tsx_merge_page: Option<Slot>,
    tsx_children: Children,
) -> impl IntoElement {
    let tsx_host = cx.is_some();
    super::git_log::install();
    let tokens = theme_overrides(THEME_JSON).expect("theme.json 可以解析");
    set_tokens(tokens);

    let main_window = current_window();
    let window_ref = signal(Some(main_window.clone()));

    let store_dir = store::default_dir(brand::STORAGE_DIR);
    let language = signal(SharedString::from(
        store::load_language(&store_dir).unwrap_or_else(|| i18n::DEFAULT_LANGUAGE.to_string()),
    ));
    let (askpass_ui, askpass_client, askpass_receiver) = crate::askpass::channel();
    askpass_ui.install(askpass_receiver);

    // 历史快速搜索与筛选浮层草稿分开；草稿在应用前不影响历史结果。
    let history_query = signal(String::new());
    let filter_draft = signal(FilterDraft::default());
    let filter_open = signal(false);
    // 验收开关：`GITUI_MODE` 指定启动主视图；reflog 用于核对 Reflog 列表与检查器。
    // blame 模式会预选首个可追溯文件；未指定时默认进入 Changes + Commit。
    let initial_reflog = acceptance::value("GITUI_MODE").as_deref() == Some("reflog");
    let mode = signal(match acceptance::value("GITUI_MODE").as_deref() {
        Some("history") => Mode::History,
        Some("changes") => Mode::Changes,
        Some("refs" | "reflog") => Mode::Refs,
        Some("agent") => Mode::Agent,
        Some("git-log") => Mode::GitLog,
        Some("blame") => Mode::Blame,
        _ => Mode::Changes,
    });
    // 默认打开左侧引用栏；右栏默认显示 Changes 对应的 Commit 面板。
    // GITUI_MODE 可覆盖主视图，History 验收时用 GITUI_INSPECTOR=1 展开 Inspector。
    let sidebar_open = signal(true);
    let right_panel_open = signal(
        matches!(mode.get_untracked(), Mode::Changes | Mode::Blame)
            || mode.get_untracked() == Mode::Agent
            || initial_reflog
            || acceptance::flag("GITUI_INSPECTOR"),
    );
    let compare_mode = signal(false);
    let commit_summary = signal(String::new());
    let commit_description = signal(String::new());
    let changelist_open = signal(false);
    let rename_changelist = signal(None);
    let rename_changelist_value = signal(String::new());
    let collapsed_changelists = signal(std::collections::BTreeMap::new());
    let changelist_tree_expanded = signal(std::collections::BTreeMap::new());
    // 验收开关：`GITUI_PALETTE=1` 启动即打开命令面板（⌘K 的等价物），
    // 用于截图核对面板与列表项。
    let palette_open = signal(acceptance::flag("GITUI_PALETTE"));
    // 组件画廊是独立验收窗口：⌘⇧D 打开或关闭；`GITUI_GALLERY=1` 用于截图启动时打开。
    let gallery_open = signal(acceptance::flag("GITUI_GALLERY"));
    let gallery_window_ref = signal(None);
    let settings_state = signal(store::load_settings(&store_dir));
    let git_executable: Arc<dyn Fn() -> git::GitExecutable + Send + Sync> = {
        let settings_state = settings_state;
        Arc::new(move || {
            let settings = settings_state.get_untracked();
            features::settings::commands::configured_git(&settings)
        })
    };
    let initial_git_executable = git_executable();
    {
        // 日期格式是全局显示偏好，装进 dates 模块供各视图直接读取。
        let loaded = settings_state.get_untracked();
        crate::dates::load(loaded.date_format.as_str(), loaded.date_pattern.as_str());
    }
    // 验收开关：`GITUI_FORM=1` 启动即打开「新建分支」表单，用于核对表单弹层。
    let form_state = signal(if acceptance::flag("GITUI_FORM") {
        Some(features::search::FormState::new(
            features::search::FormKind::NewBranch,
        ))
    } else {
        None
    });
    // 状态栏右端的短提示：复制成功、外部打开失败等。
    let notice = signal(Option::<String>::None);
    // diff 的并排/合并切换（设计板 04）。
    let diff_preferences = settings_state.get_untracked();
    let diff_split =
        signal(diff_preferences.diff_split && !acceptance::flag("GITUI_PROJECTED_DIFF"));
    // diff 的布局与显示选项（设计板 04）。
    let diff_options = signal(crate::shared::diff::DiffOptions {
        fold: diff_preferences.diff_fold,
        wrap: diff_preferences.diff_wrap,
        whitespace: diff_preferences.diff_whitespace,
    });
    let diff_ignore_whitespace = signal(diff_preferences.diff_ignore_whitespace);
    // 历史改写弹窗（改写说明 / 合并提交）。
    let rewrite_state = signal(Option::<features::commit::state::RewriteState>::None);
    // 命令面板的高亮行。
    let palette_selected = signal(0_usize);
    // 快捷键：注册表、录制中的动作、设置页的搜索词与改键错误。
    let shortcut_registry = signal(shortcuts::Registry::with_overrides(&store::load_shortcuts(
        &store_dir,
    )));
    let recording_shortcut = signal(Option::<&'static str>::None);
    let shortcut_query = signal(String::new());
    let shortcut_error = signal(Option::<String>::None);
    let restore_confirm = signal(acceptance::flag("GITUI_RESTORE_CONFIRM"));
    let blink_on = signal(true);
    let pending_keystroke =
        signal(acceptance::value("GITUI_PENDING_KEY").map(|combo| combo.to_string()));
    // Refs / Reflog 的入口与中栏页签共用状态；右栏详情只在明确选择记录后读取。
    let refs_selected_tab = signal(if initial_reflog {
        features::refs::state::RefsTab::Reflog
    } else {
        features::refs::state::RefsTab::Refs
    });
    // reflog 的过滤关键字（动作或说明）。
    let reflog_query = signal(String::new());
    let reflog_entries = signal(std::sync::Arc::new(Vec::new()));
    let reflog_page = signal(features::refs::state::ReflogPageState::default());
    let reflog_selection = signal(None);
    let reflog_detail = signal(None);
    let reflog_file_diff = signal(None);
    // 冲突视图的 Base 区域显隐。
    let conflict_files_open = signal(false);
    let conflict_files_mode = signal(features::merge::state::ConflictFilesMode::Tree);
    // 验收开关：`GITUI_SYNC=1` 启动即打开同步面板，用于截图核对弹层外观
    // （遮罩深浅、圆角、阴影、关闭行为）。与 GITUI_GALLERY 同思路。
    let sync_state = signal(if acceptance::flag("GITUI_SYNC") {
        Some(features::sync::state::SyncDialogState::new(
            crate::app::session::Sync::Fetch,
            None,
            None,
        ))
    } else {
        None
    });
    let agent_plan = signal(Option::<agent::Plan>::None);
    let stored_agent_preferences = store::load_agent_preferences(&store_dir);
    let agent_policies = signal({
        let mut policies = agent::Policies::default();
        for (action, permission) in &stored_agent_preferences.permissions {
            let matched = agent::Action::ALL
                .into_iter()
                .find(|candidate| candidate.id() == action);
            if let Some(action) = matched {
                policies.set(action, agent::Permission::from_id(permission.as_str()));
            }
        }
        policies
    });
    let agent_settings = signal(agent::Settings {
        automation: agent::Automation::from_id(stored_agent_preferences.automation.as_str()),
        review_millis: stored_agent_preferences.review_millis,
        protected: stored_agent_preferences.protected_branches,
    });
    let agent_audit = signal(
        store::load_agent_audit(&store_dir)
            .into_iter()
            .filter_map(|line| {
                let mut fields = line.split('\t');
                let timestamp = fields.next()?.parse().ok()?;
                let action = fields.next()?.to_string();
                let ok = fields.next()? == "ok";
                let detail = fields.next().unwrap_or("").to_string();
                return Some(agent::AuditEntry {
                    timestamp,
                    action,
                    ok,
                    detail,
                });
            })
            .collect::<Vec<_>>(),
    );
    let settings_section = {
        let section = signal(features::settings::state::Section::General);
        if let Some(name) = acceptance::value("GITUI_SETTINGS_SECTION") {
            section.set(match name.as_str() {
                "shortcuts" => features::settings::state::Section::Shortcuts,
                "agent" => features::settings::state::Section::Agent,
                "git" => features::settings::state::Section::Git,
                "credentials" => features::settings::state::Section::Credentials,
                "about" => features::settings::state::Section::About,
                _ => features::settings::state::Section::General,
            });
        }
        section
    };
    let palette_query = signal(String::new());
    let theme_mode = signal(ThemeMode::from_id(
        store::load_appearance(&store_dir)
            .unwrap_or_else(|| ThemeMode::System.id().to_string())
            .as_str(),
    ));
    nsh_core::element::set_color_scheme(theme_mode.get_untracked().appearance());
    let session = store::load_session(&store_dir);
    let initial_settings = settings_state.get_untracked();
    let initial_filter = LogFilter::default();
    let repo_override = acceptance::value("GITUI_REPO");
    // 验收模式需要在首帧前读取提交、文件或冲突数据；正常启动则恢复成延迟装载的标签。
    let eager_acceptance = acceptance::value("GITUI_MODE").is_some()
        || acceptance::flag("GITUI_CONFLICT")
        || acceptance::flag("GITUI_CONFLICT_FILES")
        || acceptance::flag("GITUI_PROJECTED_DIFF");
    let mut initial_tabs: Vec<Tab> = if let Some(path) = repo_override {
        vec![crate::app::session::load_tab_with_executable(
            &path,
            &initial_filter,
            &initial_git_executable,
        )]
    } else if initial_settings.restore_session {
        session
            .paths
            .iter()
            .map(|path| {
                if eager_acceptance {
                    crate::app::session::load_tab_with_executable(
                        path,
                        &initial_filter,
                        &initial_git_executable,
                    )
                } else {
                    let mut tab = crate::app::session::deferred_tab(path, &initial_filter);
                    tab.git_executable = initial_git_executable.clone();
                    tab
                }
            })
            .collect()
    } else {
        Vec::new()
    };
    // 验收与命令行入口：`GITUI_REPO=/path/to/repo` 直接打开指定仓库，
    // 优先于会话恢复。截图验收需要它——没有打开的仓库，历史表与变更页
    // 根本不会渲染，截图只能看到欢迎页。
    if mode.get_untracked() == Mode::Blame
        && let Some(tab) = initial_tabs.first_mut()
        && tab.error.is_none()
    {
        if !tab.files.is_empty() {
            features::history::ops::select_file(tab, 0);
            tab.blame_return_mode = Some(Mode::History);
        } else if let Some(change) = tab.changes.first() {
            let path = change.path.clone();
            features::history::ops::open_blame(tab, path.as_str(), "HEAD", Mode::Changes);
        }
    }
    if mode.get_untracked() == Mode::Changes
        && acceptance::flag("GITUI_PROJECTED_DIFF")
        && let Some(tab) = initial_tabs.first_mut()
        && !tab.changes.is_empty()
    {
        features::changes::ops::load_change_diff(tab, 0);
    }
    let preview_conflict = acceptance::flag("GITUI_CONFLICT");
    let preview_conflict_files = acceptance::flag("GITUI_CONFLICT_FILES");
    if (preview_conflict || preview_conflict_files)
        && let Some(tab) = initial_tabs
            .first_mut()
            .filter(|tab| tab.operation != git::Operation::None && !tab.conflicts.is_empty())
    {
        features::merge::ops::open_conflict(tab);
        if preview_conflict_files {
            conflict_files_open.set(true);
        }
    }
    // 验收开关：`GITUI_SETTINGS=1` 启动即打开设置窗口，用于截图核对。
    let settings_open = signal(acceptance::flag("GITUI_SETTINGS"));
    // 没有仓库时必须显示 Welcome 模态层；验收开关仅用于截图时抑制该模态层。
    let suppress_welcome = acceptance::flag("GITUI_NO_WELCOME");
    let welcome_open = signal(initial_tabs.is_empty() && !suppress_welcome);
    let active = signal(session.active.min(initial_tabs.len().saturating_sub(1)));
    for (index, tab) in initial_tabs.iter_mut().enumerate() {
        if index != active.get_untracked() {
            tab.suspend();
        }
    }
    let tabs = signal(initial_tabs);
    let quit_tabs = tabs;
    let quit_active = active;
    let quit_store_dir = store_dir.clone();
    nsh_core::element::desktop::on_app_quit(move || {
        crate::persist(&quit_store_dir, quit_active, quit_tabs);
        async {}
    });
    // 验收开关：欢迎页的表单与状态；只影响 debug 构建。
    let welcome_state = acceptance::value("GITUI_WELCOME_STATE");
    let welcome_form = acceptance::value("GITUI_WELCOME_FORM");
    if welcome_state.as_deref() == Some("recent")
        && let Some(entries) = acceptance::value("GITUI_WELCOME_RECENT")
    {
        let mut list = store::load_recent(&store_dir);
        for entry in entries.split(':').filter(|entry| !entry.trim().is_empty()) {
            let (path, branch) = match entry.split_once('|') {
                Some((path, branch)) => (path.trim(), Some(branch.trim())),
                None => (entry.trim(), None),
            };
            if path.is_empty() {
                continue;
            }
            store::remember_recent(&store_dir, &list, path);
            if let Some(branch) = branch.filter(|branch| !branch.is_empty()) {
                store::set_recent_branch(&store_dir, path, branch);
            }
            list = store::load_recent(&store_dir);
        }
    }
    let recent = signal(store::load_recent(&store_dir));

    // 欢迎页与仓库管理页的输入框。
    let welcome_query = signal(String::new());
    let clone_url = signal(String::new());
    let clone_destination = signal(String::new());
    // Clone 的额外选项（设计板 03）合成一个结构，避免把四个信号串到窗口里。
    let clone_options = signal(features::welcome::state::CloneOptions::default());
    // Init 的附带文件（设计板 03）。
    let init_files = signal(features::welcome::state::InitFiles::default());
    let welcome_open_path = signal(String::new());
    let open_error = signal(Option::<String>::None);
    let clone_error = signal(Option::<String>::None);
    let init_error = signal(Option::<String>::None);
    if welcome_state.as_deref() == Some("clone-error") {
        clone_error.set(Some(i18n::t(
            language.get_untracked().as_str(),
            "welcome.error.commandFailed",
        )));
    }
    let cloning = signal(false);
    // 克隆进度（git 的 stderr 最后一行）与取消标志。
    let clone_progress = signal(String::new());
    let clone_cancel: std::sync::Arc<std::sync::atomic::AtomicBool> =
        std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let init_path = signal(String::new());
    let init_name = signal(String::new());
    let init_branch = signal("main".to_string());
    let repo_form = signal(if welcome_state.as_deref() == Some("clone-error") {
        features::welcome::state::RepoForm::Clone
    } else {
        match welcome_form.as_deref() {
            Some("clone") => features::welcome::state::RepoForm::Clone,
            Some("init") => features::welcome::state::RepoForm::Init,
            _ => features::welcome::state::RepoForm::Open,
        }
    });
    let welcome_now = signal(store::now_unix());
    let welcome_search_ref = element_ref();

    let current_filter: Arc<dyn Fn() -> LogFilter> = {
        let tabs = tabs;
        let active = active;
        Arc::new(move || {
            return tabs
                .get_untracked()
                .get(active.get_untracked())
                .map(|tab| tab.filter.clone())
                .unwrap_or_default();
        })
    };

    // 会话动作（打开仓库、返回欢迎页、重新定位、关页签等）收进 SessionHandle。
    let session = features::SessionHandle {
        tabs,
        active,
        task_owner: Owner::current(),
        change_drafts: signal(Default::default()),
        closing_drafts: signal(false),
        welcome_open,
        dock_reopen_pending: signal(false),
        settings_open,
        settings: settings_state,
        mode,
        recent,
        store_dir: store_dir.clone(),
        filter: current_filter.clone(),
        git_executable: git_executable.clone(),
        notice,
        language,
        auxiliary: false,
        persist_session: true,
        window: window_ref,
        main_window: window_ref,
        settings_window: signal(None),
        refresh_requests: std::sync::Arc::new(std::sync::Mutex::new(
            std::collections::HashMap::new(),
        )),
    };
    session.ensure_active_tab_loaded();
    let close_session = session.clone();
    main_window.on_close_press(move |reason| {
        if reason == CloseReason::System {
            close_session.request_quit();
        } else {
            close_session.close_workspace();
        }
    });
    nsh_core::element::desktop::set_quit_request_options(
        nsh_core::desktop::QuitRequestOptions::default().system(true),
    );
    let quit_session = session.clone();
    nsh_core::element::desktop::on_quit_request(move || {
        quit_session.request_quit();
    });
    let reopen_session = session.clone();
    let reopen_settings = settings_state;
    main_window.on_focus_change(move |focused| {
        if !focused || suppress_welcome {
            return;
        }
        if reopen_session.dock_reopen_pending.get_untracked() {
            reopen_session.dock_reopen_pending.set(false);
            if reopen_settings.get_untracked().restore_session
                && !reopen_session.tabs.get_untracked().is_empty()
            {
                reopen_session.ensure_active_tab_loaded();
                reopen_session.refresh_active_tab();
                return;
            }
            reopen_session.go_welcome();
            return;
        }
        if !reopen_session.tabs.get_untracked().is_empty() {
            reopen_session.refresh_active_tab();
            return;
        }
        if !reopen_session.welcome_open.get_untracked() && !suppress_welcome {
            reopen_session.go_welcome();
        }
    });
    let session_is_hidden = session.dock_reopen_pending;
    on_reopen(move || {
        if session_is_hidden.get_untracked()
            || main_window.state().is_some_and(|state| state.minimized)
        {
            main_window.focus();
        }
    });
    // 首屏直接落在欢迎页时，列表里的分支 tag 要先按仓库当前 HEAD 刷新一次。
    if session.welcome_open.get_untracked() {
        session.refresh_recent_branches();
    }

    // 恢复操作（P3 批 B）：撤销 reflog、重置、拣选与回滚收进 RecoveryCommands。
    // 没有独立视图，入口在 refs 的 reflog 表与 history 的提交右键菜单。
    let recovery_commands = features::recovery::commands::RecoveryCommands {
        session: session.clone(),
        language,
        notice,
    };

    // 提交历史（P2 竖切的第一片）：信号收进 HistoryState，用例收进 HistoryCommands。
    let history_state = features::history::state::HistoryState {
        query: history_query,
        query_ref: element_ref(),
        focus_query_request: signal(false),
        draft: filter_draft,
        filter_open,
        filter_position: signal(None),
        filter_menu: signal(None),
        filter_tab_id: signal(None),
        quick_filter_baseline: signal(None),
        file_tree_expanded: signal(None),
        snapshot_tabs: signal(Default::default()),
        inspector_demand: signal(None),
        snapshot_tree: signal_with(None, SignalEquals::Never),
        snapshot_expanded: signal(Default::default()),
        snapshot_preview: signal_with(None, SignalEquals::Never),
        compare_mode,
        compare_refs_open: signal(false),
        compare_refs_query: signal(String::new()),
        compare_refs_draft: signal(features::history::state::CompareRefsDraft::default()),
        selected_reference: signal(None),
        fast_selection: signal(None),
        multi_commit_selection: signal(None),
        multi_anchor: signal(None),
        keyboard_nav: signal(None),
        keyboard_focus: signal(None),
        multi_commit_data: signal(None),
        commit_info_loading: signal(Vec::new()),
        commit_load_queue: std::sync::Arc::default(),
        table_ref: component_ref(),
        diff_history_anchor: signal(Default::default()),
        scroll_request: signal(None),
        visible_anchors: signal(Default::default()),
        filter: current_filter.clone(),
        author_column_width: signal(features::history::state::DEFAULT_AUTHOR_COLUMN_WIDTH),
        date_column_width: signal(features::history::state::DEFAULT_DATE_COLUMN_WIDTH),
    };
    // diff 的显示开关由 history 与 changes 共用，因此放在 shared。
    let diff_commands = crate::shared::diff::DiffCommands {
        state: crate::shared::diff::DiffState {
            split: diff_split,
            options: diff_options,
            ignore_whitespace: diff_ignore_whitespace,
        },
        settings: settings_state,
        store_dir: store_dir.clone(),
        session: session.clone(),
    };
    // 冲突解决（P3 批 A）：结果区与 base 显隐收进 MergeState，用例收进
    // MergeCommands；变更列表的冲突行要用它，所以先于 ChangesCommands 建。
    let merge_commands = features::merge::commands::MergeCommands {
        state: features::merge::state::MergeState {
            files_open: conflict_files_open,
            files_mode: conflict_files_mode,
        },
        session: session.clone(),
        language,
        notice,
    };
    let sync_commands = features::sync::commands::SyncCommands {
        state: features::sync::state::SyncState {
            dialog: sync_state,
            task: signal(None),
        },
        session: session.clone(),
        language,
        notice,
        askpass: askpass_client.clone(),
    };
    // 提交（P3 批 A）：说明、描述与改写弹窗收进 CommitState，用例收进
    // CommitCommands；历史表的改写入口与空仓库的初始提交都要用它。
    let commit_commands = features::commit::commands::CommitCommands {
        state: features::commit::state::CommitState {
            summary: commit_summary,
            description: commit_description,
            rewrite: rewrite_state,
            rebase_todo: signal(None),
            external_message: signal(Default::default()),
        },
        session: session.clone(),
        language,
        notice,
        sync: sync_commands.clone(),
    };
    let message_drafts = commit_commands.state.external_message;
    effect(move || {
        tabs.with(|tabs| {
            if message_drafts.with_untracked(|drafts| {
                drafts
                    .keys()
                    .any(|id| !tabs.iter().any(|tab| tab.id == *id))
            }) {
                message_drafts.update(|drafts| {
                    drafts.retain(|id, _| tabs.iter().any(|tab| tab.id == *id));
                });
            }
        });
    });

    // Agent（P3 批 B）：计划、权限、运行设置与审计收进 AgentState，用例收进
    // AgentCommands；设置页的 Agent 分区与提交面板的「请 Agent 起草」都用它。
    let agent_commands = features::agent::commands::AgentCommands {
        state: features::agent::state::AgentState {
            plan: agent_plan,
            running: signal(false),
            policies: agent_policies,
            settings: agent_settings,
            audit: agent_audit,
        },
        session: session.clone(),
        language,
        notice,
        store_dir: store_dir.clone(),
        commit_summary: commit_commands.state.summary,
        askpass: askpass_client.clone(),
    };
    let history_commands = features::history::commands::HistoryCommands {
        state: history_state,
        session: session.clone(),
        diff: diff_commands.clone(),
        commit: commit_commands.clone(),
        recovery: recovery_commands.clone(),
        mode,
        notice,
        language,
    };

    // 变更/暂存（P2 竖切的第二片）：清单浮层开关收进 ChangesState，用例收进
    // ChangesCommands；变更列表、选中项与选中补丁仍挂在 `Tab` 上。
    let changes_state = features::changes::state::ChangesState {
        saved_editor: signal(None),
        tsx_editor_target: signal(None),
        edits: session.change_drafts,
        changelist_open,
        rename_changelist,
        rename_changelist_value,
        collapsed_changelists,
        changelist_tree_expanded,
    };
    let changes_commands = features::changes::commands::ChangesCommands {
        state: changes_state,
        session: session.clone(),
        diff_state: diff_commands.state.clone(),
        language,
        notice,
        mode,
        merge: merge_commands.clone(),
    };

    // 设置页（P3 批 B）：设置值、分区与快捷键编辑状态收进 SettingsState，用例收进
    // SettingsCommands。本机 Git 的版本、执行路径与凭据助手在启动时探测一次。
    let git_info = match git::info_with(&initial_git_executable) {
        Ok(info) => (
            info.version,
            info.exec_path,
            git::credential_helper_with(&initial_git_executable, std::path::Path::new("."))
                .unwrap_or_default(),
        ),
        Err(error) => (error.detail(), String::new(), String::new()),
    };
    let git_folders = store::load_git_scan_folders(&store_dir);
    let git_counts: Vec<usize> = git_folders
        .iter()
        .map(|folder| store::scan_git_repositories(std::slice::from_ref(folder)).len())
        .collect();
    let git_found = store::scan_git_repositories(&git_folders);
    let git_last = if git_found.is_empty() {
        None
    } else {
        Some(store::now_unix())
    };
    let git_selected =
        features::settings::commands::load_scan_search_selection(&store_dir, &git_found);

    let settings_commands = features::settings::commands::SettingsCommands {
        state: features::settings::state::SettingsState {
            settings_state,
            settings_section,
            shortcut_registry,
            shortcut_query,
            recording_shortcut,
            shortcut_error,
            restore_confirm,
            pending_keystroke,
            blink_on,
            identity_name: signal(String::new()),
            identity_email: signal(String::new()),
            identity_use_global: signal(true),
            date_pattern: signal(settings_state.get_untracked().date_pattern),
            git_version: signal(git_info.0.clone()),
            git_exec_path: signal(git_info.1.clone()),
            credential_helper: signal(git_info.2.clone()),
            git_path: signal(settings_state.get_untracked().git_path),
            scan_folders: signal(git_folders),
            scan_counts: signal(git_counts),
            scan_found: signal(git_found),
            scan_selected: signal(git_selected),
            scan_last_at: signal(git_last),
            agent_base_url: signal(settings_state.get_untracked().agent_base_url),
            agent_temperature: signal(settings_state.get_untracked().agent_temperature.to_string()),
            agent_max_tokens: signal(settings_state.get_untracked().agent_max_tokens.to_string()),
            agent_app_key: signal(String::new()),
            ssh_keys: signal(features::settings::ssh::read_keys()),
        },
        session: session.clone(),
        language,
        notice,
        store_dir: store_dir.clone(),
        theme_mode,
        diff: diff_commands.clone(),
    };
    settings_commands.refresh_identity();
    // 验收开关：`GITUI_RECORD=<动作 id>` 启动即进入该动作的录制态，截图核对录制卡。
    if let Some(id) = acceptance::value("GITUI_RECORD") {
        let id = crate::shortcuts::ACTIONS
            .iter()
            .find(|action| action.id == id.as_str())
            .map(|action| action.id);
        if let Some(id) = id {
            settings_commands.record_shortcut(id);
            // `record_shortcut` 会清掉上一条回显；验收时把种子组合补回去，
            // 好让截图能核对「按下的键」那一行。
            if let Some(combo) = acceptance::value("GITUI_PENDING_KEY") {
                settings_commands.state.pending_keystroke.set(Some(combo));
            }
        }
    }

    // 欢迎页（P3 批 B）：表单输入收进 WelcomeState，用例收进 WelcomeCommands。
    let welcome_commands = features::welcome::commands::WelcomeCommands {
        state: features::welcome::state::WelcomeState {
            query: welcome_query,
            selected_repo: signal(None),
            clone_url,
            clone_destination,
            clone_options,
            init_files,
            init_path,
            init_name,
            init_branch,
            open_path: welcome_open_path,
            open_error,
            clone_error,
            init_error,
            cloning,
            clone_progress,
            form: repo_form,
            search_ref: welcome_search_ref,
            now: welcome_now,
        },
        session: session.clone(),
        settings: settings_commands.clone(),
        language,
        cancel: clone_cancel,
        askpass: askpass_client.clone(),
    };
    // 搜索（P3 最后一片）：命令面板、视图模式与表单浮层收进 SearchState，命令分发
    // 收进 SearchCommands。原生菜单、快捷键与面板本身都经它分发。
    let search_commands = features::search::commands::SearchCommands {
        state: features::search::state::SearchState {
            palette_open,
            palette_selected,
            palette_query,
            mode,
            form: form_state,
        },
        session: session.clone(),
        language,
        welcome: welcome_commands.clone(),
        history: history_commands.clone(),
        commit: commit_commands.clone(),
        settings: settings_commands.clone(),
        sync: sync_commands.clone(),
        sidebar_open,
        right_panel_open,
    };

    // 引用管理（P3 批 A）：页签与 reflog 过滤收进 RefsState，用例收进 RefsCommands。
    // 「切到某个提交」的确认流程归恢复功能，这里只是持有它的用例。
    let refs_state = features::refs::state::RefsState {
        push_tag: signal(None),
        delete_branch: signal(None),
        delete_tag: signal(None),
        selected_tab: refs_selected_tab,
        reflog_query,
        reflog_entries,
        reflog_page,
        reflog_selection,
        reflog_detail,
        reflog_file_diff,
    };
    let refs_commands = features::refs::commands::RefsCommands {
        state: refs_state,
        session: session.clone(),
        language,
        notice,
        history: history_commands.clone(),
        recovery: recovery_commands.clone(),
        search: search_commands.clone(),
        sync: sync_commands.clone(),
        askpass: askpass_client.clone(),
        main_tabs: tabs,
        worktree_windows: signal(Vec::new()),
        open_worktree_window: None,
    };
    // 各功能的句柄收成一个结构：主窗口版式（`app::workspace`）只取这一个参数。
    let mut handles = AppHandles {
        askpass: askpass_ui.clone(),
        session: session.clone(),
        history: history_commands.clone(),
        changes: changes_commands.clone(),
        commit: commit_commands.clone(),
        refs: refs_commands.clone(),
        sync: sync_commands.clone(),
        merge: merge_commands.clone(),
        agent: agent_commands.clone(),
        settings: settings_commands.clone(),
        search: search_commands.clone(),
        welcome: welcome_commands.clone(),
        recovery: recovery_commands.clone(),
        diff: diff_commands.clone(),
        language,
    };
    crate::app::windows::install_worktree_opener(&mut handles);

    if let Some(cx) = cx {
        let api = crate::native::app::AppApi {
            commands: welcome_commands.clone(),
            session: session.clone(),
            mode,
            askpass: askpass_ui.clone(),
            search: handles.search.clone(),
            refs: handles.refs.clone(),
            settings: handles.settings.clone(),
            sync: handles.sync.clone(),
            commit: handles.commit.clone(),
            changes: handles.changes.clone(),
            merge: handles.merge.clone(),
            history: handles.history.clone(),
            agent: handles.agent.clone(),
            gallery_open,
            gallery_window: gallery_window_ref,
        };
        crate::native::app::install_current(api.clone());
        cx.methods(api);
    }

    let worktree_windows = handles.refs.worktree_windows;
    let git_preferences =
        computed(move || settings_state.with(features::settings::commands::configured_git));
    effect(move || {
        let _ = git_preferences.get();
        for window in worktree_windows.get_untracked() {
            window.search.session.refresh_git_executable();
        }
    });

    // 欢迎页的相对时间与分组每分钟刷新一次，窗口开着时不会停在挂载时刻。
    {
        let welcome_now = welcome_now;
        spawn(async move {
            loop {
                timer(std::time::Duration::from_secs(60)).await;
                welcome_now.set(store::now_unix());
            }
        });
    }

    // 原生菜单（设计板 22）：文案随语言重建。菜单项与命令面板共用同一批动作，
    // 因此不会指向空实现；系统角色项（关闭/撤销/最小化等）由系统给文案。
    {
        let run: Arc<dyn Fn(&'static str)> = {
            let search = handles.search.clone();
            let window_handles = handles.clone();
            let gallery_open = gallery_open;
            let gallery_window = gallery_window_ref;
            Arc::new(move |id: &'static str| match id {
                "closeWindow" => {
                    crate::app::windows::close_focused_window(&window_handles, gallery_window)
                }
                "closeAllWindows" => crate::app::windows::close_all_windows(
                    &window_handles,
                    gallery_open,
                    gallery_window,
                ),
                "bringAllToFront" => crate::app::windows::bring_all_to_front(),
                _ => {
                    let is_app_command = matches!(
                        id,
                        "newTab"
                            | "repoManager"
                            | "settings"
                            | "toggleTheme"
                            | "toggleLanguage"
                            | "welcome"
                            | "helpShortcuts"
                    );
                    let commands = if is_app_command {
                        search.clone()
                    } else {
                        crate::app::windows::focused_workspace_search(&window_handles)
                            .unwrap_or_else(|| search.clone())
                    };
                    commands.run_command(id);
                }
            })
        };
        let choose_folder: Arc<dyn Fn()> = {
            let welcome = handles.welcome.clone();
            Arc::new(move || welcome.choose_folder())
        };
        let open_recent: Arc<dyn Fn(String)> = {
            let session = handles.session.clone();
            Arc::new(move |path| session.open_path(path))
        };
        let clear_recent: Arc<dyn Fn()> = {
            let recent = handles.session.recent;
            let store_dir = handles.session.store_dir.clone();
            Arc::new(move || {
                store::clear_recent(&store_dir);
                recent.set(Vec::new());
            })
        };
        effect({
            let language = language;
            let shortcuts = shortcut_registry;
            let recording = settings_commands.state.recording_shortcut;
            let recent = handles.session.recent;
            let menu_handles = handles.clone();
            let gallery_window = gallery_window_ref;
            move || {
                let lang = language.get();
                // 菜单里的加速键也取注册表：改键后菜单跟着变。
                let bindings = shortcuts.get();
                let combo = move |id: &str| bindings.combo(id).to_string();
                // 录制期间临时摘掉菜单加速键：原生菜单会先于窗口按键表消费组合键。
                let shortcuts_enabled = recording.get().is_none();
                let workspace = crate::app::windows::focused_workspace_menu_state(&menu_handles);
                let windows = crate::app::windows::menu_window_entries(
                    &menu_handles,
                    gallery_window,
                    lang.as_str(),
                );
                let menu_state = crate::app::menu::MenuState {
                    recent: recent.get(),
                    has_active_repo: workspace.is_some(),
                    sidebar_open: workspace.is_some_and(|(_, sidebar, _)| sidebar),
                    inspector_open: workspace.is_some_and(|(_, _, inspector)| inspector),
                    tab_navigation_enabled: workspace.is_some_and(|(count, _, _)| count > 1),
                    windows,
                    reference_actions: crate::app::menu::selected_reference_actions(&menu_handles),
                };
                let items = crate::app::menu::build_menu(
                    lang.as_str(),
                    run.clone(),
                    choose_folder.clone(),
                    open_recent.clone(),
                    clear_recent.clone(),
                    &menu_state,
                    &combo,
                    shortcuts_enabled,
                );
                nsh_core::element::desktop::set_application_menu(items);
                #[cfg(target_os = "macos")]
                {
                    let label = crate::i18n::t(lang.as_str(), "menu.services");
                    spawn(async move {
                        // SetMenu is queued by NSH. Link the AppKit submenu once it is installed.
                        next_frame().await;
                        crate::app::menu::register_services(&label);
                    });
                }
            }
        });
    }

    let remote_tag_targets = computed(move || {
        tabs.with(|items| {
            items
                .get(active.get())
                .filter(|tab| tab.loaded)
                .map(|tab| (tab.id, tab.refs.remotes.clone()))
        })
    });
    effect({
        let refs = handles.refs.clone();
        move || {
            if let Some((id, remotes)) = remote_tag_targets.get() {
                for remote in remotes {
                    refs.read_remote_tags_at(id, remote, false);
                }
            }
        }
    });

    let sync_task = handles.sync.state.task;
    let remote_tag_sync = computed(move || {
        sync_task.with(|task| {
            task.as_ref()
                .filter(|task| {
                    !task.cancelled
                        && task.result.as_ref().is_some_and(Result::is_ok)
                        && matches!(
                            task.kind,
                            crate::app::session::Sync::Fetch | crate::app::session::Sync::Pull
                        )
                })
                .map(|task| {
                    (
                        task.target_tab_id,
                        task.kind != crate::app::session::Sync::Push,
                    )
                })
        })
    });
    effect({
        let refs = handles.refs.clone();
        move || {
            let Some((id, restore)) = remote_tag_sync.get() else {
                return;
            };
            let remotes = tabs.with_untracked(|tabs| {
                tabs.iter()
                    .find(|tab| tab.id == id)
                    .map(|tab| tab.refs.remotes.clone())
                    .unwrap_or_default()
            });
            for remote in remotes {
                refs.read_remote_tags_at(id, remote, restore);
            }
        }
    });

    // 快捷键与命令面板导航；Esc 的浮层退出顺序也按同一份状态处理。
    crate::app::hotkeys::install(&handles, gallery_open);

    // Welcome 是主窗口内的模态层；Settings 与 AskPass 仍由 `app::windows` 创建独立窗口。
    let current_tab = computed(move || tabs.with(|tabs| tabs.get(active.get()).cloned()));
    let language_value = language;
    let handles_for_screen = handles.clone();
    let search_for_overlay = handles.search.clone();
    let refs_for_overlay = handles.refs.clone();

    return view()
        .w_full()
        .h_full()
        .flex_col()
        .overflow_hidden()
        .bg(move || design::content())
        .text_color(move || design::text())
        .child(workspace_host(tabs, tsx_host, move || {
            if tsx_host {
                crate::app::workspace::workspace_for_tsx(
                    &handles_for_screen,
                    tsx_titlebar,
                    tsx_toolbar,
                    tsx_banners,
                    tsx_statusbar,
                    tsx_right_panel,
                    tsx_blame_panel,
                    tsx_commit_panel,
                    tsx_workspace_status,
                    tsx_refs_sidebar,
                    tsx_refs_manager,
                    tsx_refs_reflog,
                    tsx_reflog_inspector,
                    tsx_history_page,
                    tsx_history_inspector,
                    tsx_children,
                )
                .into_element()
            } else {
                crate::app::workspace::workspace(&handles_for_screen).into_element()
            }
        }))
        .child(dynamic({
            let welcome = welcome_commands.clone();
            let tsx_host = cx.is_some();
            move || -> AnyElement {
                if tsx_host {
                    return view().w(px(0.0)).h(px(0.0)).into_element();
                }
                return view()
                    .child(features::welcome::view::empty_welcome(
                        &welcome.state,
                        &welcome,
                    ))
                    .child(features::welcome::view::welcome_modal(
                        &welcome.state,
                        &welcome,
                    ))
                    .into_element();
            }
        }))
        .child(dynamic({
            let slot = tsx_refs_dialogs.clone();
            let refs = handles.refs.clone();
            move || -> AnyElement {
                if tsx_host {
                    view().slot(slot.clone(), |slot| slot).into_element()
                } else {
                    view()
                        .child(features::refs::view::delete_branch_dialog(&refs))
                        .child(features::refs::view::delete_tag_dialog(&refs))
                        .child(features::refs::view::push_tag_dialog(&refs))
                        .into_element()
                }
            }
        }))
        .child(crate::app::windows::windows(
            &handles,
            tsx_host,
            tsx_settings_general,
            tsx_settings_git,
            tsx_settings_credentials,
            tsx_settings_shortcuts,
            tsx_settings_about,
            tsx_settings_agent,
        ))
        .child(dynamic({
            let commit = handles.commit.clone();
            let language = language_value;
            let tsx_host = cx.is_some();
            move || -> AnyElement {
                if tsx_host {
                    view().into_element()
                } else {
                    view()
                        .child(features::commit::rewrite_dialog::rewrite_dialog(
                            &commit.state,
                            &commit,
                            language,
                        ))
                        .child(features::commit::rewrite_dialog::rebase_todo_dialog(
                            &commit, language,
                        ))
                        .into_element()
                }
            }
        }))
        .child(dynamic({
            let slot = tsx_merge_page.clone();
            let merge = handles.merge.clone();
            let language = language_value;
            let tab = current_tab;
            let tsx_host = cx.is_some();
            move || -> AnyElement {
                if tsx_host {
                    return view().slot(slot.clone(), |slot| slot).into_element();
                }
                features::merge::view::conflict_view(&merge.state, &merge, language, tab)
                    .into_element()
            }
        }))
        .child(dynamic({
            let slot = tsx_commit_dialogs.clone();
            let commit = handles.commit.clone();
            let language = language_value;
            let tab = current_tab;
            let tsx_host = cx.is_some();
            move || -> AnyElement {
                if tsx_host {
                    view().slot(slot.clone(), |slot| slot).into_element()
                } else {
                    features::commit::hook_sheet::hook_sheet(&commit.state, &commit, language, tab)
                        .into_element()
                }
            }
        }))
        .child(dynamic({
            let sync = handles.sync.clone();
            let tsx_host = cx.is_some();
            move || -> AnyElement {
                if tsx_host {
                    view().into_element()
                } else {
                    features::sync::view::sync_dialog(
                        &sync.state,
                        &sync,
                        language_value,
                        tabs,
                        current_tab,
                    )
                    .into_element()
                }
            }
        }))
        // 表单浮层只在一扇窗口里画：设置窗口开着时归它（身份编辑从设置页进入）。
        .child(dynamic({
            let slot = tsx_search_form.clone();
            let tsx_host = cx.is_some();
            move || -> AnyElement {
                if settings_open.get() {
                    return view().w(px(0.0)).h(px(0.0)).into_element();
                }
                if tsx_host {
                    return view().slot(slot.clone(), |slot| slot).into_element();
                }
                features::search::form_overlay(
                    &search_for_overlay,
                    &refs_for_overlay,
                    language_value,
                )
                .into_element()
            }
        }))
        .child(dynamic({
            let search = handles.search.clone();
            let slot = tsx_search_palette.clone();
            let tsx_host = cx.is_some();
            move || -> AnyElement {
                if !search.state.palette_open.get() {
                    return view().w(px(0.0)).h(px(0.0)).into_element();
                }
                if tsx_host {
                    return view().slot(slot.clone(), |slot| slot).into_element();
                }
                let open_paths =
                    tabs.with(|tabs| tabs.iter().map(|tab| tab.path.clone()).collect::<Vec<_>>());
                let recent_paths: Vec<String> = recent
                    .get()
                    .iter()
                    .map(|entry| entry.path.clone())
                    .collect();
                return features::search::view::palette(
                    &search.state,
                    &search,
                    open_paths,
                    recent_paths,
                )
                .into_element();
            }
        }));
}

fn workspace_host(
    tabs: Signal<Vec<crate::app::session::Tab>>,
    force_open: bool,
    content: impl Fn() -> AnyElement + 'static,
) -> impl IntoElement {
    // 只有首个仓库打开或最后一个仓库关闭才替换主区，Tab 内部更新保留组件身份。
    when(
        move || force_open || tabs.with(|tabs| !tabs.is_empty()),
        content,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[component]
    fn WorkspaceHostFixture() -> impl IntoElement {
        let tabs = signal(vec![crate::app::session::Tab::default()]);
        let builds = std::rc::Rc::new(std::cell::Cell::new(0));
        view()
            .w_full()
            .h_full()
            .flex_col()
            .child(ui::button::button(
                || "Select commit".to_string(),
                ui::button::ButtonVariant::Secondary,
                ui::button::ButtonSize::Small,
                false,
                move || tabs.update(|tabs| tabs[0].selected = Some(1)),
            ))
            .child(workspace_host(tabs, false, move || {
                builds.set(builds.get() + 1);
                let mounted = builds.get();
                dynamic(move || {
                    scroll().w_full().h(px(100.0)).child(
                        view()
                            .h(px(1000.0))
                            .child(text(format!("Workspace mount {mounted}"))),
                    )
                })
                .into_element()
            }))
    }

    #[test]
    fn commit_selection_keeps_workspace_scroll_container() {
        let mut app = nsh_testing::Headless::start(nsh_engine::EngineConfig::new(
            nsh_core::element::Root::of::<WorkspaceHostFixture>(),
        ))
        .unwrap();
        app.first_render().unwrap();
        app.wait_for("Workspace mount 1").unwrap();
        let scroll_id = app
            .screen()
            .layout_nodes()
            .into_iter()
            .find(|node| node.scroll.is_some())
            .unwrap()
            .id;
        app.scroll("Workspace mount 1", px(250.0)).unwrap();
        app.press("Select commit").unwrap();
        app.wait(std::time::Duration::from_millis(50)).unwrap();
        assert!(
            app.screen()
                .layout_nodes()
                .iter()
                .any(|node| node.id == scroll_id),
            "选中提交不得重建 workspace 的滚动容器"
        );
    }
}
