//! diff 视图与它的显示开关：共享工具栏与 NSH DiffView 正文。
//!
//! 正文自 P2 起交给 `ui::diff_surface`（包装 `nsh_base::DiffView`），等宽 12 / 行高
//! 18、行号与正负行配色都由它负责。本文件只剩工具栏与开关。
//!
//! 补丁在 `git` 边界就解析成 `domain::diff::Patch`，这里只负责展示与开关。
//! 选项与开关动作放在 `shared`：History、Changes、Stash、Blame 和 Reflog 共用同一份显示偏好。

use crate::design::{self, metrics};
use crate::features::SessionHandle;
use crate::i18n;
use domain::diff::Patch;
use nsh_base::DiffHunk;
use nsh_core::prelude::*;

/// diff 的显示开关：布局、上下文折叠/展开、换行与空白处理。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct DiffOptions {
    /// 仅显示变更片段；关闭时显示完整文件。
    pub fold: bool,
    /// 长行换行而不是横向截断。
    pub wrap: bool,
    /// 把行尾空格与制表符显示成可见符号。
    pub whitespace: bool,
}

/// diff 的显示状态：并排/合并、上下文、换行与空白选项。
#[derive(Clone, Copy)]
pub(crate) struct DiffState {
    /// 并排（split）还是合并（unified）视图。
    pub(crate) split: Signal<bool>,
    pub(crate) options: Signal<DiffOptions>,
    /// 让 Git 忽略空格与制表符差异；单独持有以免其它显示开关触发 Git 查询。
    pub(crate) ignore_whitespace: Signal<bool>,
}

/// diff 的用例：切换视图与显示开关、文件树的两项开关。
#[derive(Clone)]
pub(crate) struct DiffCommands {
    pub(crate) state: DiffState,
    /// DiffView 与文件树显示偏好写进本地设置。
    pub(crate) settings: Signal<store::Settings>,
    pub(crate) store_dir: std::path::PathBuf,
    /// 剪贴板提示等会话级状态。
    pub(crate) session: SessionHandle,
}

impl DiffCommands {
    /// 切换并排/合并视图（原 `set_diff_split`）。
    pub(crate) fn set_diff_split(&self, split: bool) {
        if self.state.split.get_untracked() == split {
            return;
        }
        self.state.split.set(split);
        self.persist_display_preferences();
    }

    /// 切换 diff 显示开关（`fold` / `wrap` / `whitespace`，原 `toggle_diff_option`）。
    pub(crate) fn toggle_diff_option(&self, which: &'static str) {
        let mut next = self.state.options.get_untracked();
        match which {
            "fold" => next.fold = !next.fold,
            "wrap" => next.wrap = !next.wrap,
            "whitespace" => next.whitespace = !next.whitespace,
            "ignore_whitespace" => {
                self.state
                    .ignore_whitespace
                    .set(!self.state.ignore_whitespace.get_untracked());
                self.persist_display_preferences();
                return;
            }
            _ => return,
        }
        self.state.options.set(next);
        self.persist_display_preferences();
    }

    fn persist_display_preferences(&self) {
        let mut next = self.settings.get_untracked();
        let options = self.state.options.get_untracked();
        next.diff_split = self.state.split.get_untracked();
        next.diff_fold = options.fold;
        next.diff_wrap = options.wrap;
        next.diff_whitespace = options.whitespace;
        next.diff_ignore_whitespace = self.state.ignore_whitespace.get_untracked();
        self.settings.set(next.clone());
        store::save_settings(&self.store_dir, &next);
    }

    /// 设置文件树的整体开关（原 `set_file_tree`）。
    pub(crate) fn set_file_tree(&self, enabled: bool) {
        let mut next = self.settings.get_untracked();
        next.file_tree = enabled;
        self.settings.set(next.clone());
        store::save_settings(&self.store_dir, &next);
    }

    /// 设置文件树的两项开关（原 `set_tree_flag`）。
    pub(crate) fn set_tree_flag(&self, which: &'static str, value: bool) {
        let mut next = self.settings.get_untracked();
        match which {
            "merge_empty_dirs" => next.merge_empty_dirs = value,
            "compact_single_child" => next.compact_single_child = value,
            _ => return,
        }
        self.settings.set(next.clone());
        store::save_settings(&self.store_dir, &next);
    }
}

pub(crate) fn launch_external_diff(
    notice: Signal<Option<String>>,
    language: Signal<SharedString>,
    run: impl FnOnce() -> Result<(), String> + Send + 'static,
) {
    let (sender, receiver) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = sender.send(run());
    });
    spawn(async move {
        loop {
            match receiver.try_recv() {
                Ok(Ok(())) => break,
                Ok(Err(error)) => {
                    let label = i18n::t(language.get_untracked().as_str(), "diff.externalFailed");
                    crate::interactions::notify(notice, format!("{label}: {error}"));
                    break;
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => {
                    timer(std::time::Duration::from_millis(50)).await
                }
                Err(std::sync::mpsc::TryRecvError::Disconnected) => break,
            }
        }
    });
}

#[derive(Clone)]
pub(crate) struct FileNavigation {
    pub(crate) current: usize,
    pub(crate) total: usize,
    pub(crate) previous: std::sync::Arc<dyn Fn()>,
    pub(crate) next: std::sync::Arc<dyn Fn()>,
}

pub(crate) fn diff_title_bar(
    language: Signal<SharedString>,
    back_key: &'static str,
    back: std::sync::Arc<dyn Fn()>,
    title: String,
    file_name: Option<String>,
    file_navigation: Option<FileNavigation>,
    external_diff: Option<std::sync::Arc<dyn Fn()>>,
) -> AnyElement {
    let title_bar = view()
        .w_full()
        .h(px(metrics::DIFF_RETURN_H))
        .flex_row()
        .items_center()
        .gap(px(8.0))
        .px(px(11.0))
        .border_b_1()
        .border_color(move || design::line())
        .bg(move || design::panel())
        .child(crate::ui::button::button_icon(
            move || i18n::t(language.get().as_str(), back_key),
            "chev-left",
            crate::ui::button::ButtonVariant::Secondary,
            crate::ui::button::ButtonSize::Small,
            false,
            move || back(),
        ))
        .child(
            text(title)
                .flex_1()
                .min_w_0()
                .flex_shrink(1.0)
                .number_of_lines(1)
                .text_size(px(crate::ui::SECONDARY))
                .text_color(move || design::text3())
                .text_overflow(nsh_core::EllipsizeMode::Tail),
        );
    let title_bar = if let Some(file_name) = file_name {
        title_bar.child(
            text(file_name)
                .max_w(px(320.0))
                .min_w_0()
                .flex_shrink(1.0)
                .number_of_lines(1)
                .text_size(px(crate::ui::CODE))
                .text_color(move || design::text())
                .text_overflow(nsh_core::EllipsizeMode::Head),
        )
    } else {
        title_bar
    };
    let title_bar = if let Some(navigation) = file_navigation {
        let current = navigation.current + 1;
        let previous = navigation.previous;
        let next = navigation.next;
        title_bar
            .child(crate::ui::button::icon_button_tip(
                "chev-left",
                {
                    let language = language;
                    move || i18n::t(language.get().as_str(), "diff.previousFile")
                },
                crate::ui::button::ButtonSize::Small,
                navigation.current == 0,
                {
                    let language = language;
                    move || i18n::t(language.get().as_str(), "diff.previousFile")
                },
                move || previous(),
            ))
            .child(crate::ui::button::icon_button_tip(
                "chev-right",
                {
                    let language = language;
                    move || i18n::t(language.get().as_str(), "diff.nextFile")
                },
                crate::ui::button::ButtonSize::Small,
                navigation.current + 1 >= navigation.total,
                {
                    let language = language;
                    move || i18n::t(language.get().as_str(), "diff.nextFile")
                },
                move || next(),
            ))
            .child(
                text(format!("{current}/{}", navigation.total))
                    .text_size(px(crate::ui::SECONDARY))
                    .text_color(move || design::text3()),
            )
    } else {
        title_bar
    };
    return title_bar
        .child(external_diff.map(|open| {
            crate::ui::button::button(
                move || i18n::t(language.get().as_str(), "diff.openExternal"),
                crate::ui::button::ButtonVariant::Secondary,
                crate::ui::button::ButtonSize::Small,
                false,
                move || open(),
            )
        }))
        .into_element();
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn diff(
    state: &DiffState,
    cmd: &DiffCommands,
    language: Signal<SharedString>,
    patch: Patch,
    raw_patch: Patch,
    empty_feedback: Option<&'static str>,
    return_title: String,
    return_to_history: std::sync::Arc<dyn Fn()>,
    open_blame: Option<std::sync::Arc<dyn Fn()>>,
    file_name: Option<String>,
    file_navigation: Option<FileNavigation>,
    external_diff: Option<std::sync::Arc<dyn Fn()>>,
) -> impl IntoElement {
    let title_bar = diff_title_bar(
        language,
        "history.backToList",
        return_to_history,
        return_title,
        file_name,
        file_navigation,
        external_diff,
    );

    return view()
        .w_full()
        .flex_1()
        .min_h_0()
        .flex_col()
        .bg(move || design::content())
        .child(title_bar)
        .child(diff_panel(
            state,
            cmd,
            language,
            &patch,
            &raw_patch,
            empty_feedback,
            open_blame,
            None,
            None,
        ));
}

pub(crate) fn diff_panel(
    state: &DiffState,
    cmd: &DiffCommands,
    language: Signal<SharedString>,
    patch: &Patch,
    raw_patch: &Patch,
    empty_feedback: Option<&'static str>,
    open_blame: Option<std::sync::Arc<dyn Fn()>>,
    on_ignore_whitespace: Option<std::sync::Arc<dyn Fn(bool)>>,
    staging: Option<crate::ui::diff_surface::StagingActions>,
) -> AnyElement {
    let options = state.options.get();
    let ignore_whitespace = state.ignore_whitespace.get();
    let original = staging.as_ref().map_or_else(
        || SharedString::from(std::sync::Arc::<str>::from(raw_patch.raw.as_str())),
        |staging| staging.location_patch.clone(),
    );
    let additions: u32 = raw_patch.files.iter().map(|file| file.additions).sum();
    let deletions: u32 = raw_patch.files.iter().map(|file| file.deletions).sum();
    let inline = staging
        .as_ref()
        .and_then(|actions| actions.on_navigate.clone());
    let inline_locked =
        inline.is_some() && staging.as_ref().is_some_and(|actions| actions.disabled);
    let change_count = inline
        .as_ref()
        .map_or_else(|| change_group_count(patch), |nav| nav.count);
    let hunk_position = inline.as_ref().map_or_else(
        || signal((change_count > 0).then_some(1)),
        |nav| nav.position,
    );
    let handle = crate::ui::diff_surface::DiffHandle::new();
    let split = state.split.get();
    let toggle: std::sync::Arc<dyn Fn(&'static str)> = {
        let cmd = cmd.clone();
        let ignore_whitespace = state.ignore_whitespace;
        std::sync::Arc::new(move |which| {
            cmd.toggle_diff_option(which);
            if which == "ignore_whitespace"
                && let Some(refresh) = on_ignore_whitespace.as_ref()
            {
                refresh(ignore_whitespace.get_untracked());
            }
        })
    };
    let set_split: std::sync::Arc<dyn Fn(bool)> = {
        let cmd = cmd.clone();
        std::sync::Arc::new(move |value| cmd.set_diff_split(value))
    };
    let hidden_whitespace = inline.as_ref().is_some_and(|nav| nav.hidden_whitespace);
    let inline_enabled = inline.is_some();
    let inline_navigation = inline;
    let nav_handle = handle.clone();
    let step = move |forward| {
        if inline_locked {
            return;
        }
        if let Some(nav) = &inline_navigation {
            let current = hunk_position.get_untracked().unwrap_or(0).min(change_count);
            let destination = if forward {
                current.saturating_add(1)
            } else {
                current.saturating_sub(1)
            };
            if (1..=change_count).contains(&destination) {
                hunk_position.set(Some(destination));
                (nav.reveal)(destination as usize - 1);
            }
        } else if let Some(index) = if forward {
            nav_handle.next_hunk()
        } else {
            nav_handle.previous_hunk()
        } {
            hunk_position.set(Some(index + 1));
        }
    };
    let previous = {
        let step = step.clone();
        move || step(false)
    };
    let next = move || step(true);
    if inline_enabled {
        let previous = previous.clone();
        let next = next.clone();
        on_key("shift+f7", move |_| previous());
        on_key("f7", move |_| next());
    }
    let copy_patch_disabled = original.trim().is_empty()
        || staging
            .as_ref()
            .is_some_and(|actions| actions.copy_disabled);
    let copy_patch = {
        let notice = cmd.session.notice;
        let original = original.clone();
        move || crate::shared::os::copy_text(notice, language, original.to_string())
    };
    let compact = signal(false);
    let display_actions = toggle.clone();
    let mut toolbar = view()
        .w_full()
        .h(px(metrics::DIFFBAR_H))
        .flex_shrink_0()
        .flex_row()
        .items_center()
        .gap(px(8.0))
        .px(px(11.0))
        .border_b_1()
        .border_color(move || design::line())
        .on_layout(move |bounds: &Bounds<Points>| {
            let next = inline_enabled && bounds.size.width < px(560.0);
            if next != compact.get_untracked() {
                compact.set(next);
            }
        })
        .child(crate::ui::icon::icon_view(
            "diff",
            crate::ui::icon::IconSize::Button,
            design::text3,
        ))
        .child(
            text(format!("+{additions}"))
                .font_family(crate::ui::MONO)
                .text_size(px(crate::ui::CODE))
                .text_color(move || design::add_fg()),
        )
        .child(
            text(format!("−{deletions}"))
                .font_family(crate::ui::MONO)
                .text_size(px(crate::ui::CODE))
                .text_color(move || design::del_fg()),
        )
        .child(view().flex_1().min_w_0())
        .child(mode_toggle(language, split, set_split))
        .child(toolbar_separator())
        .child(when(
            move || !compact.get(),
            move || {
                view()
                    .flex_row()
                    .flex_shrink_0()
                    .items_center()
                    .gap(px(crate::ui::GAP_XS))
                    .child(fold_toggle(language, options, toggle.clone()))
                    .child(wrap_toggle(language, options, toggle.clone()))
                    .child(space_toggle(language, options, toggle.clone()))
                    .child(ignore_whitespace_toggle(
                        language,
                        ignore_whitespace,
                        toggle.clone(),
                    ))
            },
        ))
        .child(toolbar_separator())
        .child(
            text(move || {
                if inline_enabled && change_count == 0 {
                    return i18n::t(
                        language.get().as_str(),
                        if hidden_whitespace {
                            "diff.hiddenWhitespace"
                        } else {
                            "diff.noTextChanges"
                        },
                    );
                }
                i18n::with_arguments(
                    language.get().as_str(),
                    "diff.changePosition",
                    &[
                        (
                            "current",
                            hunk_position
                                .get()
                                .unwrap_or(0)
                                .min(change_count)
                                .to_string(),
                        ),
                        ("total", change_count.to_string()),
                    ],
                )
            })
            .min_w_0()
            .truncate()
            .text_size(px(crate::ui::CODE))
            .text_color(move || design::text3()),
        )
        .child(dynamic(move || {
            let disabled = change_count == 0
                || inline_locked
                || (inline_enabled && hunk_position.get().unwrap_or(0) <= 1);
            let previous = previous.clone();
            crate::ui::button::icon_button_tip(
                "chev-left",
                move || i18n::t(language.get().as_str(), "diff.previousChange"),
                crate::ui::button::ButtonSize::Small,
                disabled,
                move || i18n::t(language.get().as_str(), "diff.previousChange"),
                move || previous(),
            )
        }))
        .child(dynamic(move || {
            let disabled = change_count == 0
                || inline_locked
                || (inline_enabled && hunk_position.get().unwrap_or(0) >= change_count);
            let next = next.clone();
            crate::ui::button::icon_button_tip(
                "chev-right",
                move || i18n::t(language.get().as_str(), "diff.nextChange"),
                crate::ui::button::ButtonSize::Small,
                disabled,
                move || i18n::t(language.get().as_str(), "diff.nextChange"),
                move || next(),
            )
        }));
    if let Some(open_blame) = open_blame.clone() {
        toolbar = toolbar.child(when(
            move || !compact.get(),
            move || {
                let open_blame = open_blame.clone();
                crate::ui::button::button(
                    move || i18n::t(language.get().as_str(), "files.blame"),
                    crate::ui::button::ButtonVariant::Ghost,
                    crate::ui::button::ButtonSize::Small,
                    false,
                    move || open_blame(),
                )
            },
        ));
    }
    {
        let copy_patch = copy_patch.clone();
        toolbar = toolbar.child(when(
            move || !compact.get(),
            move || {
                let copy_patch = copy_patch.clone();
                crate::ui::button::icon_button_tip(
                    "copy",
                    move || i18n::t(language.get().as_str(), "diff.copy"),
                    crate::ui::button::ButtonSize::Small,
                    copy_patch_disabled,
                    move || i18n::t(language.get().as_str(), "diff.copy"),
                    copy_patch,
                )
            },
        ));
    }
    if inline_enabled {
        toolbar = toolbar.child(when(
            move || compact.get(),
            move || {
                let toggle = display_actions.clone();
                let open_blame = open_blame.clone();
                let copy_patch = copy_patch.clone();
                crate::ui::menu::menu_icon_button(
                    "more",
                    move || i18n::t(&language.get(), "diff.moreActions"),
                    move || {
                        use crate::ui::menu::{action, checkable, divider};
                        let lang = language.get_untracked();
                        let mut items = [
                            ("diff.fold", "fold", options.fold),
                            ("diff.wrap", "wrap", options.wrap),
                            ("diff.showWhitespace", "whitespace", options.whitespace),
                            (
                                "diff.ignoreWhitespace",
                                "ignore_whitespace",
                                ignore_whitespace,
                            ),
                        ]
                        .into_iter()
                        .map(|(label, key, checked)| {
                            let toggle = toggle.clone();
                            checkable(i18n::t(&lang, label), checked, true, move || toggle(key))
                        })
                        .collect::<Vec<_>>();
                        items.push(divider());
                        if let Some(open_blame) = open_blame.clone() {
                            items.push(action(i18n::t(&lang, "files.blame"), true, move || {
                                open_blame()
                            }));
                        }
                        items.push(action(
                            i18n::t(&lang, "diff.copy"),
                            !copy_patch_disabled,
                            copy_patch.clone(),
                        ));
                        items
                    },
                )
            },
        ));
    }
    if inline_enabled {
        return toolbar.into_element();
    }
    let patch_for_view = (!options.fold)
        .then_some(patch.full_context.as_deref())
        .flatten()
        .filter(|text| !text.trim().is_empty())
        .unwrap_or(patch.raw.as_str());
    let patch_text = if patch_for_view == original.as_str() {
        original
    } else {
        SharedString::from(std::sync::Arc::<str>::from(patch_for_view))
    };
    let copy_hunk = copy_hunk_handler(patch_text.clone(), cmd.session.notice, language);
    let display_patch = if options.whitespace {
        SharedString::from(show_whitespace(patch_text.as_str()))
    } else {
        patch_text
    };
    let repository = cmd.session.tabs.with_untracked(|tabs| {
        tabs.get(cmd.session.active.get_untracked())
            .map(|tab| (tab.path.clone(), tab.git_executable.clone()))
    });
    let previews = std::sync::Arc::new(raw_patch.preview_files.clone());
    let preview_mode = signal(raw_patch.files.len() == 1 && !previews.is_empty());
    if repository.is_some() && !previews.is_empty() {
        toolbar = toolbar.child(crate::ui::button::button(
            move || {
                i18n::t(
                    language.get().as_str(),
                    if preview_mode.get() {
                        "diff.showPatch"
                    } else {
                        "diff.showPreview"
                    },
                )
            },
            crate::ui::button::ButtonVariant::Ghost,
            crate::ui::button::ButtonSize::Small,
            false,
            move || preview_mode.update(|show| *show = !*show),
        ));
    }
    let raw_empty = raw_patch.raw.trim().is_empty();
    let view_empty = patch.raw.trim().is_empty();
    return view()
        .w_full()
        .flex_1()
        .min_h_0()
        .flex_col()
        .child(toolbar)
        .child(
            view()
                .w_full()
                .flex_1()
                .min_h_0()
                .child(dynamic(move || -> AnyElement {
                    if preview_mode.get()
                        && let Some(repository) = repository.clone()
                    {
                        return super::file_preview::diff_view(
                            previews.clone(),
                            repository,
                            language,
                        );
                    }
                    if raw_empty {
                        if let Some(key) = empty_feedback {
                            return feedback_state(language, key).into_element();
                        }
                        return empty_state(language).into_element();
                    }
                    if view_empty || change_count == 0 {
                        return no_text_changes(language).into_element();
                    }
                    let layout = if split {
                        crate::ui::diff_surface::Layout::Split
                    } else {
                        crate::ui::diff_surface::Layout::Unified
                    };
                    crate::ui::diff_surface::configured_surface(
                        display_patch.clone(),
                        layout,
                        options.wrap,
                        !options.fold,
                        &handle,
                        language,
                        copy_hunk.clone(),
                        staging.clone(),
                    )
                    .into_element()
                })),
        )
        .into_element();
}

/// 与 DiffView 的变更导航一致，统计连续的新增／删除行段。
///
/// 全文 patch 只有一个 Git hunk，但可能包含多处被上下文行隔开的实际改动；
/// `\ No newline at end of file` 属于当前改动段，不能把它拆成两个位置。
fn change_group_count(patch: &Patch) -> u32 {
    let mut count = 0_u32;
    let mut in_change = false;
    for line in &patch.lines {
        match line.kind {
            domain::diff::DiffLineKind::Add | domain::diff::DiffLineKind::Remove => {
                if !in_change {
                    count += 1;
                    in_change = true;
                }
            }
            domain::diff::DiffLineKind::Meta if line.text == "\\ No newline at end of file" => {}
            domain::diff::DiffLineKind::Context
            | domain::diff::DiffLineKind::Hunk
            | domain::diff::DiffLineKind::Meta => in_change = false,
        }
    }
    count
}

fn toolbar_separator() -> impl IntoElement {
    return view()
        .w(px(1.0))
        .h(px(18.0))
        .bg(move || design::line_soft());
}

/// 一个图标开关（fold / wrap / whitespace），开启时用强调色。
fn diff_toggle(
    language: Signal<SharedString>,
    name: &'static str,
    hint_key: &'static str,
    active: bool,
    toggle: std::sync::Arc<dyn Fn(&'static str)>,
) -> impl IntoElement {
    let label_key = match hint_key {
        "fold" if active => "diff.unfold",
        "fold" => "diff.fold",
        "wrap" => "diff.wrap",
        "whitespace" => "diff.showWhitespace",
        _ => "diff.ignoreWhitespace",
    };
    let foreground = std::rc::Rc::new(move || {
        if active {
            design::accent()
        } else {
            design::text3()
        }
    });
    let background = std::rc::Rc::new(move || {
        if active {
            design::accent_soft()
        } else {
            AdaptiveColor::TRANSPARENT
        }
    });
    let icon = if hint_key == "fold" {
        if active { "expand-all" } else { "collapse-all" }
    } else {
        name
    };
    let label = move || i18n::t(language.get().as_str(), label_key);
    return crate::ui::button::icon_button_tuned_tip(
        icon,
        label,
        crate::ui::button::ButtonSize::Small,
        Some(crate::ui::icon::IconSize::Compact),
        Some(foreground),
        Some(background),
        false,
        move || i18n::t(language.get().as_str(), label_key),
        move || toggle(hint_key),
    );
}

fn fold_toggle(
    language: Signal<SharedString>,
    options: DiffOptions,
    toggle: std::sync::Arc<dyn Fn(&'static str)>,
) -> impl IntoElement {
    return diff_toggle(language, "fold", "fold", options.fold, toggle);
}

fn wrap_toggle(
    language: Signal<SharedString>,
    options: DiffOptions,
    toggle: std::sync::Arc<dyn Fn(&'static str)>,
) -> impl IntoElement {
    return diff_toggle(language, "wrap", "wrap", options.wrap, toggle);
}

fn space_toggle(
    language: Signal<SharedString>,
    options: DiffOptions,
    toggle: std::sync::Arc<dyn Fn(&'static str)>,
) -> impl IntoElement {
    return diff_toggle(language, "space", "whitespace", options.whitespace, toggle);
}

fn ignore_whitespace_toggle(
    language: Signal<SharedString>,
    active: bool,
    toggle: std::sync::Arc<dyn Fn(&'static str)>,
) -> impl IntoElement {
    return diff_toggle(language, "filter", "ignore_whitespace", active, toggle);
}

/// 在 diff 的展示副本中标记空格和 tab，不修改 `Patch::raw`。
pub(crate) fn show_whitespace(patch: &str) -> String {
    let mut shown = String::with_capacity(patch.len());
    for line in patch.split_inclusive('\n') {
        let content = line.strip_suffix('\n').unwrap_or(line);
        let code_line = (content.starts_with('+') && !content.starts_with("+++"))
            || (content.starts_with('-') && !content.starts_with("---"))
            || content.starts_with(' ');
        if code_line {
            let (prefix, body) = content.split_at(1);
            shown.push_str(prefix);
            for character in body.chars() {
                match character {
                    ' ' => shown.push('·'),
                    '\t' => shown.push('⇥'),
                    _ => shown.push(character),
                }
            }
        } else {
            shown.push_str(content);
        }
        if line.ends_with('\n') {
            shown.push('\n');
        }
    }
    return shown;
}

/// 按原始 patch 的顺序提取 hunk 文本，供 DiffView 的复制动作使用。
fn raw_hunks(patch: &str) -> Vec<std::ops::Range<usize>> {
    let mut hunks = Vec::new();
    let mut current = None;
    let mut offset = 0;
    for line in patch.split_inclusive('\n') {
        if line.starts_with("diff --git ") || line.starts_with("@@ ") {
            if let Some(start) = current.take() {
                hunks.push(start..offset);
            }
            if line.starts_with("@@ ") {
                current = Some(offset);
            }
        }
        offset += line.len();
    }
    if let Some(start) = current {
        hunks.push(start..offset);
    }
    hunks
}

/// Keep shared text and byte ranges, and allocate the clipboard copy only on demand.
fn copy_hunk_handler(
    patch: SharedString,
    notice: Signal<Option<String>>,
    language: Signal<SharedString>,
) -> std::sync::Arc<dyn Fn(&DiffHunk)> {
    let ranges = raw_hunks(patch.as_str());
    std::sync::Arc::new(move |hunk: &DiffHunk| {
        if let Some(range) = ranges.get(hunk.index as usize) {
            crate::shared::os::copy_text(notice, language, patch[range.clone()].to_string());
        }
    })
}

#[cfg(test)]
mod tests {
    use super::{raw_hunks, show_whitespace};

    #[test]
    fn whitespace_display_keeps_patch_headers_and_marks_code_lines() {
        let patch = "diff --git a/src.rs b/src.rs\n@@ -1 +1 @@ fn main()\n-    let old = \"a b\";\n+    let new = \"a\tb\";\n";

        assert_eq!(
            show_whitespace(patch),
            "diff --git a/src.rs b/src.rs\n@@ -1 +1 @@ fn main()\n-····let·old·=·\"a·b\";\n+····let·new·=·\"a⇥b\";\n"
        );
    }

    #[test]
    fn copied_hunks_keep_their_file_header_and_do_not_include_other_files() {
        let patch = "diff --git a/a.rs b/a.rs\nindex 1..2\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/b.ts b/b.ts\nindex 3..4\n@@ -2 +2 @@\n-before\n+after\n";

        assert_eq!(
            raw_hunks(patch)
                .into_iter()
                .map(|range| &patch[range])
                .collect::<Vec<_>>(),
            vec![
                "@@ -1 +1 @@\n-old\n+new\n",
                "@@ -2 +2 @@\n-before\n+after\n"
            ]
        );
    }
}

/// 空补丁提示（无改动或读取失败）。
fn empty_state(language: Signal<SharedString>) -> impl IntoElement {
    return view()
        .w_full()
        .h(px(60.0))
        .items_center()
        .justify_center()
        .child(
            text(move || i18n::t(language.get().as_str(), "history.diffEmpty"))
                .text_size(px(crate::ui::SECONDARY))
                .text_color(move || design::text3()),
        );
}

fn feedback_state(language: Signal<SharedString>, key: &'static str) -> impl IntoElement {
    return view()
        .w_full()
        .h(px(60.0))
        .items_center()
        .justify_center()
        .child(
            text(move || i18n::t(language.get().as_str(), key))
                .text_size(px(crate::ui::SECONDARY))
                .text_color(move || design::text3()),
        );
}

/// 有变更元信息但没有可显示的文本 hunk（例如二进制文件或纯重命名）。
fn no_text_changes(language: Signal<SharedString>) -> impl IntoElement {
    return view()
        .w_full()
        .h(px(60.0))
        .items_center()
        .justify_center()
        .child(
            text(move || i18n::t(language.get().as_str(), "diff.noTextChanges"))
                .text_size(px(crate::ui::SECONDARY))
                .text_color(move || design::text3()),
        );
}

/// 合并 / 并排切换（设计板 04 的 Split / Unified）。
///
/// 设计稿没有并排 diff 的排版规格，这里按通用做法实现左右两栏、按行对齐，
/// 属于推断而非像素还原。
fn mode_toggle(
    language: Signal<SharedString>,
    split: bool,
    set_split: std::sync::Arc<dyn Fn(bool)>,
) -> impl IntoElement {
    let target_key = if split {
        "diff.switchToUnified"
    } else {
        "diff.switchToSplit"
    };
    let icon = if split { "split" } else { "unified" };
    return crate::ui::button::icon_button_tip(
        icon,
        move || i18n::t(language.get().as_str(), target_key),
        crate::ui::button::ButtonSize::Small,
        false,
        move || i18n::t(language.get().as_str(), target_key),
        move || set_split(!split),
    );
}
