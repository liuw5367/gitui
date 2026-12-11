//! 历史改写弹窗（设计板 22 的 Edit commit message 与 Squash commits）。
//!
//! 两种形态共用一个模态：改写说明只填一段文本，合并提交额外列出将被合并的提交。
//! 有进行中的 Git 操作时，主按钮禁用并写明原因。改写前会暂存本地 changes，完成后恢复。

use super::commands::CommitCommands;
use super::state::{CommitState, RewriteKind};
use crate::design;
use crate::i18n;
use nsh_core::prelude::*;

/// 入口 `rewrite_dialog` 收本功能的状态与用例；语言单独传。
pub(crate) fn rewrite_dialog(
    state: &CommitState,
    cmd: &CommitCommands,
    language: Signal<SharedString>,
) -> impl IntoElement {
    let state = state.rewrite;
    // 视图回调要 `'static`，这里把本功能的命令各包一层。
    let on_change: std::sync::Arc<dyn Fn(String)> = {
        let cmd = cmd.clone();
        std::sync::Arc::new(move |text: String| cmd.set_rewrite_message(text))
    };
    let on_submit: std::sync::Arc<dyn Fn()> = {
        let cmd = cmd.clone();
        std::sync::Arc::new(move || cmd.submit_rewrite())
    };
    let on_close: std::sync::Arc<dyn Fn()> = {
        let cmd = cmd.clone();
        std::sync::Arc::new(move || cmd.close_rewrite())
    };
    let dismiss = on_close.clone();
    return crate::ui::dialog::modal(
        move || state.get().is_some(),
        move || {
            state
                .get()
                .map(|dialog| i18n::t(language.get().as_str(), dialog.kind.title_key()))
                .unwrap_or_default()
        },
        140,
        move || {
            let state = state;
            let language = language;
            let on_close = on_close.clone();
            let on_submit = on_submit.clone();
            let on_change = on_change.clone();
            let kind = computed(move || {
                state.with(|dialog| dialog.as_ref().map(|dialog| dialog.kind.clone()))
            });
            dynamic(move || {
                let Some(kind) = kind.get() else {
                    return view().into_element();
                };
                let title_key = kind.title_key();
                let action_key = kind.action_key();
                let mut rows = Vec::new();
                match &kind {
                    RewriteKind::Squash { commits, from, to } => {
                        let range = format!(
                            "{}..{}",
                            from.chars().take(7).collect::<String>(),
                            to.chars().take(7).collect::<String>()
                        );
                        let count = commits.len().to_string();
                        rows.push(
                            text(move || {
                                i18n::with_arguments(
                                    language.get().as_str(),
                                    "rewrite.squashRange",
                                    &[("range", range.clone()), ("count", count.clone())],
                                )
                            })
                            .text_size(px(crate::ui::SECONDARY))
                            .text_color(design::text3)
                            .into_element(),
                        );
                        for (short, summary) in commits {
                            rows.push(
                                text(format!("{short} · {summary}"))
                                    .text_size(px(crate::ui::SECONDARY))
                                    .line_height(px(crate::ui::SECONDARY_LINE))
                                    .text_color(design::text2)
                                    .into_element(),
                            );
                        }
                    }
                    RewriteKind::Reword { short, summary, .. } => {
                        rows.push(
                            text(format!("{short} · {summary}"))
                                .text_size(px(crate::ui::SECONDARY))
                                .line_height(px(crate::ui::SECONDARY_LINE))
                                .text_color(design::text2)
                                .into_element(),
                        );
                    }
                }
                let edit = on_change.clone();
                let body = view()
                    .w_full()
                    .flex_col()
                    .gap(px(crate::ui::GAP))
                    .child(
                        scroll().w_full().max_h(px(160.0)).child(
                            view()
                                .w_full()
                                .flex_col()
                                .selectable(true)
                                .gap(px(crate::ui::GAP_XS))
                                .children(rows),
                        ),
                    )
                    .child(crate::ui::text_input::text_area_bound(
                        move || {
                            state.with(|dialog| {
                                dialog
                                    .as_ref()
                                    .map(|dialog| dialog.message.clone())
                                    .unwrap_or_default()
                            })
                        },
                        move || i18n::t(language.get().as_str(), "rewrite.placeholder"),
                        88.0,
                        move |message| edit(message),
                    ))
                    .child(when(
                        move || {
                            state.with(|dialog| {
                                dialog
                                    .as_ref()
                                    .is_some_and(|dialog| dialog.blocker.is_some())
                            })
                        },
                        move || {
                            text(move || {
                                state
                                    .get()
                                    .and_then(|dialog| dialog.blocker)
                                    .unwrap_or_default()
                            })
                            .text_size(px(crate::ui::SECONDARY))
                            .line_height(px(crate::ui::SECONDARY_LINE))
                            .text_color(design::warn)
                        },
                    ))
                    .child(when(
                        move || {
                            state.with(|dialog| {
                                dialog.as_ref().is_some_and(|dialog| dialog.error.is_some())
                            })
                        },
                        move || {
                            text(move || {
                                state
                                    .get()
                                    .and_then(|dialog| dialog.error)
                                    .unwrap_or_default()
                            })
                            .text_size(px(crate::ui::SECONDARY))
                            .line_height(px(crate::ui::SECONDARY_LINE))
                            .text_color(design::danger)
                        },
                    ));
                let cancel = on_close.clone();
                let close = on_close.clone();
                let submit = on_submit.clone();
                let can_submit = computed(move || {
                    state.with(|dialog| {
                        dialog.as_ref().is_some_and(|dialog| {
                            dialog.blocker.is_none() && !dialog.message.trim().is_empty()
                        })
                    })
                });
                let footer = vec![
                    crate::ui::button::button(
                        move || i18n::t(language.get().as_str(), "common.cancel"),
                        crate::ui::button::ButtonVariant::Secondary,
                        crate::ui::button::ButtonSize::Regular,
                        false,
                        move || cancel(),
                    )
                    .into_element(),
                    dynamic(move || {
                        let submit = submit.clone();
                        crate::ui::button::button(
                            move || i18n::t(language.get().as_str(), action_key),
                            crate::ui::button::ButtonVariant::Primary,
                            crate::ui::button::ButtonSize::Regular,
                            !can_submit.get(),
                            move || submit(),
                        )
                    })
                    .into_element(),
                ];
                crate::ui::dialog::dialog_panel(
                    480.0,
                    move || i18n::t(language.get().as_str(), title_key),
                    Some(std::rc::Rc::new(move || {
                        i18n::t(language.get().as_str(), "common.close")
                    })),
                    body,
                    footer,
                    move || close(),
                )
            })
        },
        move || dismiss(),
    );
}

/// 交互式变基 todo 面板：每行一条提交，动作走下拉选择，排序用箭头图标按钮。
///
/// 面板随设计板 22 的对话框骨架：标题栏右上角有关闭按钮，行与行之间用细分隔线
/// 隔开；提交哈希、摘要与动作各用一种颜色，Drop 的摘要取 danger 色。
pub(crate) fn rebase_todo_dialog(
    cmd: &CommitCommands,
    language: Signal<SharedString>,
) -> impl IntoElement {
    use crate::ui::button::{ButtonSize, ButtonVariant, button, icon_button};
    use crate::ui::select::{SelectOption, select};
    let state = cmd.state.rebase_todo;
    let submit = cmd.clone();
    crate::ui::dialog::modal(
        move || state.with(Option::is_some),
        move || i18n::t(language.get().as_str(), "rewrite.rebaseTitle"),
        140,
        move || {
            let submit = submit.clone();
            dynamic(move || {
                let Some(todo) = state.get() else {
                    return view().into_element();
                };
                let submit = submit.clone();
                let count = todo.rows.len();
                let can_submit = todo
                    .rows
                    .iter()
                    .find(|(_, _, action)| *action != git::RebaseAction::Drop)
                    .is_some_and(|(_, _, action)| *action == git::RebaseAction::Pick);
                let rows = todo
                    .rows
                    .into_iter()
                    .enumerate()
                    .map(|(index, (sha, subject, action))| {
                        let short = sha.chars().take(7).collect::<String>();
                        let action_id = match action {
                            git::RebaseAction::Pick => "pick",
                            git::RebaseAction::Fixup => "fixup",
                            git::RebaseAction::Drop => "drop",
                        };
                        let options = vec![
                            SelectOption::new("pick", move || {
                                i18n::t(language.get().as_str(), "rewrite.rebasePick")
                            }),
                            SelectOption::new("fixup", move || {
                                i18n::t(language.get().as_str(), "rewrite.rebaseFixup")
                            }),
                            SelectOption::new("drop", move || {
                                i18n::t(language.get().as_str(), "rewrite.rebaseDrop")
                            }),
                        ];
                        let subject_color = match action {
                            git::RebaseAction::Pick => design::text(),
                            git::RebaseAction::Fixup => design::text2(),
                            git::RebaseAction::Drop => design::danger(),
                        };
                        let choose_state = state;
                        let mut row = view()
                            .w_full()
                            .flex_row()
                            .items_center()
                            .gap(px(crate::ui::GAP_SM))
                            .px(px(crate::ui::GAP_XS))
                            .py(px(crate::ui::GAP_SM))
                            .child(
                                text(short)
                                    .w(px(64.0))
                                    .flex_shrink_0()
                                    .number_of_lines(1)
                                    .text_overflow(nsh_core::EllipsizeMode::Tail)
                                    .text_size(px(crate::ui::CODE))
                                    .line_height(px(crate::ui::CODE_LINE))
                                    .text_color(move || design::text3()),
                            )
                            .child(
                                text(subject)
                                    .flex_1()
                                    .min_w_0()
                                    .number_of_lines(1)
                                    .text_overflow(nsh_core::EllipsizeMode::Tail)
                                    .text_size(px(crate::ui::SECONDARY))
                                    .line_height(px(crate::ui::SECONDARY_LINE))
                                    .text_color(move || subject_color),
                            )
                            .child(select(options, action_id, Some(72.0), false, move |id| {
                                let action = match id {
                                    "fixup" => git::RebaseAction::Fixup,
                                    "drop" => git::RebaseAction::Drop,
                                    _ => git::RebaseAction::Pick,
                                };
                                choose_state.update(|todo| {
                                    if let Some(row) =
                                        todo.as_mut().and_then(|todo| todo.rows.get_mut(index))
                                    {
                                        row.2 = action;
                                    }
                                });
                            }))
                            .child(icon_button(
                                "up",
                                move || i18n::t(language.get().as_str(), "rewrite.rebaseMoveUp"),
                                ButtonSize::Small,
                                index == 0,
                                {
                                    let state = state;
                                    move || {
                                        state.update(|todo| {
                                            if let Some(todo) = todo
                                                && index > 0
                                                && index < todo.rows.len()
                                            {
                                                todo.rows.swap(index - 1, index);
                                            }
                                        });
                                    }
                                },
                            ))
                            .child(icon_button(
                                "down",
                                move || i18n::t(language.get().as_str(), "rewrite.rebaseMoveDown"),
                                ButtonSize::Small,
                                index + 1 == count,
                                {
                                    let state = state;
                                    move || {
                                        state.update(|todo| {
                                            if let Some(todo) = todo
                                                && index + 1 < todo.rows.len()
                                            {
                                                todo.rows.swap(index, index + 1);
                                            }
                                        });
                                    }
                                },
                            ));
                        // 行与行之间才画分割线，最后一行贴底。
                        if index + 1 < count {
                            row = row.border_b_1().border_color(move || design::line_soft());
                        }
                        row.into_element()
                    })
                    .collect::<Vec<_>>();
                let body = view()
                    .w_full()
                    .flex_col()
                    .gap(px(crate::ui::GAP))
                    .child(
                        text(i18n::with_arguments(
                            language.get().as_str(),
                            "rewrite.rebaseHint",
                            &[("branch", todo.branch)],
                        ))
                        .text_size(px(crate::ui::SECONDARY))
                        .line_height(px(crate::ui::SECONDARY_LINE))
                        .text_color(move || design::text3()),
                    )
                    .child(
                        scroll()
                            .w_full()
                            .h(px(240.0))
                            .child(view().w_full().flex_col().children(rows)),
                    )
                    .child(if let Some(error) = todo.error {
                        text(error).text_color(design::danger).into_element()
                    } else {
                        view().into_element()
                    });
                let footer = vec![
                    button(
                        move || i18n::t(language.get().as_str(), "common.cancel"),
                        ButtonVariant::Secondary,
                        ButtonSize::Regular,
                        false,
                        move || state.set(None),
                    )
                    .into_element(),
                    button(
                        move || i18n::t(language.get().as_str(), "rewrite.rebaseAction"),
                        ButtonVariant::Primary,
                        ButtonSize::Regular,
                        !can_submit,
                        move || submit.submit_rebase_todo(),
                    )
                    .into_element(),
                ];
                crate::ui::dialog::dialog_panel(
                    620.0,
                    move || i18n::t(language.get().as_str(), "rewrite.rebaseTitle"),
                    Some(std::rc::Rc::new(move || {
                        i18n::t(language.get().as_str(), "common.close")
                    })),
                    body,
                    footer,
                    move || state.set(None),
                )
            })
            .into_element()
        },
        move || state.set(None),
    )
}
