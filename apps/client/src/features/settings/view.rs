//! 设置页（设计板 23–27）：左侧导航 + 右侧分区设置。
//!
//! 窗口壳与 General 已按画板重做；Shortcuts / Git / Agent / Credentials / About
//! 仍沿用旧的 section 组合，后续阶段逐个替换。

use super::commands::SettingsCommands;
use super::state::{self, Section, SettingsState};
use crate::app::session::Tab;
use crate::brand::{self, ThemeMode};
use crate::design;
use crate::i18n;
use crate::ui;
use nsh_core::prelude::*;
use std::sync::Arc;

/// 左侧导航宽度（设计板 `.settings-side` 208）。
const SIDE_W: f32 = 208.0;

pub(crate) fn settings(
    state: &SettingsState,
    cmd: &SettingsCommands,
    tab: Option<Tab>,
    tsx_general: Option<Slot>,
    tsx_git: Option<Slot>,
    tsx_credentials: Option<Slot>,
    tsx_shortcuts: Option<Slot>,
    tsx_about: Option<Slot>,
    tsx_agent: Option<Slot>,
) -> impl IntoElement + use<> {
    let language = cmd.language;
    let section = state.settings_section;
    return view()
        .w_full()
        .h_full()
        .flex_col()
        .bg(move || design::content())
        .child(
            view()
                .w_full()
                .flex_1()
                .min_h_0()
                .flex_row()
                .child(dynamic(move || {
                    let _ = section.get();
                    side(language, section).into_element()
                }))
                .child(main(
                    state,
                    cmd,
                    tab,
                    tsx_general,
                    tsx_git,
                    tsx_credentials,
                    tsx_shortcuts,
                    tsx_about,
                    tsx_agent,
                )),
        )
        .child(restore_confirm(state, cmd));
}

/// 「恢复默认快捷键」的确认弹层。
///
/// 用应用自绘而不是原生 `NSAlert`：原生弹窗没有取消键，且图标只能是应用图标
/// （开发版与未打包的应用图标是系统占位图），无法满足这里的两个反馈。
fn restore_confirm(state: &SettingsState, cmd: &SettingsCommands) -> AnyElement {
    let language = cmd.language;
    let open = state.restore_confirm;
    let reset = cmd.clone();
    return dynamic(move || -> AnyElement {
        let reset = reset.clone();
        let cancel = ui::button::button(
            move || i18n::t(language.get().as_str(), "common.cancel"),
            ui::button::ButtonVariant::Secondary,
            ui::button::ButtonSize::Regular,
            false,
            move || open.set(false),
        )
        .into_element();
        let confirm = ui::button::button(
            move || i18n::t(language.get().as_str(), "confirm.restoreShortcutsAction"),
            ui::button::ButtonVariant::Danger,
            ui::button::ButtonSize::Regular,
            false,
            move || reset.restore_shortcuts(),
        )
        .into_element();
        let message =
            text(move || i18n::t(language.get().as_str(), "confirm.restoreShortcutsMessage"))
                .text_size(px(ui::BODY))
                .line_height(px(ui::BODY_LINE))
                .text_color(move || design::text2());
        ui::dialog::dialog_with_close(
            open.get(),
            420.0,
            move || i18n::t(language.get().as_str(), "confirm.restoreShortcutsTitle"),
            move || crate::i18n::t(language.get().as_str(), "common.close"),
            message,
            vec![cancel, confirm],
            move || open.set(false),
        )
    });
}

fn side(language: Signal<SharedString>, section: Signal<Section>) -> impl IntoElement {
    let mut groups: Vec<AnyElement> = Vec::new();
    for (title_key, items) in state::groups() {
        let mut rows: Vec<AnyElement> = Vec::new();
        for item in items {
            rows.push(
                ui::row::nav_row(
                    move || i18n::t(language.get().as_str(), item.key()),
                    item.icon(),
                    section.get_untracked() == *item,
                    move || section.set(*item),
                )
                .into_element(),
            );
        }
        groups.push(
            view()
                .w_full()
                .flex_col()
                .gap(px(1.0))
                .child(
                    view()
                        .w_full()
                        .h(px(24.0))
                        .mt(px(8.0))
                        .px(px(8.0))
                        .items_start()
                        .child(
                            text(move || i18n::t(language.get().as_str(), title_key))
                                .text_size(px(ui::SECONDARY))
                                .line_height(px(ui::SECONDARY_LINE))
                                .font_weight(FontWeight(600))
                                .text_color(move || design::text3()),
                        ),
                )
                .child(rows)
                .into_element(),
        );
    }
    return view()
        .w(px(SIDE_W))
        .h_full()
        .flex_shrink_0()
        .flex_col()
        .p(px(8.0))
        .bg(move || design::sidebar())
        .border_r_1()
        .border_color(move || design::line())
        .child(
            view()
                .w_full()
                .px(px(2.0))
                .pt(px(6.0))
                .pb(px(12.0))
                .flex_row()
                .items_center()
                .gap(px(8.0))
                .child(ui::icon::brand_mark(28.0))
                .child(
                    view()
                        .flex_col()
                        .child(
                            text(move || i18n::t(language.get().as_str(), "settings.title"))
                                .text_size(px(ui::BODY))
                                .line_height(px(15.0))
                                .font_weight(FontWeight(600))
                                .text_color(move || design::text()),
                        )
                        .child(
                            text(brand::version_line())
                                .text_size(px(ui::META))
                                .line_height(px(ui::SECONDARY_LINE))
                                .text_color(move || design::text3()),
                        ),
                ),
        )
        .child(groups);
}

/// 设置页渲染需要的回调集合：把 `SettingsCommands` 的方法包成视图用的 `Arc`。
struct SettingsActions {
    set_theme: Arc<dyn Fn(ThemeMode)>,
    set_language: Arc<dyn Fn(&'static str)>,
    set_update_mode: Arc<dyn Fn(String)>,
    set_launch_restore: Arc<dyn Fn(bool)>,
    set_date_style: Arc<dyn Fn(crate::i18n::DateStyle)>,
    set_date_pattern: Arc<dyn Fn(String)>,
    save_identity: Arc<dyn Fn(String, String)>,
    clear_identity: Arc<dyn Fn()>,
    set_use_global: Arc<dyn Fn(bool)>,
    check_updates: Arc<dyn Fn()>,
    open_browser: Arc<dyn Fn(String)>,
    record_shortcut: Arc<dyn Fn(&'static str)>,
    ask_restore: Arc<dyn Fn()>,
    clear_shortcut: Arc<dyn Fn(&'static str)>,
    reset_shortcut: Arc<dyn Fn(&'static str)>,
}

impl SettingsActions {
    fn new(cmd: &SettingsCommands) -> SettingsActions {
        let theme = cmd.clone();
        let language = cmd.clone();
        let update = cmd.clone();
        let launch = cmd.clone();
        let date_style = cmd.clone();
        let date_pattern = cmd.clone();
        let save_identity = cmd.clone();
        let clear_identity = cmd.clone();
        let use_global = cmd.clone();
        let check_updates = cmd.clone();
        let browser = cmd.clone();
        let record = cmd.clone();
        let restore = cmd.clone();
        let clear = cmd.clone();
        let reset = cmd.clone();
        return SettingsActions {
            set_theme: Arc::new(move |mode: ThemeMode| theme.set_theme(mode)),
            set_language: Arc::new(move |language_id: &'static str| {
                language.set_language(language_id)
            }),
            set_update_mode: Arc::new(move |mode: String| update.set_update_mode(mode)),
            set_launch_restore: Arc::new(move |restore: bool| launch.set_launch_restore(restore)),
            set_date_style: Arc::new(move |style: crate::i18n::DateStyle| {
                date_style.set_date_style(style)
            }),
            set_date_pattern: Arc::new(move |pattern: String| {
                date_pattern.set_date_pattern(pattern)
            }),
            save_identity: Arc::new(move |name: String, email: String| {
                save_identity.save_identity(name, email)
            }),
            clear_identity: Arc::new(move || clear_identity.clear_identity()),
            set_use_global: Arc::new(move |enabled: bool| {
                use_global.set_use_global_identity(enabled)
            }),
            check_updates: Arc::new(move || check_updates.check_updates()),
            open_browser: Arc::new(move |url: String| {
                crate::shared::os::open_browser(browser.notice, browser.language, url)
            }),
            record_shortcut: Arc::new(move |id: &'static str| record.record_shortcut(id)),
            ask_restore: {
                let confirm = restore.state.restore_confirm;
                Arc::new(move || confirm.set(true))
            },
            clear_shortcut: Arc::new(move |id: &'static str| clear.clear_shortcut(id)),
            reset_shortcut: Arc::new(move |id: &'static str| reset.reset_shortcut(id)),
        };
    }
}

#[allow(clippy::too_many_arguments)]
fn main(
    state: &SettingsState,
    cmd: &SettingsCommands,
    tab: Option<Tab>,
    tsx_general: Option<Slot>,
    tsx_git: Option<Slot>,
    tsx_credentials: Option<Slot>,
    tsx_shortcuts: Option<Slot>,
    tsx_about: Option<Slot>,
    tsx_agent: Option<Slot>,
) -> impl IntoElement + use<> {
    let language = cmd.language;
    let theme_mode = cmd.theme_mode;
    let settings_state = state.settings_state;
    let section = state.settings_section;
    let identity_name = state.identity_name;
    let identity_email = state.identity_email;
    let identity_use_global = state.identity_use_global;
    let date_pattern = state.date_pattern;
    let has_repo = tab.is_some();
    let shortcut_registry = state.shortcut_registry;
    let shortcut_query = state.shortcut_query;
    let recording_shortcut = state.recording_shortcut;
    let shortcut_error = state.shortcut_error;
    let pending_keystroke = state.pending_keystroke;
    let blink_on = state.blink_on;
    let diff = cmd.diff.clone();
    let set_file_tree: Arc<dyn Fn(bool)> = {
        let diff = diff.clone();
        Arc::new(move |enabled: bool| diff.set_file_tree(enabled))
    };
    let set_tree_flag: Arc<dyn Fn(&'static str, bool)> = {
        let diff = diff.clone();
        Arc::new(move |which: &'static str, value: bool| diff.set_tree_flag(which, value))
    };
    let git_cmd = cmd.clone();
    let agent_cmd = cmd.clone();
    let credentials_cmd = cmd.clone();
    let git_page = tsx_git;
    let credentials_page = tsx_credentials;
    let shortcuts_page = tsx_shortcuts;
    let about_page = tsx_about;
    let agent_page = tsx_agent;
    let api = SettingsActions::new(cmd);
    return view().flex_1().min_w_0().h_full().child(
        scroll().w_full().h_full().child(
            view()
                .w_full()
                .pt(px(24.0))
                .pb(px(24.0))
                .px(px(28.0))
                .flex_col()
                .child(ui::setting_row::page_header(
                    move || i18n::t(language.get().as_str(), section.get().title_key()),
                    move || i18n::t(language.get().as_str(), section_subtitle_key(section.get())),
                ))
                .child(dynamic(move || -> AnyElement {
                    let _ = settings_state.get();
                    let _ = theme_mode.get();
                    let _ = identity_name.get();
                    let _ = identity_email.get();
                    let _ = identity_use_global.get();
                    let _ = date_pattern.get();
                    let _ = git_cmd.state.git_version.get();
                    let _ = git_cmd.state.git_exec_path.get();
                    let _ = git_cmd.state.git_path.get();
                    let _ = git_cmd.state.scan_folders.get();
                    let _ = git_cmd.state.scan_counts.get();
                    let _ = git_cmd.state.scan_found.get();
                    let _ = git_cmd.state.scan_selected.get();
                    let _ = git_cmd.state.scan_last_at.get();
                    match section.get() {
                        Section::General => {
                            if let Some(slot) = tsx_general {
                                view().slot(Some(slot), |slot| slot).into_element()
                            } else {
                                super::general::general(
                                    language,
                                    theme_mode,
                                    settings_state,
                                    identity_name,
                                    identity_email,
                                    identity_use_global,
                                    date_pattern,
                                    has_repo,
                                    api.set_theme.clone(),
                                    api.set_language.clone(),
                                    api.set_update_mode.clone(),
                                    api.set_launch_restore.clone(),
                                    set_file_tree.clone(),
                                    set_tree_flag.clone(),
                                    api.set_date_style.clone(),
                                    api.set_date_pattern.clone(),
                                    api.save_identity.clone(),
                                    api.clear_identity.clone(),
                                    api.set_use_global.clone(),
                                    api.check_updates.clone(),
                                )
                                .into_element()
                            }
                        }
                        Section::About => {
                            if let Some(slot) = about_page {
                                view().slot(Some(slot), |slot| slot).into_element()
                            } else {
                                super::about::about(language, api.open_browser.clone())
                                    .into_element()
                            }
                        }
                        Section::Git => {
                            if let Some(slot) = git_page {
                                view().slot(Some(slot), |slot| slot).into_element()
                            } else {
                                super::git::git_page(git_cmd.clone()).into_element()
                            }
                        }
                        Section::Shortcuts => {
                            if let Some(slot) = shortcuts_page {
                                view().slot(Some(slot), |slot| slot).into_element()
                            } else {
                                super::shortcuts::shortcuts_page(
                                    language,
                                    shortcut_registry,
                                    shortcut_query,
                                    recording_shortcut,
                                    shortcut_error,
                                    pending_keystroke,
                                    blink_on,
                                    api.record_shortcut.clone(),
                                    api.ask_restore.clone(),
                                    api.clear_shortcut.clone(),
                                    api.reset_shortcut.clone(),
                                )
                                .into_element()
                            }
                        }
                        Section::Credentials => {
                            if let Some(slot) = credentials_page {
                                view().slot(Some(slot), |slot| slot).into_element()
                            } else {
                                super::credentials::credentials_page(credentials_cmd.clone())
                                    .into_element()
                            }
                        }
                        Section::Agent => {
                            if let Some(slot) = agent_page {
                                view().slot(Some(slot), |slot| slot).into_element()
                            } else {
                                super::agent::agent_page(agent_cmd.clone()).into_element()
                            }
                        }
                    }
                })),
        ),
    );
}

fn section_subtitle_key(section: Section) -> &'static str {
    return match section {
        Section::General => "settings.subtitleGeneral",
        Section::Shortcuts => "settings.subtitleShortcuts",
        Section::Agent => "settings.subtitleAgent",
        Section::Git => "settings.subtitleGit",
        Section::Credentials => "settings.subtitleCredentials",
        Section::About => "settings.subtitleAbout",
    };
}
