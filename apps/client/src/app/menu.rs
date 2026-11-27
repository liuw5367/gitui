//! 原生菜单：菜单栏的分组、文案与加速键，随语言重建。
//!
//! 菜单项与命令面板共用同一批动作（都经 `SearchCommands::run_command` 分发），
//! 系统角色项（撤销/最小化等）由系统给文案。

use nsh_core::desktop::MenuRole;
use nsh_core::element::desktop::MenuItem;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use store::RecentRepo;

use crate::i18n;

pub(crate) type WindowMenuEntry = crate::app::windows::MenuWindowEntry;

pub(crate) struct MenuState {
    pub(crate) recent: Vec<RecentRepo>,
    pub(crate) has_active_repo: bool,
    pub(crate) sidebar_open: bool,
    pub(crate) inspector_open: bool,
    pub(crate) tab_navigation_enabled: bool,
    pub(crate) windows: Vec<WindowMenuEntry>,
    pub(crate) reference_actions: Vec<MenuItem>,
}

/// 构建原生菜单。`language` 取当前语言，切换语言后重建即可。
pub(crate) fn build_menu(
    language: &str,
    run: Arc<dyn Fn(&'static str)>,
    choose_folder: Arc<dyn Fn()>,
    open_recent: Arc<dyn Fn(String)>,
    clear_recent: Arc<dyn Fn()>,
    state: &MenuState,
    combo: &dyn Fn(&str) -> String,
    shortcuts: bool,
) -> Vec<MenuItem> {
    // 录制快捷键时不给菜单挂加速键：原生 NSMenu 的键等价物会先于窗口按键表
    // 消费组合键，否则录制 ⌘O / ⌘P 等只会触发菜单命令，无法改键。
    let shortcut_item = |item: MenuItem, id: &str| {
        if shortcuts {
            item.shortcut(&combo(id))
        } else {
            item
        }
    };
    let lang = language;
    let menu = move |key: &'static str| i18n::t(lang, key);
    let menu_run = {
        let run = run.clone();
        move |id: &'static str| {
            let run = run.clone();
            return move || run(id);
        }
    };
    let recent_labels = recent_labels(&state.recent);
    let mut recent_items = Vec::with_capacity(state.recent.len() + 2);
    if state.recent.is_empty() {
        recent_items.push(MenuItem::new(menu("menu.noRecent")).disabled(true));
    } else {
        for (repo, label) in state.recent.iter().zip(recent_labels) {
            recent_items.push(MenuItem::new(label).on_select({
                let open_recent = open_recent.clone();
                let path = repo.path.clone();
                move || open_recent(path.clone())
            }));
        }
    }
    recent_items.push(MenuItem::separator());
    recent_items.push(
        MenuItem::new(menu("menu.clearRecent"))
            .disabled(state.recent.is_empty())
            .on_select({
                let clear_recent = clear_recent.clone();
                move || clear_recent()
            }),
    );
    return vec![
        MenuItem::submenu(
            crate::brand::PRODUCT_NAME,
            vec![
                MenuItem::role(MenuRole::About),
                MenuItem::separator(),
                shortcut_item(MenuItem::new(menu("menu.settings")), "settings")
                    .on_select(menu_run("settings")),
                MenuItem::separator(),
                MenuItem::submenu(menu("menu.services"), Vec::new()),
                MenuItem::separator(),
                MenuItem::role(MenuRole::Hide),
                MenuItem::role(MenuRole::HideOthers),
                MenuItem::role(MenuRole::ShowAll),
                MenuItem::separator(),
                MenuItem::role(MenuRole::Quit),
            ],
        ),
        MenuItem::submenu(
            menu("menu.app.file"),
            vec![
                shortcut_item(MenuItem::new(menu("menu.openRepo")), "open").on_select({
                    let choose_folder = choose_folder.clone();
                    move || choose_folder()
                }),
                MenuItem::submenu(menu("menu.openRecent"), recent_items)
                    .disabled(state.recent.is_empty()),
                MenuItem::separator(),
                shortcut_item(MenuItem::new(menu("menu.newTab")), "newTab")
                    .on_select(menu_run("newTab")),
                shortcut_item(MenuItem::new(menu("menu.closeTab")), "closeTab")
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("closeTab")),
                MenuItem::new(menu("menu.closeWindow")).on_select(menu_run("closeWindow")),
                MenuItem::new(menu("menu.closeAllWindows"))
                    .shortcut("alt+mod+w")
                    .on_select(menu_run("closeAllWindows")),
                MenuItem::separator(),
            ],
        ),
        MenuItem::submenu(
            menu("menu.app.edit"),
            vec![
                MenuItem::role(MenuRole::Undo),
                MenuItem::role(MenuRole::Redo),
                MenuItem::separator(),
                MenuItem::role(MenuRole::Cut),
                MenuItem::role(MenuRole::Copy),
                MenuItem::role(MenuRole::Paste),
                MenuItem::role(MenuRole::SelectAll),
            ],
        ),
        MenuItem::submenu(
            menu("menu.app.view"),
            vec![
                shortcut_item(MenuItem::new(menu("menu.commandPalette")), "openPalette")
                    .on_select(menu_run("openPalette")),
                MenuItem::separator(),
                MenuItem::new(menu("menu.showHistory"))
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("history")),
                MenuItem::new(menu("menu.showChanges"))
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("changes")),
                MenuItem::new(menu(if state.sidebar_open {
                    "menu.hideSidebar"
                } else {
                    "menu.showSidebar"
                }))
                .disabled(!state.has_active_repo)
                .on_select(menu_run("sidebar")),
                MenuItem::new(menu(if state.inspector_open {
                    "menu.hideInspector"
                } else {
                    "menu.showInspector"
                }))
                .disabled(!state.has_active_repo)
                .on_select(menu_run("inspector")),
                MenuItem::separator(),
                MenuItem::role(MenuRole::ToggleFullScreen),
                MenuItem::separator(),
                shortcut_item(MenuItem::new(menu("menu.cycleAppearance")), "toggleTheme")
                    .on_select(menu_run("toggleTheme")),
                MenuItem::new(menu("menu.switchLanguage")).on_select(menu_run("toggleLanguage")),
            ],
        ),
        MenuItem::submenu(
            menu("menu.app.repository"),
            vec![
                MenuItem::new(menu("menu.fetch"))
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("fetch")),
                MenuItem::new(menu("menu.pull"))
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("pull")),
                MenuItem::new(menu("menu.push"))
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("push")),
                MenuItem::separator(),
                shortcut_item(MenuItem::new(menu("menu.refresh")), "refresh")
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("refresh")),
                MenuItem::new(menu("menu.openTerminal"))
                    .disabled(!state.has_active_repo)
                    .on_select(menu_run("openTerminal")),
                MenuItem::new(menu("menu.repoManager")).on_select(menu_run("repoManager")),
                MenuItem::submenu(
                    menu("menu.referenceActions"),
                    state.reference_actions.clone(),
                )
                .disabled(state.reference_actions.is_empty()),
            ],
        ),
        MenuItem::submenu(
            menu("menu.app.window"),
            window_menu(language, run.clone(), combo, shortcuts, state),
        ),
        MenuItem::submenu(
            menu("menu.app.help"),
            vec![
                MenuItem::new(menu("menu.keyboardShortcuts")).on_select(menu_run("helpShortcuts")),
                MenuItem::separator(),
                MenuItem::new(menu("menu.welcome")).on_select(menu_run("welcome")),
            ],
        ),
    ];
}

pub(crate) fn selected_reference_actions(
    handles: &crate::app::handles::AppHandles,
) -> Vec<MenuItem> {
    use crate::features::refs::view::{
        local_branch_menu_items, remote_branch_menu_items, tag_menu_items,
    };
    let refs = if nsh_core::element::desktop::main_window()
        .state()
        .is_some_and(|state| state.focused)
    {
        handles.refs.clone()
    } else {
        let Some(window) = handles
            .refs
            .worktree_windows
            .get()
            .into_iter()
            .find(|window| window.window.state().is_some_and(|state| state.focused))
        else {
            return Vec::new();
        };
        window.refs
    };
    let Some((id, reference)) = refs.history.state.selected_reference.get() else {
        return Vec::new();
    };
    let active = refs.session.active.get();
    refs.session.tabs.with(|tabs| {
        let Some(tab) = tabs
            .get(active)
            .filter(|tab| tab.id == id && tab.error.is_none())
        else {
            return Vec::new();
        };
        let lang = handles.language;
        let can_rebase = matches!(&tab.head, git::HeadState::Branch(_))
            && tab.operation == git::Operation::None
            && tab.status.is_empty();
        let items = if let Some(branch) = reference
            .strip_prefix("refs/heads/")
            .and_then(|name| tab.refs.branches.iter().find(|branch| branch.name == name))
        {
            local_branch_menu_items(
                lang,
                &refs,
                id,
                branch.name.clone(),
                branch.current,
                tab.branch.clone(),
                can_rebase,
                false,
            )
        } else if let Some(branch) = reference.strip_prefix("refs/remotes/").and_then(|name| {
            tab.refs
                .remote_branches
                .iter()
                .find(|branch| branch.full_name() == name)
        }) {
            remote_branch_menu_items(
                lang,
                &refs,
                id,
                branch.remote.clone(),
                branch.name.clone(),
                tab.branch.clone(),
                can_rebase,
            )
        } else if let Some(name) = reference.strip_prefix("refs/tags/")
            && tab.refs.tags.iter().any(|tag| tag == name)
        {
            tag_menu_items(
                lang,
                &refs,
                id,
                name.to_string(),
                tab.refs.remotes.clone(),
                None,
            )
        } else {
            return Vec::new();
        };
        crate::ui::menu::visible_items(items)
    })
}

/// AppKit populates and validates the current Services submenu.
#[cfg(target_os = "macos")]
pub(crate) fn register_services(label: &str) {
    use nsh_platform_macos::objc2_foundation::NSString;
    use nsh_platform_macos::{objc2::MainThreadMarker, objc2_app_kit::NSApplication};

    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let app = NSApplication::sharedApplication(mtm);
    let services = app
        .mainMenu()
        .and_then(|bar| bar.itemAtIndex(0))
        .and_then(|item| item.submenu())
        .and_then(|menu| menu.itemWithTitle(&NSString::from_str(label)))
        .and_then(|item| item.submenu());
    if let Some(menu) = services.as_deref() {
        app.setServicesMenu(Some(menu));
    }
}

fn window_menu(
    language: &str,
    run: Arc<dyn Fn(&'static str)>,
    combo: &dyn Fn(&str) -> String,
    shortcuts: bool,
    state: &MenuState,
) -> Vec<MenuItem> {
    let menu = |key| i18n::t(language, key);
    let menu_run = {
        let run = run.clone();
        move |id: &'static str| {
            let run = run.clone();
            move || run(id)
        }
    };
    let shortcut_item = |item: MenuItem, id: &str| {
        if shortcuts {
            item.shortcut(&combo(id))
        } else {
            item
        }
    };
    let mut items = vec![
        MenuItem::role(MenuRole::Minimize),
        MenuItem::role(MenuRole::Zoom),
        MenuItem::separator(),
        shortcut_item(MenuItem::new(menu("menu.previousTab")), "prevTab")
            .disabled(!state.tab_navigation_enabled)
            .on_select(menu_run("prevTab")),
        shortcut_item(MenuItem::new(menu("menu.nextTab")), "nextTab")
            .disabled(!state.tab_navigation_enabled)
            .on_select(menu_run("nextTab")),
        MenuItem::separator(),
        MenuItem::new(menu("menu.bringAllToFront"))
            .disabled(state.windows.is_empty())
            .on_select(menu_run("bringAllToFront")),
        MenuItem::separator(),
    ];
    if state.windows.is_empty() {
        items.push(MenuItem::new(menu("menu.noWindows")).disabled(true));
        return items;
    }
    let mut counts = HashMap::new();
    for entry in &state.windows {
        *counts.entry(entry.0.to_lowercase()).or_insert(0) += 1;
    }
    let mut entries: Vec<&WindowMenuEntry> = state.windows.iter().collect();
    entries.sort_by(|left, right| left.0.cmp(&right.0));
    for entry in entries {
        let label = if counts.get(&entry.0.to_lowercase()).copied().unwrap_or(0) > 1 {
            entry
                .1
                .as_ref()
                .map(|detail| format!("{} — {detail}", entry.0))
                .unwrap_or_else(|| entry.0.clone())
        } else {
            entry.0.clone()
        };
        let window = entry.2.clone();
        items.push(
            MenuItem::new(label)
                .checked(entry.3)
                .on_select(move || window.focus()),
        );
    }
    return items;
}

#[cfg(test)]
mod menu_tests {
    use super::*;

    /// 菜单文案全部来自 locales：两种语言都必须能取到，且内容不同。
    #[test]
    fn menu_labels_exist_in_both_languages() {
        let keys = [
            "menu.app.file",
            "menu.app.edit",
            "menu.app.view",
            "menu.app.repository",
            "menu.app.window",
            "menu.app.help",
            "menu.openRepo",
            "menu.openRecent",
            "menu.noRecent",
            "menu.clearRecent",
            "menu.closeTab",
            "menu.services",
            "menu.referenceActions",
            "menu.closeWindow",
            "menu.closeAllWindows",
            "menu.commandPalette",
            "menu.showHistory",
            "menu.showChanges",
            "menu.showSidebar",
            "menu.hideSidebar",
            "menu.showInspector",
            "menu.hideInspector",
            "menu.previousTab",
            "menu.nextTab",
            "menu.bringAllToFront",
            "menu.noWindows",
            "menu.uiGallery",
            "menu.cycleAppearance",
            "menu.switchLanguage",
            "menu.fetch",
            "menu.pull",
            "menu.push",
            "menu.refresh",
            "menu.repoManager",
            "menu.openTerminal",
            "menu.settings",
            "menu.welcome",
            "menu.keyboardShortcuts",
        ];
        for key in keys {
            let english = i18n::t(i18n::DEFAULT_LANGUAGE, key);
            let chinese = i18n::t(i18n::ZH_HANS_LANG, key);
            assert_ne!(english, key, "{key} 在英文里缺文案");
            assert_ne!(chinese, key, "{key} 在中文里缺文案");
            assert_ne!(english, chinese, "{key} 两种语言不应相同");
        }
    }

    #[test]
    fn duplicate_recent_names_include_their_parent_directory() {
        let recent = vec![
            RecentRepo {
                path: "/work/alpha/project".to_string(),
                opened_at: 2,
                branch: String::new(),
            },
            RecentRepo {
                path: "/archive/beta/project".to_string(),
                opened_at: 1,
                branch: String::new(),
            },
        ];

        let labels = recent_labels(&recent);

        assert!(labels[0].contains("project"));
        assert!(labels[0].contains("alpha"));
        assert!(labels[1].contains("beta"));
    }

    #[test]
    fn native_menu_build_accepts_close_all_shortcut() {
        let bindings = crate::shortcuts::Registry::defaults();
        let combo = |id: &str| bindings.combo(id).to_string();
        let state = MenuState {
            recent: Vec::new(),
            has_active_repo: false,
            sidebar_open: false,
            inspector_open: false,
            tab_navigation_enabled: false,
            reference_actions: Vec::new(),
            windows: Vec::new(),
        };
        let items = build_menu(
            "en",
            Arc::new(|_| {}),
            Arc::new(|| {}),
            Arc::new(|_| {}),
            Arc::new(|| {}),
            &state,
            &combo,
            true,
        );

        assert!(!items.is_empty());
    }
}

fn recent_labels(recent: &[RecentRepo]) -> Vec<String> {
    let mut counts = HashMap::new();
    for repo in recent {
        *counts
            .entry(repo_name(&repo.path).to_lowercase())
            .or_insert(0) += 1;
    }
    return recent
        .iter()
        .map(|repo| {
            let name = repo_name(&repo.path);
            if counts.get(&name.to_lowercase()).copied().unwrap_or(0) < 2 {
                return name;
            }
            let parent = Path::new(&repo.path)
                .parent()
                .map(|path| path.display().to_string())
                .filter(|path| !path.is_empty())
                .unwrap_or_else(|| repo.path.clone());
            return format!("{name} — {parent}");
        })
        .collect();
}

fn repo_name(path: &str) -> String {
    return Path::new(path)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| path.to_string());
}
