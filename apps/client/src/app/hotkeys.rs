//! 快捷键：把清单里的每个组合各绑一次，按下时查注册表决定跑哪个命令。
//!
//! 注册表是可改的（设置页 25 的 Record / Restore Defaults），而 nsh 0.6.0 的
//! `on_key` 只能在挂载时绑定一次，所以绑定的是「组合」而不是「动作」。命令面板的
//! 上下移动/回车与 Esc 的层层退出也在这里，因为退出顺序要读各功能的浮层状态。

use crate::app::handles::AppHandles;
use crate::features::history::state::{KeyboardNav, NavKind};
use crate::shortcuts;
use nsh_core::prelude::*;
use std::sync::Arc;

/// 安装全部全局快捷键；`gallery_open` 是组件画廊的开关（⌘⇧D，调试入口）。
pub(crate) fn install(handles: &AppHandles, gallery_open: Signal<bool>) {
    let auxiliary = handles.session.auxiliary;
    let tabs = handles.session.tabs;
    let session = handles.session.clone();
    for combo in shortcuts::catalog() {
        let pressed = combo.clone();
        let settings_cmd = handles.settings.clone();
        let registry = settings_cmd.state.shortcut_registry;
        let recording = settings_cmd.state.recording_shortcut;
        let run: Arc<dyn Fn(&'static str)> = {
            let search = handles.search.clone();
            Arc::new(move |id: &'static str| search.run_command(id))
        };
        let options = if matches!(combo.as_str(), "mod+enter" | "mod+w") {
            KeyOptions {
                when: nsh_core::keymap::When::Always,
                ..Default::default()
            }
        } else {
            KeyOptions::default()
        };
        let session = session.clone();
        on_key_with(combo.as_str(), options, move |_| {
            // 录制期间按键只用于改键，不执行命令。
            if recording.get_untracked().is_some() {
                return;
            }
            if pressed == "mod+w" && !auxiliary && tabs.with_untracked(|tabs| tabs.is_empty()) {
                if session.window_focused() {
                    session.close_workspace();
                }
                return;
            }
            if let Some(id) = registry.get_untracked().action_for(pressed.as_str()) {
                if auxiliary && id == "openPalette" {
                    return;
                }
                run(id);
            }
        });
    }
    // 录制中按 Backspace（Mac 的 Delete）清空当前动作的绑定。
    on_key("backspace", {
        let settings_cmd = handles.settings.clone();
        let recording = handles.settings.state.recording_shortcut;
        move |_| {
            if let Some(id) = recording.get_untracked() {
                settings_cmd.clear_shortcut(id);
            }
        }
    });

    // 组件画廊：调试入口，独立于命令注册表，避免 P0 就改动快捷键清单。
    on_key("mod+shift+d", move |_| {
        gallery_open.set(!gallery_open.get_untracked());
    });

    // 命令面板的键盘导航：↑↓ 移动高亮，↵ 执行，打开面板时高亮回到第一行。
    // 结果表由 `SearchCommands` 自己算，和高亮用的是同一份。面板关闭时 ↑↓
    // 落到 History 提交列表，所以在下面与提交列表共用绑定。
    on_key("enter", {
        let search = handles.search.clone();
        move |_| search.activate_selected()
    });

    // Esc 层层退出：先关最上面的浮层，再退到过滤器；都不开时什么也不做。
    on_key("escape", {
        let sync_commands_for_esc = handles.sync.clone();
        let filter_open = handles.history.state.filter_open;
        let search_state = handles.search.state;
        let palette_open = search_state.palette_open;
        let changelist_open = handles.changes.state.changelist_open;
        let sync_state = sync_commands_for_esc.state.dialog;
        let form_state = search_state.form;
        let rewrite_state = handles.commit.state.rewrite;
        let tabs = handles.session.tabs;
        let welcome_open = handles.session.welcome_open;
        let delete_tag = handles.refs.state.delete_tag;
        let push_tag = handles.refs.state.push_tag;
        let active = handles.session.active;
        let recording = handles.settings.state.recording_shortcut;
        let multi_selection_for_esc = handles.history.state.multi_commit_selection;
        let multi_data_for_esc = handles.history.state.multi_commit_data;
        let multi_anchor_for_esc = handles.history.state.multi_anchor;
        let history_mode_for_esc = handles.history.mode;
        move |_| {
            if gallery_open.get_untracked() {
                gallery_open.set(false);
                return;
            }
            // 录制中按 Esc 只取消录制，不继续关下面的浮层。
            if recording.get_untracked().is_some() {
                recording.set(None);
                return;
            }
            if push_tag.get_untracked().is_some() {
                push_tag.set(None);
                return;
            }
            if delete_tag.get_untracked().is_some() {
                delete_tag.set(None);
                return;
            }
            if rewrite_state.get_untracked().is_some() {
                rewrite_state.set(None);
                return;
            }
            if form_state.get_untracked().is_some() {
                form_state.set(None);
                return;
            }
            if sync_state.get_untracked().is_some() {
                sync_state.set(None);
                return;
            }
            if palette_open.get_untracked() {
                palette_open.set(false);
                return;
            }
            if welcome_open.get_untracked() {
                if tabs.with_untracked(|tabs| !tabs.is_empty()) {
                    welcome_open.set(false);
                }
                return;
            }
            let current = active.get_untracked();
            let mut list = tabs.get_untracked();
            if let Some(tab) = list.get_mut(current)
                && tab.hook_open
            {
                tab.hook_open = false;
                tabs.set(list);
                return;
            }
            if changelist_open.get_untracked() {
                changelist_open.set(false);
                return;
            }
            if history_mode_for_esc.get_untracked() == crate::Mode::History
                && multi_selection_for_esc.get_untracked().is_some()
            {
                multi_selection_for_esc.set(None);
                multi_data_for_esc.set(None);
                multi_anchor_for_esc.set(None);
                return;
            }
            filter_open.set(false);
        }
    });

    // History 提交列表的方向键：裸 ↑↓ 移动并切换提交，⇧ 从锚点扩选，⌘ 把
    // 当前行加入/移出多选。表格聚焦时裸 ↑↓ 由 DataTable 自己处理，这里的
    // 绑定在表格外（冷启动、检查器）兜底；命令面板打开时 ↑↓ 归面板。
    {
        let history = handles.history.clone();
        let search = handles.search.clone();
        let plain_options = KeyOptions {
            repeat: true,
            ..Default::default()
        };
        on_key_with("down", plain_options, {
            let history = history.clone();
            let search = search.clone();
            move |_| {
                if search.state.palette_open.get_untracked() {
                    search.move_selection(true);
                    return;
                }
                history.request_keyboard_nav(KeyboardNav {
                    kind: NavKind::Plain,
                    delta: 1,
                });
            }
        });
        on_key_with("up", plain_options, {
            let history = history.clone();
            let search = search.clone();
            move |_| {
                if search.state.palette_open.get_untracked() {
                    search.move_selection(false);
                    return;
                }
                history.request_keyboard_nav(KeyboardNav {
                    kind: NavKind::Plain,
                    delta: -1,
                });
            }
        });
        for (combo, kind, delta) in [
            ("shift+down", NavKind::Shift, 1),
            ("shift+up", NavKind::Shift, -1),
            ("mod+down", NavKind::Toggle, 1),
            ("mod+up", NavKind::Toggle, -1),
        ] {
            let history = history.clone();
            let options = KeyOptions {
                repeat: true,
                ..Default::default()
            };
            on_key_with(combo, options, move |_| {
                history.request_keyboard_nav(KeyboardNav { kind, delta });
            });
        }
    }

    // 键盘导航请求的消费：按当前可见行执行并移动表格焦点，保证搜索/筛选后
    // 行序与表格一致。
    {
        let history = handles.history.clone();
        let mode = handles.history.mode;
        let active = handles.session.active;
        let tabs = handles.session.tabs;
        let palette_open = handles.search.state.palette_open;
        let form_open = handles.search.state.form;
        let welcome_open = handles.session.welcome_open;
        let sync_dialog = handles.sync.state.dialog;
        let changelist_open = handles.changes.state.changelist_open;
        let rewrite = handles.commit.state.rewrite;
        let recording = handles.settings.state.recording_shortcut;
        effect(move || {
            let Some(nav) = history.state.keyboard_nav.get() else {
                return;
            };
            let blocked = recording.get_untracked().is_some()
                || palette_open.get_untracked()
                || welcome_open.get_untracked()
                || form_open.get_untracked().is_some()
                || sync_dialog.get_untracked().is_some()
                || changelist_open.get_untracked()
                || rewrite.get_untracked().is_some()
                || history.state.filter_open.get_untracked()
                || history.state.filter_menu.get_untracked().is_some()
                || mode.get_untracked() != crate::Mode::History;
            if blocked {
                history.state.keyboard_nav.set(None);
                return;
            }
            let Some(tab) = tabs.get_untracked().get(active.get_untracked()).cloned() else {
                history.state.keyboard_nav.set(None);
                return;
            };
            let rows = crate::features::history::ops::visible_commit_indices(
                &tab.commits,
                history.state.query.get_untracked().as_str(),
                tab.selected,
            );
            let focus_row = history
                .state
                .keyboard_focus
                .get_untracked()
                .filter(|(tab_id, _)| *tab_id == tab.id)
                .and_then(|(_, sha)| rows.iter().position(|index| tab.commits[*index].sha == sha))
                .or_else(|| {
                    tab.selected_commit().and_then(|commit| {
                        rows.iter()
                            .position(|index| tab.commits[*index].sha == commit.sha)
                    })
                });
            let target = history.apply_keyboard_nav(nav, &rows, focus_row);
            history.state.keyboard_nav.set(None);
            if let Some(row) = target {
                let visible_row = rows.get(row).and_then(|index| tab.commits.get(*index));
                if let Some(commit) = visible_row {
                    history
                        .state
                        .keyboard_focus
                        .set(Some((tab.id, commit.sha.clone())));
                }
                history.state.scroll_request.set(Some(row));
            }
        });
    }
}

/// 设置窗口自己的按键：录制改键，以及录制中的 Esc 取消与 ⌫ 清空。
///
/// 这些绑定必须挂在**窗口内容挂载时**（`on_key` 的生命周期跟着挂载它的 owner
/// 走）：放进会随录制状态重建的 `dynamic` 子树里，重绑定与清理都不可靠，按下
/// 组合键不会触发改键。主窗口与设置窗口各有一份按键表，互不串窗。
pub(crate) fn install_settings_window(
    settings: &crate::features::settings::commands::SettingsCommands,
) {
    let settings = settings.clone();
    let recording = settings.state.recording_shortcut;
    let restore_confirm = settings.state.restore_confirm;
    for combo in shortcuts::catalog() {
        let cmd = settings.clone();
        // 写回注册表的是**绑定的清单组合**，不是平台规范化后的按键串：
        // `Registry::rebind` 只接受 `catalog()` 里的原样字符串。
        let bound = combo.clone();
        on_key_with(
            combo.as_str(),
            KeyOptions {
                when: nsh_core::keymap::When::Always,
                // 没在录制时把手让给输入框和其它默认行为，不能吞掉设置页里的组合键。
                pass_through: true,
                ..Default::default()
            },
            move |_| {
                // 确认弹层开着时不改键，避免在弹层后面误改。
                if restore_confirm.get_untracked() {
                    return;
                }
                if let Some(id) = recording.get_untracked() {
                    cmd.rebind_shortcut(id, bound.clone());
                }
            },
        );
    }
    // 录制时回显按下的组合：可绑定清单之外的常见按法（⌥/⌃ 系列等）也要有反馈，
    // 否则按下去像是录制没生效。这些绑定只用于回显与解释原因。
    for combo in shortcuts::observable() {
        let cmd = settings.clone();
        let bound = combo.clone();
        on_key_with(
            combo.as_str(),
            KeyOptions {
                when: nsh_core::keymap::When::Always,
                pass_through: true,
                ..Default::default()
            },
            move |_| {
                if restore_confirm.get_untracked() {
                    return;
                }
                if let Some(id) = recording.get_untracked() {
                    cmd.rebind_shortcut(id, bound.clone());
                }
            },
        );
    }
    // Esc 先关确认弹层，再取消录制；设置窗口本身不因 Esc 关闭
    // （见 windows.rs 的 close_on_escape）。
    on_key_with(
        "escape",
        KeyOptions {
            when: nsh_core::keymap::When::Always,
            pass_through: true,
            ..Default::default()
        },
        {
            let cmd = settings.clone();
            move |_| {
                if restore_confirm.get_untracked() {
                    restore_confirm.set(false);
                    return;
                }
                if recording.get_untracked().is_some() {
                    cmd.cancel_recording();
                }
            }
        },
    );
    // ⌫ 清空当前动作的绑定；与主窗口一致，输入框使用时让位。
    on_key("backspace", {
        let cmd = settings.clone();
        move |_| {
            if restore_confirm.get_untracked() {
                return;
            }
            if let Some(id) = recording.get_untracked() {
                cmd.clear_shortcut(id);
            }
        }
    });
    // 录制卡里的光标柱靠 `blink_on` 闪烁（红点常亮，不参与闪烁）。
    //
    // 这个循环必须挂在**窗口内容**这层稳定 owner 上：先前版本在 `record_shortcut`
    // 里 `spawn`，而那个方法由列表行里的 Record 按钮调用——设置 `recording_shortcut`
    // 会让包含该按钮的 `dynamic` 子树重建、owner 被释放，nsh 随即取消它名下的任务，
    // 于是「录制中」的光标一次都不闪（只有启动时经 `GITUI_RECORD` 直接录制的那条
    // 路径能闪，因为它的 owner 是根）。
    //
    // `set_interval` 每 530ms 跑一次，录制结束就把光标恢复常亮；窗口关闭时 owner
    // 释放、定时器随任务一起取消，不需要额外的停止逻辑。
    {
        let blink_on = settings.state.blink_on;
        let recording = settings.state.recording_shortcut;
        set_interval(std::time::Duration::from_millis(530), move || {
            if recording.get_untracked().is_some() {
                blink_on.set(!blink_on.get_untracked());
            } else {
                blink_on.set(true);
            }
        });
    }
}

/// 向 NSH 注册本 crate 的原生组件。
///
/// `#[native_module]` 入口本身必须在 crate 根（`lib.rs`，NSH 的生成代码按
/// `crate::__nsh_native_module` 调用），这里只是它的实现体。
pub(crate) fn register(registry: &mut Registry) {
    registry.register::<crate::App>();
}
