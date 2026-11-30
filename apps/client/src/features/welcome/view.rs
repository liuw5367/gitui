//! 欢迎页（设计板 01 / 02 + 03 的入口）：左侧仓库栏 + 右侧英雄区与
//! Open / Clone / Init 三分段表单。
//!
//! 设计稿把「打开 / 克隆 / 新建」放在独立的仓库管理页（03）；按使用反馈合并进
//! 欢迎页：欢迎页本身就是入口页，打开仓库后进入多标签主窗口。
//!
//! 状态：有最近仓库（01）、没有仓库（02）、克隆中、克隆失败。
//!
//! 界面全部由 `crate::ui` 组合：字号与控件高度取原生刻度，颜色取自 `design`。
//! 设计稿的协议切换（HTTPS / SSH）没有后端含义（协议由 URL 决定），这里不放置
//! 无法生效的控件；差异记在 `docs/DESIGN-HANDOFF.md` 的偏离清单。

use super::commands::WelcomeCommands;
use super::state::{CloneProtocol, WelcomeState};
use crate::design;
use crate::features::SessionHandle;
use crate::features::settings::state::Section;
use crate::i18n;
use crate::ui;
use crate::ui::button::{ButtonSize, ButtonVariant, button, icon_button_tip};
use nsh_core::prelude::*;
use std::cell::Cell;
use std::collections::HashSet;
use std::path::PathBuf;
use std::rc::Rc;
use store::RecentRepo;

/// 右栏内容的最大宽度（设计板 01 的 `.wsection`；窗口收窄后同步收窄）。
const MAIN_MAX_WIDTH: f32 = 520.0;
/// 右栏内边距：上、左右、下。
const MAIN_PAD: (f32, f32, f32) = (44.0, 40.0, 30.0);
/// 英雄区应用标记的边长（画板 64；按反馈缩小，避免压过标题）。
const APP_MARK: f32 = 44.0;

pub(crate) fn welcome(state: &WelcomeState, cmd: &WelcomeCommands) -> impl IntoElement + use<> {
    let language = cmd.language;
    let recent = cmd.session.recent;
    let query = state.query;
    let cloning = state.cloning;
    let clone_progress = state.clone_progress;
    return view()
        .w_full()
        .h_full()
        .flex_row()
        .bg(move || design::content())
        .child(sidebar(
            language,
            recent,
            cmd.settings.state.scan_found,
            query,
            state.now,
            cmd.clone(),
        ))
        .child(
            view()
                .flex_1()
                .flex_grow(3.0)
                .min_w_0()
                .h_full()
                .overflow_hidden()
                .child(
                    scroll().w_full().h_full().child(
                        view()
                            .w_full()
                            .pt(px(MAIN_PAD.0))
                            .pb(px(MAIN_PAD.2))
                            .px(px(MAIN_PAD.1))
                            .flex_col()
                            .child(hero(language))
                            .child(entry_section(language, state.clone(), cmd.clone())),
                    ),
                )
                .child(cloning_indicator(
                    language,
                    cloning,
                    clone_progress,
                    cmd.clone(),
                )),
        );
}

/// 空会话直接呈现卡片，标题区域不受模态遮罩拦截。
pub(crate) fn empty_welcome(
    state: &WelcomeState,
    cmd: &WelcomeCommands,
) -> impl IntoElement + use<> {
    let tabs = cmd.session.tabs;
    let state = state.clone();
    let cmd = cmd.clone();
    when(
        move || tabs.with(|tabs| tabs.is_empty()),
        move || {
            const CARD_MAX_HEIGHT: f32 = 600.0;
            let vertical_gap = signal(ui::GAP_XL);
            view()
                .w_full()
                .flex_1()
                .min_h_0()
                .flex_col()
                .child(
                    view()
                        .w_full()
                        .h(px(crate::design::metrics::TITLEBAR_H))
                        .flex_shrink_0()
                        .bg(design::titlebar)
                        .items_center()
                        .justify_center()
                        .window_drag(true)
                        .child(
                            text(crate::brand::PRODUCT_NAME)
                                .text_size(px(ui::BODY))
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(design::text),
                        ),
                )
                .child(
                    view()
                        .relative()
                        .w_full()
                        .flex_1()
                        .min_h_0()
                        .overflow_hidden()
                        .items_center()
                        .justify_center()
                        .p(px(ui::GAP_XL))
                        .on_layout(move |bounds: &Bounds<Points>| {
                            let gap =
                                ((bounds.size.height.0 - CARD_MAX_HEIGHT) / 2.0).max(ui::GAP_XL);
                            if (vertical_gap.get_untracked() - gap).abs() > 0.5 {
                                vertical_gap.set(gap);
                            }
                        })
                        .child(welcome_graph(false))
                        .child(welcome_graph(true))
                        .child(welcome_horizontal_graph(false, vertical_gap))
                        .child(welcome_horizontal_graph(true, vertical_gap))
                        .child(
                            view()
                                .relative()
                                .w_full()
                                .h_full()
                                .max_w(px(900.0))
                                .max_h(px(CARD_MAX_HEIGHT))
                                .rounded(px(crate::design::metrics::RADIUS_PANEL + 2.0))
                                .overflow_hidden()
                                .border_1()
                                .border_color(move || design::line_strong())
                                .shadow_lg()
                                .child(welcome(&state, &cmd)),
                        ),
                )
        },
    )
}

fn welcome_graph(right: bool) -> impl IntoElement {
    let drawing = if right {
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 700" width="160" height="700" fill="none">
          <g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <path d="M117 20v185c0 35-22 60-63 60H12 M76 75h68 M144 122v236c0 34-17 54-50 54H22 M112 305v196c0 31-21 51-51 51H5 M141 468v177 M44 351h48 M30 630h86"/>
            <circle cx="117" cy="20" r="4"/><circle cx="76" cy="75" r="4"/><circle cx="54" cy="265" r="4"/><circle cx="144" cy="122" r="4"/><circle cx="22" cy="412" r="4"/><circle cx="61" cy="552" r="4"/><circle cx="30" cy="630" r="4"/>
          </g>
          <g fill="currentColor"><circle cx="144" cy="75" r="4"/><circle cx="117" cy="205" r="4"/><circle cx="112" cy="305" r="4"/><circle cx="94" cy="412" r="4"/><circle cx="141" cy="645" r="4"/></g>
        </svg>"#
    } else {
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 700" width="160" height="700" fill="none">
          <g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <path d="M21 34v225 M21 123c0 38 33 67 76 67h62 M52 81h94 M47 273v174c0 31 23 55 56 55h47 M78 313h62 M15 385v189c0 32 22 49 56 49h72 M86 408h70 M49 669h80"/>
            <circle cx="21" cy="34" r="4"/><circle cx="52" cy="81" r="4"/><circle cx="97" cy="190" r="4"/><circle cx="47" cy="273" r="4"/><circle cx="78" cy="313" r="4"/><circle cx="103" cy="502" r="4"/><circle cx="71" cy="623" r="4"/><circle cx="129" cy="669" r="4"/>
          </g>
          <g fill="currentColor"><circle cx="21" cy="123" r="4"/><circle cx="146" cy="81" r="4"/><circle cx="15" cy="385" r="4"/><circle cx="86" cy="408" r="4"/><circle cx="47" cy="447" r="4"/><circle cx="49" cy="669" r="4"/></g>
        </svg>"#
    };
    let graph = view().absolute().top(px(0.0)).bottom(px(0.0)).w(px(160.0));
    let graph = if right {
        graph.right(px(0.0))
    } else {
        graph.left(px(0.0))
    };
    graph.child(
        svg(nsh_core::element::ImageSrc::svg_markup(drawing))
            .w_full()
            .h_full()
            .text_color(design::line_soft),
    )
}

fn welcome_horizontal_graph(bottom: bool, gap: Signal<f32>) -> impl IntoElement {
    let drawing = if bottom {
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 32" width="900" height="32" fill="none">
          <g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <path d="M46 19h185c24 0 33-11 58-11h67 M170 27h155 M410 13h76 M524 23h174c19 0 28-12 49-12h99 M752 27h81"/>
            <circle cx="46" cy="19" r="3"/><circle cx="356" cy="8" r="3"/><circle cx="524" cy="23" r="3"/><circle cx="846" cy="11" r="3"/>
          </g>
          <g fill="currentColor"><circle cx="231" cy="19" r="3"/><circle cx="486" cy="13" r="3"/><circle cx="698" cy="23" r="3"/><circle cx="833" cy="27" r="3"/></g>
        </svg>"#
    } else {
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 32" width="900" height="32" fill="none">
          <g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <path d="M35 12h148c21 0 32 13 55 13h74 M121 5h126 M367 21h120c19 0 31-14 52-14h102 M682 22h160 M761 9h85"/>
            <circle cx="35" cy="12" r="3"/><circle cx="312" cy="25" r="3"/><circle cx="367" cy="21" r="3"/><circle cx="641" cy="7" r="3"/><circle cx="842" cy="22" r="3"/>
          </g>
          <g fill="currentColor"><circle cx="183" cy="12" r="3"/><circle cx="247" cy="5" r="3"/><circle cx="487" cy="21" r="3"/><circle cx="682" cy="22" r="3"/></g>
        </svg>"#
    };
    let graph = view()
        .absolute()
        .left(px(0.0))
        .right(px(0.0))
        .h(move || px(gap.get()))
        .flex_col()
        .items_center()
        .justify_center();
    let graph = if bottom {
        graph.bottom(px(0.0))
    } else {
        graph.top(px(0.0))
    };
    graph.child(
        svg(nsh_core::element::ImageSrc::svg_markup(drawing))
            .w_full()
            .max_w(px(900.0))
            .h(move || px((gap.get() - 8.0).min(32.0)))
            .text_color(design::line_soft),
    )
}

/// 在主窗口内显示仓库选择模态层；空会话时必须先打开仓库才能关闭。
pub(crate) fn welcome_modal(
    state: &WelcomeState,
    cmd: &WelcomeCommands,
) -> impl IntoElement + use<> {
    let open = cmd.session.welcome_open;
    let tabs = cmd.session.tabs;
    let language = cmd.language;
    let session = cmd.session.clone();
    let title_language = language;
    let close_language = language;
    let close_tabs = tabs;
    let close_session = session.clone();
    let welcome_state = state.clone();
    let welcome_cmd = cmd.clone();

    return ui::dialog::modal_with_dismissal(
        move || open.get() && tabs.with(|tabs| !tabs.is_empty()),
        move || i18n::t(title_language.get().as_str(), "welcome.windowTitle"),
        200,
        move || {
            let tabs = close_tabs;
            let close_session = close_session.clone();
            let close_button = dynamic(move || -> AnyElement {
                if tabs.get().is_empty() {
                    return view().w(px(0.0)).h(px(0.0)).into_element();
                }
                let session = close_session.clone();
                return view()
                    .absolute()
                    .top(px(ui::GAP))
                    .right(px(ui::GAP))
                    .z_index(1)
                    .child(icon_button_tip(
                        "x",
                        move || i18n::t(close_language.get().as_str(), "common.close"),
                        ButtonSize::Small,
                        false,
                        move || i18n::t(close_language.get().as_str(), "common.close"),
                        move || {
                            if !tabs.get_untracked().is_empty() {
                                session.welcome_open.set(false);
                            }
                        },
                    ))
                    .into_element();
            });
            return ui::dialog::modality(
                view()
                    .relative()
                    .w(px(900.0))
                    .h(px(600.0))
                    .rounded(px(crate::design::metrics::RADIUS_PANEL + 2.0))
                    .overflow_hidden()
                    .border_1()
                    .border_color(move || design::line_strong())
                    .bg(move || design::token("popover"))
                    .shadow_lg()
                    .child(welcome(&welcome_state, &welcome_cmd))
                    .child(close_button),
            )
            .into_element();
        },
        move || welcome_can_dismiss(tabs.get().len()),
        move || !tabs.get_untracked().is_empty(),
        move || {
            if !session.tabs.get_untracked().is_empty() {
                session.welcome_open.set(false);
            }
        },
    );
}

fn welcome_can_dismiss(open_tab_count: usize) -> bool {
    open_tab_count > 0
}

/// 克隆进行中的提示：浮在右下角，不遮挡表单。
///
/// 未克隆时整块不渲染——留下 0 高的带边框卡片会画出一条横线（右下角那条多余的
/// 横线就是它）。
fn cloning_indicator(
    language: Signal<SharedString>,
    cloning: Signal<bool>,
    progress: Signal<String>,
    cmd: WelcomeCommands,
) -> impl IntoElement {
    let cancel = cmd.clone();
    return view()
        .absolute()
        .bottom(px(ui::GAP_XL))
        .right(px(ui::GAP_XL))
        .child(dynamic(move || -> AnyElement {
            if !cloning.get() {
                return view().w(px(0.0)).h(px(0.0)).into_element();
            }
            let stage = progress.get();
            let label = if stage.trim().is_empty() {
                i18n::t(language.get().as_str(), "welcome.cloneWorking")
            } else {
                stage
            };
            let cancel = cancel.clone();
            return view()
                .h(px(36.0))
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .px(px(ui::GAP_LG))
                .rounded(px(8.0))
                .border_1()
                .border_color(move || design::line())
                .bg(move || design::panel())
                .child(ui::icon::icon_view(
                    "refresh",
                    ui::icon::IconSize::Inline,
                    design::accent,
                ))
                .child(
                    text(move || label.clone())
                        .text_size(px(ui::SECONDARY))
                        .line_height(px(ui::SECONDARY_LINE))
                        .text_color(move || design::text2())
                        .text_overflow(nsh_core::EllipsizeMode::Tail),
                )
                .child(button(
                    move || i18n::t(language.get().as_str(), "common.cancel"),
                    ButtonVariant::Secondary,
                    ButtonSize::Small,
                    false,
                    move || cancel.cancel_clone(),
                ))
                .into_element();
        }));
}

fn sidebar(
    language: Signal<SharedString>,
    recent: Signal<Vec<RecentRepo>>,
    scanned: Signal<Vec<String>>,
    query: Signal<String>,
    now: Signal<i64>,
    cmd: WelcomeCommands,
) -> impl IntoElement {
    let session = cmd.session.clone();
    let choose_folder = cmd.clone();
    let updates = cmd.clone();
    let settings = cmd.clone();
    let forget = cmd.clone();
    let scan = cmd.clone();
    let scan_last_at = cmd.settings.state.scan_last_at;
    let search_ref = cmd.state.search_ref;
    let count_open = session.tabs;
    let selected_repo = cmd.state.selected_repo;
    let navigation_recent = recent;
    let navigation_scanned = scanned;
    let navigation_query = query;
    let navigation_now = now;
    let navigation_cmd = cmd.clone();
    let focus_selection = selected_repo;
    let navigation_owner = Rc::new(Cell::new(None::<Owner>));
    let install_navigation = navigation_owner.clone();
    let navigation_recent_for_focus = navigation_recent;
    let navigation_scanned_for_focus = navigation_scanned;
    let navigation_query_for_focus = navigation_query;
    let navigation_now_for_focus = navigation_now;
    let navigation_cmd_for_focus = navigation_cmd.clone();
    search_ref.on_focus_in(move || {
        focus_selection.set(Some(0));
        if install_navigation
            .get()
            .is_none_or(|owner| !owner.is_live())
        {
            install_navigation.set(Some(register_repository_navigation(
                navigation_recent_for_focus,
                navigation_scanned_for_focus,
                navigation_query_for_focus,
                navigation_now_for_focus,
                focus_selection,
                navigation_cmd_for_focus.clone(),
            )));
        }
    });
    let blur_selection = selected_repo;
    let remove_navigation = navigation_owner.clone();
    search_ref.on_focus_out(move || {
        blur_selection.set(None);
        if let Some(owner) = remove_navigation.take() {
            owner.dispose();
        }
    });
    let dispose_navigation = navigation_owner;
    cleanup(move || {
        if let Some(owner) = dispose_navigation.take() {
            owner.dispose();
        }
    });
    return view()
        .flex_1()
        .flex_grow(2.0)
        .min_w_0()
        .h_full()
        .flex_col()
        .bg(move || design::sidebar())
        .border_r_1()
        .border_color(move || design::line())
        // 标题 + 最近/已打开计数 + 打开按钮
        .child(
            view()
                .w_full()
                .pt(px(ui::GAP_LG))
                .pb(px(ui::GAP_SM))
                .px(px(ui::GAP_LG))
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .child(
                    view()
                        .flex_1()
                        .min_w_0()
                        .flex_col()
                        .child(
                            text(move || i18n::t(language.get().as_str(), "welcome.repositories"))
                                .text_size(px(ui::TITLE))
                                .line_height(px(20.0))
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(move || design::text()),
                        )
                        .child(
                            text(move || {
                                i18n::with_arguments(
                                    language.get().as_str(),
                                    "welcome.recentSummary",
                                    &[
                                        ("recent", recent.get().len().to_string()),
                                        ("open", count_open.get().len().to_string()),
                                    ],
                                )
                            })
                            .text_size(px(ui::META))
                            .line_height(px(ui::SECONDARY_LINE))
                            .text_color(move || design::text3()),
                        ),
                )
                .child(button(
                    move || i18n::t(language.get().as_str(), "welcome.openFolder"),
                    ButtonVariant::Secondary,
                    ButtonSize::Small,
                    false,
                    {
                        let choose_folder = choose_folder.clone();
                        move || choose_folder.choose_folder()
                    },
                )),
        )
        // 搜索
        .child(view().w_full().px(px(ui::GAP_LG)).pb(px(ui::GAP_SM)).child(
            ui::text_input::search_field_ref(
                query,
                move || i18n::t(language.get().as_str(), "welcome.search"),
                Some("⌘F"),
                move |text| {
                    query.set(text.to_string());
                    selected_repo.set(Some(0));
                },
                &search_ref,
            ),
        ))
        // 最近记录与扫描结果都参与有查询的结果；扫描资格只影响命令面板。
        .child(
            view().w_full().flex_1().min_h_0().px(px(ui::GAP_SM)).child(
                scroll().w_full().h_full().child(
                    view().w_full().py(px(ui::GAP_XS)).flex_col().child(dynamic(
                        move || -> AnyElement {
                            let all = recent.get();
                            let scanned_all = scanned.get();
                            let now_value = now.get();
                            let query_value = query.get();
                            let query_empty = query_value.trim().is_empty();
                            if all.is_empty() && query_empty {
                                let scan = scan.clone();
                                return view()
                                    .w_full()
                                    .px(px(ui::GAP_SM))
                                    .pt(px(24.0))
                                    .child(ui::section::empty_card(
                                        "folder-plus",
                                        move || {
                                            i18n::t(language.get().as_str(), "welcome.noRecent")
                                        },
                                        Some(Box::new(move || {
                                            let lang = language.get();
                                            if scan_last_at.get().is_some() {
                                                let count = scanned.with(Vec::len);
                                                if count == 0 {
                                                    return i18n::t(
                                                        lang.as_str(),
                                                        "settings.scanEmpty",
                                                    );
                                                }
                                                return i18n::with_arguments(
                                                    lang.as_str(),
                                                    "welcome.scanFound",
                                                    &[("count", count.to_string())],
                                                );
                                            }
                                            i18n::t(lang.as_str(), "welcome.noRecentHint")
                                        })),
                                        Some(
                                            button(
                                                move || {
                                                    i18n::t(language.get().as_str(), "welcome.scan")
                                                },
                                                ButtonVariant::Secondary,
                                                ButtonSize::Small,
                                                false,
                                                move || scan.scan_repositories(),
                                            )
                                            .into_element(),
                                        ),
                                    ))
                                    .into_element();
                            }
                            let (visible, visible_scanned) =
                                matching_repositories(&all, &scanned_all, &query_value);
                            if visible.is_empty() && visible_scanned.is_empty() {
                                return ui::section::empty(
                                    move || i18n::t(language.get().as_str(), "welcome.noMatch"),
                                    Some(Box::new(move || {
                                        i18n::t(language.get().as_str(), "welcome.noMatchHint")
                                    })),
                                    None,
                                )
                                .into_element();
                            }
                            // 已打开状态从当前标签页读取，标签变化后图标标记跟着更新。
                            let open_paths: HashSet<PathBuf> = count_open
                                .get()
                                .iter()
                                .map(|tab| repository_identity(&tab.path))
                                .collect();
                            let ordered_paths =
                                ordered_repo_paths(&visible, &visible_scanned, now_value);
                            let selected_index = selected_repo
                                .get()
                                .map(|index| index.min(ordered_paths.len().saturating_sub(1)));
                            let mut row_refs = Vec::with_capacity(ordered_paths.len());
                            let mut row_index = 0;
                            // 画板只有 Today / Previous 7 days；超过 7 天的记录
                            // 单独放进 Earlier，否则会从 12 条上限里消失。
                            let mut list = view().w_full().flex_col();
                            for (label_key, bucket) in [
                                ("welcome.groupToday", RecentBucket::Today),
                                ("welcome.groupWeek", RecentBucket::Week),
                                ("welcome.groupEarlier", RecentBucket::Earlier),
                            ] {
                                let items: Vec<RecentRepo> = visible
                                    .iter()
                                    .filter(|repo| bucket_of(repo.opened_at, now_value) == bucket)
                                    .cloned()
                                    .collect();
                                if items.is_empty() {
                                    continue;
                                }
                                list = list.child(ui::section::section_label_upper(move || {
                                    i18n::t(language.get().as_str(), label_key)
                                }));
                                let mut rows = view().w_full().flex_col().gap(px(ui::GAP_XS));
                                for repo in items {
                                    let is_open =
                                        open_paths.contains(&repository_identity(&repo.path));
                                    let selected = selected_index == Some(row_index);
                                    row_index += 1;
                                    let row_ref = element_ref();
                                    row_refs.push(row_ref);
                                    rows = rows.child(view().w_full().element_ref(&row_ref).child(
                                        repo_row(
                                            language,
                                            repo.path,
                                            repo.branch,
                                            is_open,
                                            selected,
                                            true,
                                            session.clone(),
                                            forget.clone(),
                                        ),
                                    ));
                                }
                                list = list.child(rows);
                            }
                            if !visible_scanned.is_empty() {
                                list = list.child(ui::section::section_label_upper(move || {
                                    i18n::t(language.get().as_str(), "welcome.groupScanned")
                                }));
                                let mut rows = view().w_full().flex_col().gap(px(ui::GAP_XS));
                                for path in visible_scanned {
                                    let is_open = open_paths.contains(&repository_identity(&path));
                                    let selected = selected_index == Some(row_index);
                                    row_index += 1;
                                    let row_ref = element_ref();
                                    row_refs.push(row_ref);
                                    rows = rows.child(view().w_full().element_ref(&row_ref).child(
                                        repo_row(
                                            language,
                                            path,
                                            String::new(),
                                            is_open,
                                            selected,
                                            false,
                                            session.clone(),
                                            forget.clone(),
                                        ),
                                    ));
                                }
                                list = list.child(rows);
                            }
                            let rows = row_refs;
                            effect(move || {
                                let selected_index = selected_repo.get();
                                if let Some(index) = selected_index
                                    .map(|index| index.min(rows.len().saturating_sub(1)))
                                    && let Some(row_ref) = rows.get(index)
                                {
                                    row_ref.reveal(
                                        nsh_core::RevealOptions::default()
                                            .vertical(nsh_core::ScrollAlignment::Nearest)
                                            .animated(false),
                                    );
                                }
                            });
                            return list.into_element();
                        },
                    )),
                ),
            ),
        )
        // 底部：版本与检查更新
        .child(
            view()
                .w_full()
                .h(px(36.0))
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .px(px(ui::GAP_LG))
                .border_t_1()
                .border_color(move || design::line())
                .child(
                    text(crate::brand::version_line())
                        .text_size(px(ui::META))
                        .line_height(px(ui::SECONDARY_LINE))
                        .text_color(move || design::text3()),
                )
                .child(view().flex_1())
                .child(icon_button_tip(
                    "refresh",
                    move || i18n::t(language.get().as_str(), "welcome.checkUpdates"),
                    ButtonSize::Small,
                    false,
                    move || i18n::t(language.get().as_str(), "welcome.checkUpdates"),
                    {
                        let updates = updates.clone();
                        move || updates.check_updates()
                    },
                ))
                .child(icon_button_tip(
                    "gear",
                    move || i18n::t(language.get().as_str(), "welcome.settingsEntry"),
                    ButtonSize::Small,
                    false,
                    move || i18n::t(language.get().as_str(), "welcome.settingsEntry"),
                    {
                        let settings = settings.clone();
                        move || settings.open_settings(Section::General)
                    },
                )),
        );
}

fn repo_row(
    language: Signal<SharedString>,
    path: String,
    branch: String,
    is_open: bool,
    selected: bool,
    remove_allowed: bool,
    session: SessionHandle,
    cmd: WelcomeCommands,
) -> impl IntoElement {
    let name = last_segment(&path);
    let subtitle = home_path(&path);
    let path_for_press = path.clone();
    let path_for_menu = path.clone();
    let language_for_menu = language;
    let notice = session.notice;
    let remove = cmd.clone();
    let open = cmd.clone();
    let leading = view()
        .w(px(27.0))
        .h(px(27.0))
        .flex_shrink_0()
        .items_center()
        .justify_center()
        .rounded(px(7.0))
        .border_1()
        .border_color(move || design::line())
        .bg(move || {
            if is_open {
                design::accent_soft()
            } else {
                design::panel()
            }
        })
        .child(ui::icon::icon_view(
            "folder",
            ui::icon::IconSize::Inline,
            move || {
                if is_open {
                    design::accent()
                } else {
                    design::text2()
                }
            },
        ))
        .into_element();
    // 名称右侧是当前分支的 tag。
    let mut aside: Vec<AnyElement> = Vec::new();
    if !branch.is_empty() {
        aside.push(ui::badge::branch_chip(move || branch.clone()).into_element());
    }
    // 扫描独占项可以显示/复制路径，但只从打开历史里移除记录。
    let mut trailing: Vec<AnyElement> = Vec::new();
    trailing.push(
        ui::menu::menu_icon_button(
            "more",
            move || i18n::t(language_for_menu.get().as_str(), "welcome.moreActions"),
            move || {
                let lang = language_for_menu.get_untracked();
                let reveal = path_for_menu.clone();
                let copy = path_for_menu.clone();
                let remove = remove.clone();
                let mut actions = vec![
                    ui::menu::action(
                        i18n::t(lang.as_str(), "files.revealInFinder"),
                        true,
                        move || {
                            crate::shared::os::reveal_path(
                                notice,
                                language_for_menu,
                                reveal.clone(),
                            )
                        },
                    ),
                    ui::menu::action(i18n::t(lang.as_str(), "files.copyPath"), true, move || {
                        let lang = language_for_menu.get_untracked();
                        crate::interactions::copy(
                            notice,
                            copy.clone(),
                            i18n::t(lang.as_str(), "toast.copied"),
                            i18n::t(lang.as_str(), "toast.copyFailed"),
                        )
                    }),
                ];
                if remove_allowed {
                    let forget_path = path_for_menu.clone();
                    actions.push(ui::menu::divider());
                    actions.push(ui::menu::action(
                        i18n::t(lang.as_str(), "welcome.removeFromList"),
                        true,
                        move || remove.forget_recent(forget_path.clone()),
                    ));
                }
                return actions;
            },
        )
        .into_element(),
    );
    // 行高 47：第一行名称 + 分支 tag + 更多；第二行路径。
    return ui::row::row_stacked(
        move || name.clone(),
        Some((Box::new(move || subtitle.clone()), true)),
        Some(leading),
        aside,
        trailing,
        selected,
        false,
        47.0,
        move || open.open_recent(path_for_press.clone()),
    );
}

fn hero(language: Signal<SharedString>) -> impl IntoElement {
    return view()
        .w_full()
        .flex_row()
        .items_center()
        .gap(px(ui::GAP_XL))
        .child(
            view()
                .w(px(APP_MARK))
                .h(px(APP_MARK))
                .flex_shrink_0()
                .items_center()
                .justify_center()
                .rounded(px(10.0))
                .bg(move || design::accent2())
                .child(ui::icon::brand_mark("branch", 20.0, || {
                    design::token("primary-foreground")
                })),
        )
        .child(
            view()
                .min_w_0()
                .flex_col()
                .child(
                    text(move || i18n::t(language.get().as_str(), "app.name"))
                        .text_size(px(ui::TITLE_LARGE))
                        .line_height(px(32.0))
                        .font_weight(FontWeight::BOLD)
                        .text_color(move || design::text()),
                )
                .child(
                    text(move || i18n::t(language.get().as_str(), "app.tagline"))
                        .mt(px(ui::GAP_XS))
                        .text_size(px(ui::BODY))
                        .line_height(px(ui::BODY_LINE))
                        .text_color(move || design::text2()),
                ),
        );
}

/// Open / Clone / Init 三分段与对应表单（合并设计板 03 的入口）。
fn entry_section(
    language: Signal<SharedString>,
    state: WelcomeState,
    cmd: WelcomeCommands,
) -> impl IntoElement {
    let form = state.form;
    let set_form = cmd.clone();
    return view()
        .w_full()
        .max_w(px(MAIN_MAX_WIDTH))
        .mt(px(24.0))
        .flex_col()
        .child(
            view()
                .w_full()
                .flex_row()
                .items_center()
                .gap(px(ui::GAP_LG))
                .child(dynamic(move || {
                    let selected = match form.get() {
                        super::state::RepoForm::Open => "open",
                        super::state::RepoForm::Clone => "clone",
                        super::state::RepoForm::Init => "init",
                    };
                    let set_form = set_form.clone();
                    return ui::segmented::segmented(
                        vec![
                            ui::segmented::Segment {
                                id: "open",
                                label: Box::new(move || {
                                    i18n::t(language.get().as_str(), "repoManager.tabOpen")
                                }),
                            },
                            ui::segmented::Segment {
                                id: "clone",
                                label: Box::new(move || {
                                    i18n::t(language.get().as_str(), "repoManager.tabClone")
                                }),
                            },
                            ui::segmented::Segment {
                                id: "init",
                                label: Box::new(move || {
                                    i18n::t(language.get().as_str(), "repoManager.tabInit")
                                }),
                            },
                        ],
                        selected,
                        move |id| {
                            set_form.set_repo_form(match id {
                                "clone" => super::state::RepoForm::Clone,
                                "init" => super::state::RepoForm::Init,
                                _ => super::state::RepoForm::Open,
                            })
                        },
                    )
                    .into_element();
                })),
        )
        .child(
            view()
                .w_full()
                .mt(px(14.0))
                .flex_col()
                .gap(px(ui::GAP_SM))
                .child(
                    view()
                        .w_full()
                        .flex_row()
                        .items_start()
                        .gap(px(ui::GAP))
                        .child(
                            view()
                                .flex_1()
                                .min_w_0()
                                .flex_col()
                                .child(
                                    text(move || {
                                        i18n::t(
                                            language.get().as_str(),
                                            match form.get() {
                                                super::state::RepoForm::Open => {
                                                    "repoManager.openTitle"
                                                }
                                                super::state::RepoForm::Clone => {
                                                    "welcome.cloneTitle"
                                                }
                                                super::state::RepoForm::Init => {
                                                    "repoManager.initTitle"
                                                }
                                            },
                                        )
                                    })
                                    .text_size(px(ui::BODY))
                                    .line_height(px(ui::BODY_LINE))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(move || design::text()),
                                )
                                .child(
                                    text(move || {
                                        i18n::t(
                                            language.get().as_str(),
                                            match form.get() {
                                                super::state::RepoForm::Open => {
                                                    "repoManager.openHint"
                                                }
                                                super::state::RepoForm::Clone => "welcome.cloneSub",
                                                super::state::RepoForm::Init => {
                                                    "repoManager.initHint"
                                                }
                                            },
                                        )
                                    })
                                    .text_size(px(ui::SECONDARY))
                                    .line_height(px(ui::SECONDARY_LINE))
                                    .text_color(move || design::text3()),
                                ),
                        )
                        .child(dynamic(move || -> AnyElement {
                            if form.get() != super::state::RepoForm::Clone {
                                return view().w(px(0.0)).into_element();
                            }
                            let options = state.clone_options;
                            let selected = match options.get().protocol {
                                CloneProtocol::Https => "https",
                                CloneProtocol::Ssh => "ssh",
                            };
                            return ui::segmented::segmented(
                                vec![
                                    ui::segmented::Segment {
                                        id: "https",
                                        label: Box::new(move || {
                                            i18n::t(
                                                language.get().as_str(),
                                                "welcome.protocolHttps",
                                            )
                                        }),
                                    },
                                    ui::segmented::Segment {
                                        id: "ssh",
                                        label: Box::new(move || {
                                            i18n::t(language.get().as_str(), "welcome.protocolSsh")
                                        }),
                                    },
                                ],
                                selected,
                                move |id| {
                                    let mut next = options.get_untracked();
                                    next.protocol = if id == "ssh" {
                                        CloneProtocol::Ssh
                                    } else {
                                        CloneProtocol::Https
                                    };
                                    options.set(next);
                                },
                            )
                            .into_element();
                        })),
                )
                .child(dynamic(move || -> AnyElement {
                    match form.get() {
                        super::state::RepoForm::Open => {
                            open_form(language, state.clone(), cmd.clone()).into_element()
                        }
                        super::state::RepoForm::Clone => {
                            clone_form(language, state.clone(), cmd.clone()).into_element()
                        }
                        super::state::RepoForm::Init => {
                            init_form(language, state.clone(), cmd.clone()).into_element()
                        }
                    }
                })),
        );
}

fn open_form(
    language: Signal<SharedString>,
    state: WelcomeState,
    cmd: WelcomeCommands,
) -> impl IntoElement {
    let path = state.open_path;
    let error = state.open_error;
    let open = cmd;
    let submit = open.clone();
    return view()
        .w_full()
        .pt(px(ui::GAP_SM))
        .flex_col()
        .gap(px(ui::GAP_LG))
        // 路径输入框占满整行；回车等同点 Open。主操作在下一行，不再带键帽提示。
        .child(ui::field::field(
            move || i18n::t(language.get().as_str(), "welcome.repositoryPath"),
            ui::text_input::path_input_submit(
                path,
                move || "~/Developer/gitui".to_string(),
                None,
                move |text| path.set(text.to_string()),
                move || submit.open_or_choose(),
            ),
            None,
            None,
        ))
        .child(view().w_full().flex_row().items_center().child(button(
            move || i18n::t(language.get().as_str(), "welcome.openAction"),
            ButtonVariant::Primary,
            ButtonSize::Regular,
            false,
            move || open.open_or_choose(),
        )))
        .child(form_error(error));
}

fn form_error(error: Signal<Option<String>>) -> impl IntoElement {
    return dynamic(move || -> AnyElement {
        match error.get() {
            Some(message) => {
                return view()
                    .w_full()
                    .child(
                        text(move || message.clone())
                            .text_size(px(ui::SECONDARY))
                            .line_height(px(ui::SECONDARY_LINE))
                            .text_color(move || design::danger()),
                    )
                    .into_element();
            }
            None => return view().w_full().h(px(0.0)).into_element(),
        }
    });
}

fn clone_form(
    language: Signal<SharedString>,
    state: WelcomeState,
    cmd: WelcomeCommands,
) -> impl IntoElement {
    let choose_destination = cmd.clone();
    let clone_repository = cmd.clone();
    let set_url = state.clone_url;
    let set_destination = state.clone_destination;
    let options = state.clone_options;
    let error = state.clone_error;
    let cloning = state.cloning;
    let url_for_hint = set_url;
    return view()
        .w_full()
        .pt(px(ui::GAP_SM))
        .flex_col()
        .gap(px(ui::GAP_LG))
        .child(ui::field::field(
            move || i18n::t(language.get().as_str(), "welcome.url"),
            ui::text_input::url_input(
                set_url,
                move || match options.get().protocol {
                    CloneProtocol::Https => "https://github.com/owner/repo.git".to_string(),
                    CloneProtocol::Ssh => "git@github.com:owner/repo.git".to_string(),
                },
                move |text| set_url.set(text.to_string()),
            ),
            None,
            None,
        ))
        .child(
            view()
                .w_full()
                .flex_row()
                .items_end()
                .gap(px(ui::GAP))
                .child(view().flex_1().min_w_0().child(ui::field::field(
                    move || i18n::t(language.get().as_str(), "welcome.destination"),
                    ui::text_input::path_input(
                        set_destination,
                        move || "~/Developer/repo".to_string(),
                        None,
                        move |text| set_destination.set(text.to_string()),
                    ),
                    None,
                    None,
                )))
                .child(button(
                    move || i18n::t(language.get().as_str(), "welcome.choose"),
                    ButtonVariant::Secondary,
                    ButtonSize::Regular,
                    false,
                    {
                        let choose_destination = choose_destination.clone();
                        move || choose_destination.choose_clone_destination()
                    },
                )),
        )
        .child(
            view()
                .w_full()
                .flex_row()
                .items_end()
                .gap(px(ui::GAP))
                .child(view().flex_1().min_w_0().child(ui::field::field(
                    move || i18n::t(language.get().as_str(), "welcome.branch"),
                    ui::text_input::text_input_bound(
                        {
                            let options = options;
                            move || options.get().branch
                        },
                        move || i18n::t(language.get().as_str(), "welcome.branchHint"),
                        false,
                        move |text| {
                            let mut next = options.get_untracked();
                            next.branch = text;
                            options.set(next);
                        },
                    ),
                    None,
                    None,
                )))
                .child(
                    view()
                        // 画板是 150。三个分段按内容取宽（约 210），写死宽度会把
                        // 最右侧的 Shallow 50 裁掉；branch 只占剩余宽度。
                        .flex_shrink_0()
                        .flex_col()
                        .gap(px(ui::GAP_XS))
                        .child(ui::field::label(move || {
                            i18n::t(language.get().as_str(), "welcome.depth")
                        }))
                        .child(dynamic(move || {
                            let selected = match options.get().depth {
                                1 => "one",
                                50 => "fifty",
                                _ => "full",
                            };
                            return ui::segmented::segmented(
                                vec![
                                    ui::segmented::Segment {
                                        id: "full",
                                        label: Box::new(move || {
                                            i18n::t(language.get().as_str(), "welcome.depthFull")
                                        }),
                                    },
                                    ui::segmented::Segment {
                                        id: "one",
                                        label: Box::new(move || {
                                            i18n::t(language.get().as_str(), "welcome.depthOne")
                                        }),
                                    },
                                    ui::segmented::Segment {
                                        id: "fifty",
                                        label: Box::new(move || {
                                            i18n::t(language.get().as_str(), "welcome.depthFifty")
                                        }),
                                    },
                                ],
                                selected,
                                move |id| {
                                    let mut next = options.get_untracked();
                                    next.depth = match id {
                                        "one" => 1,
                                        "fifty" => 50,
                                        _ => 0,
                                    };
                                    options.set(next);
                                },
                            )
                            .into_element();
                        })),
                ),
        )
        .child(dynamic(move || {
            let current = options.get();
            return view()
                .w_full()
                .flex_col()
                .gap(px(4.0))
                .child(ui::check::check_row_button(
                    move || i18n::t(language.get().as_str(), "welcome.recurse"),
                    current.recurse_submodules,
                    move |next| {
                        let mut options_next = options.get_untracked();
                        options_next.recurse_submodules = next;
                        options.set(options_next);
                    },
                ))
                .child(ui::check::check_row_button(
                    move || i18n::t(language.get().as_str(), "welcome.openAfterClone"),
                    current.open_after_clone,
                    move |next| {
                        let mut options_next = options.get_untracked();
                        options_next.open_after_clone = next;
                        options.set(options_next);
                    },
                ))
                .into_element();
        }))
        .child(
            view()
                .w_full()
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .child(dynamic(move || {
                    let busy = cloning.get();
                    let clone_repository = clone_repository.clone();
                    let label_key = if busy {
                        "welcome.cloneWorking"
                    } else {
                        "welcome.clone"
                    };
                    return button(
                        move || i18n::t(language.get().as_str(), label_key),
                        ButtonVariant::Primary,
                        ButtonSize::Regular,
                        busy,
                        move || clone_repository.clone_repository(),
                    )
                    .into_element();
                }))
                .child(ui::secondary(move || {
                    let language = language.get();
                    let hint = i18n::t(language.as_str(), "welcome.cloneHint");
                    if url_for_hint.get().trim_start().starts_with("http://") {
                        format!(
                            "{hint}  {}",
                            i18n::t(language.as_str(), "welcome.cloneHttpHint")
                        )
                    } else {
                        hint
                    }
                })),
        )
        .child(form_error(error));
}

fn init_form(
    language: Signal<SharedString>,
    state: WelcomeState,
    cmd: WelcomeCommands,
) -> impl IntoElement {
    let create = cmd.clone();
    let choose = cmd.clone();
    let path = state.init_path;
    let name = state.init_name;
    let branch = state.init_branch;
    let files = state.init_files;
    let error = state.init_error;
    return view()
        .w_full()
        .pt(px(ui::GAP_SM))
        .flex_col()
        .gap(px(ui::GAP_LG))
        .child(
            view()
                .w_full()
                .flex_row()
                .items_end()
                .gap(px(ui::GAP))
                .child(view().flex_1().min_w_0().child(ui::field::field(
                    move || i18n::t(language.get().as_str(), "repoManager.initPath"),
                    ui::text_input::path_input(
                        path,
                        move || "~/Developer/new-project".to_string(),
                        None,
                        move |text| path.set(text.to_string()),
                    ),
                    None,
                    None,
                )))
                .child(button(
                    move || i18n::t(language.get().as_str(), "welcome.choose"),
                    ButtonVariant::Secondary,
                    ButtonSize::Regular,
                    false,
                    {
                        let choose = choose.clone();
                        move || choose.choose_init_folder()
                    },
                )),
        )
        .child(
            view()
                .w_full()
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .child(view().flex_1().min_w_0().child(ui::field::field(
                    move || i18n::t(language.get().as_str(), "welcome.repoName"),
                    ui::text_input::text_input(
                        name,
                        move || "new-project".to_string(),
                        false,
                        move |text| name.set(text.to_string()),
                    ),
                    None,
                    None,
                )))
                .child(view().w(px(160.0)).child(ui::field::field(
                    move || i18n::t(language.get().as_str(), "welcome.initialBranch"),
                    ui::text_input::text_input(
                        branch,
                        move || "main".to_string(),
                        false,
                        move |text| branch.set(text.to_string()),
                    ),
                    None,
                    None,
                ))),
        )
        .child(dynamic(move || {
            let current = files.get();
            return view()
                .w_full()
                .flex_col()
                .gap(px(4.0))
                .child(ui::check::check_row_button(
                    move || i18n::t(language.get().as_str(), "welcome.readme"),
                    current.readme,
                    move |next| {
                        let mut updated = files.get_untracked();
                        updated.readme = next;
                        files.set(updated);
                    },
                ))
                .child(ui::check::check_row_button(
                    move || i18n::t(language.get().as_str(), "welcome.gitignore"),
                    current.gitignore,
                    move |next| {
                        let mut updated = files.get_untracked();
                        updated.gitignore = next;
                        files.set(updated);
                    },
                ))
                .child(ui::check::check_row_button(
                    move || i18n::t(language.get().as_str(), "welcome.license"),
                    current.license,
                    move |next| {
                        let mut updated = files.get_untracked();
                        updated.license = next;
                        files.set(updated);
                    },
                ))
                .into_element();
        }))
        .child(
            view()
                .w_full()
                .flex_row()
                .items_center()
                .gap(px(ui::GAP))
                .child(button(
                    move || i18n::t(language.get().as_str(), "repoManager.initAction"),
                    ButtonVariant::Primary,
                    ButtonSize::Regular,
                    false,
                    {
                        let create = create.clone();
                        move || create.init_repository()
                    },
                ))
                .child(ui::secondary(move || {
                    i18n::t(language.get().as_str(), "welcome.initHint")
                })),
        )
        .child(form_error(error));
}

/// 最近仓库在左栏的三种时间分组。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RecentBucket {
    Today,
    Week,
    Earlier,
}

/// 按 UTC 日切分，避免用 24 小时窗口把“昨天 23 点”算成今天。
fn bucket_of(opened_at: i64, now: i64) -> RecentBucket {
    let today = now.div_euclid(86_400);
    let opened = opened_at.div_euclid(86_400);
    return match (today - opened).max(0) {
        0 => RecentBucket::Today,
        days if days <= 7 => RecentBucket::Week,
        _ => RecentBucket::Earlier,
    };
}

/// 注册输入框聚焦期间的仓库导航快捷键；失焦时由调用方释放 owner。
fn register_repository_navigation(
    recent: Signal<Vec<RecentRepo>>,
    scanned: Signal<Vec<String>>,
    query: Signal<String>,
    now: Signal<i64>,
    selected: Signal<Option<usize>>,
    cmd: WelcomeCommands,
) -> Owner {
    let (owner, ()) = nsh_core::element::reactive::create_root(|| {
        let recent_down = recent;
        let scanned_down = scanned;
        let query_down = query;
        let now_down = now;
        let selected_down = selected;
        on_key_with(
            "down",
            KeyOptions {
                when: nsh_core::keymap::When::Always,
                repeat: true,
                ..Default::default()
            },
            move |_| {
                move_repository_selection(
                    recent_down,
                    scanned_down,
                    query_down,
                    now_down,
                    selected_down,
                    true,
                );
            },
        );

        let recent_up = recent;
        let scanned_up = scanned;
        let query_up = query;
        let now_up = now;
        let selected_up = selected;
        on_key_with(
            "up",
            KeyOptions {
                when: nsh_core::keymap::When::Always,
                repeat: true,
                ..Default::default()
            },
            move |_| {
                move_repository_selection(
                    recent_up,
                    scanned_up,
                    query_up,
                    now_up,
                    selected_up,
                    false,
                );
            },
        );

        let selected_enter = selected;
        let cmd_enter = cmd;
        on_key_with(
            "enter",
            KeyOptions {
                when: nsh_core::keymap::When::Always,
                repeat: false,
                ..Default::default()
            },
            move |_| {
                let paths = repository_navigation_paths(recent, scanned, query, now);
                if let Some(path) = selected_enter
                    .get_untracked()
                    .and_then(|index| paths.get(index.min(paths.len().saturating_sub(1))))
                {
                    cmd_enter.open_recent(path.clone());
                }
            },
        );
    });
    owner
}

fn move_repository_selection(
    recent: Signal<Vec<RecentRepo>>,
    scanned: Signal<Vec<String>>,
    query: Signal<String>,
    now: Signal<i64>,
    selected: Signal<Option<usize>>,
    down: bool,
) {
    let paths = repository_navigation_paths(recent, scanned, query, now);
    if paths.is_empty() {
        return;
    }
    let current = selected.get_untracked().unwrap_or(0).min(paths.len() - 1);
    let next = if down {
        (current + 1).min(paths.len() - 1)
    } else {
        current.saturating_sub(1)
    };
    selected.set(Some(next));
}

fn repository_navigation_paths(
    recent: Signal<Vec<RecentRepo>>,
    scanned: Signal<Vec<String>>,
    query: Signal<String>,
    now: Signal<i64>,
) -> Vec<String> {
    let (visible, visible_scanned) = matching_repositories(
        &recent.get_untracked(),
        &scanned.get_untracked(),
        &query.get_untracked(),
    );
    ordered_repo_paths(&visible, &visible_scanned, now.get_untracked())
}

/// 保持列表显示、键盘上下键和回车激活使用同一组匹配结果。
fn matching_repositories(
    recent: &[RecentRepo],
    scanned: &[String],
    query: &str,
) -> (Vec<RecentRepo>, Vec<String>) {
    let visible: Vec<RecentRepo> = recent
        .iter()
        .filter(|repo| matches_query(&repo.path, query))
        .cloned()
        .collect();
    let mut seen: HashSet<PathBuf> = visible
        .iter()
        .map(|repo| repository_identity(&repo.path))
        .collect();
    let visible_scanned: Vec<String> = if query.trim().is_empty() {
        Vec::new()
    } else {
        scanned
            .iter()
            .filter(|path| matches_query(path, query))
            .filter(|path| seen.insert(repository_identity(path)))
            .cloned()
            .collect()
    };
    return (visible, visible_scanned);
}

/// 仓库行按分组顺序排列；扫描结果总在最近记录之后。
fn ordered_repo_paths(recent: &[RecentRepo], scanned: &[String], now: i64) -> Vec<String> {
    let mut paths = Vec::with_capacity(recent.len() + scanned.len());
    for bucket in [
        RecentBucket::Today,
        RecentBucket::Week,
        RecentBucket::Earlier,
    ] {
        paths.extend(
            recent
                .iter()
                .filter(|repo| bucket_of(repo.opened_at, now) == bucket)
                .map(|repo| repo.path.clone()),
        );
    }
    paths.extend(scanned.iter().cloned());
    return paths;
}

fn matches_query(path: &str, query: &str) -> bool {
    if query.trim().is_empty() {
        return true;
    }
    return path.to_lowercase().contains(&query.to_lowercase());
}

fn repository_identity(path: &str) -> PathBuf {
    let path = PathBuf::from(path);
    return path.canonicalize().unwrap_or(path);
}

fn last_segment(path: &str) -> String {
    return path
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or(path)
        .to_string();
}

/// 设计稿把完整路径显示为 `~/Developer/gitui`。
fn home_path(path: &str) -> String {
    if let Some(home) = std::env::var_os("HOME") {
        let home = home.to_string_lossy().to_string();
        if let Some(rest) = path.strip_prefix(home.as_str()) {
            return format!("~{}", rest);
        }
    }
    return path.to_string();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[component]
    fn WelcomeDismissalFixture() -> impl IntoElement {
        let open = signal(true);
        let open_tab_count = signal(0_usize);
        view()
            .w_full()
            .h_full()
            .child(view().w_full().h_full().child(button(
                || "Workspace".to_string(),
                ButtonVariant::Secondary,
                ButtonSize::Regular,
                false,
                || {},
            )))
            .child(ui::dialog::modal_with_dismissal(
                move || open.get(),
                || "Welcome".to_string(),
                200,
                move || {
                    ui::dialog::modality(view().child(text("Welcome content")).child(button(
                        || "Open repository".to_string(),
                        ButtonVariant::Secondary,
                        ButtonSize::Regular,
                        false,
                        move || open_tab_count.set(1),
                    )))
                    .into_element()
                },
                move || welcome_can_dismiss(open_tab_count.get()),
                move || welcome_can_dismiss(open_tab_count.get_untracked()),
                move || {
                    if welcome_can_dismiss(open_tab_count.get_untracked()) {
                        open.set(false);
                    }
                },
            ))
    }

    #[test]
    fn welcome_dismissal_requires_an_open_repository() {
        let mut app = nsh_testing::Headless::start(nsh_engine::EngineConfig::new(
            nsh_core::element::Root::of::<WelcomeDismissalFixture>(),
        ))
        .unwrap();
        let close_on_escape_values = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let observed = close_on_escape_values.clone();
        app.observe(move |_, batch| {
            for item in &batch.items {
                if let nsh_core::MountItem::ModalConfig { config, .. } = item {
                    observed.lock().unwrap().push(config.close_on_escape);
                }
            }
        });
        app.first_render().unwrap();
        app.wait_for("text:Welcome content").unwrap();
        assert_eq!(
            close_on_escape_values.lock().unwrap().last(),
            Some(&false),
            "empty session must disable the platform Escape close"
        );
        app.press_key("escape").unwrap();
        app.press("Workspace").unwrap();
        assert!(app.shows("Welcome content"));
        app.press("Open repository").unwrap();
        app.press_key("escape").unwrap();
        assert!(!app.shows("Welcome content"));
    }

    #[test]
    fn buckets_use_calendar_days() {
        let now = 10 * 86_400 + 3_600;
        assert_eq!(bucket_of(now, now), RecentBucket::Today);
        assert_eq!(bucket_of(now - 86_400, now), RecentBucket::Week);
        assert_eq!(bucket_of(now - 7 * 86_400, now), RecentBucket::Week);
        assert_eq!(bucket_of(now - 8 * 86_400, now), RecentBucket::Earlier);
    }

    #[test]
    fn query_matches_path_without_case() {
        assert!(matches_query("/Users/Mia/Repo", "mia"));
        assert!(matches_query("/Users/Mia/Repo", ""));
        assert!(!matches_query("/Users/Mia/Repo", "git"));
    }
}
