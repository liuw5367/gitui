//! 单文件 Blame / File History（设计板 19）。
//!
//! Blame 占用完整中栏，文件版本历史放在右侧检查器。选历史行切换当前 blame revision；
//! 选源码行只聚焦右侧对应提交，保持当前文件版本不变。

use super::commands::HistoryCommands;
use crate::app::session::Tab;
use crate::design::{self, metrics};
use crate::i18n;
use crate::ui;
use nsh_core::prelude::*;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct BlameSnapshot {
    tab_id: u64,
    path: String,
    revision: String,
    head_oid: Option<String>,
    return_mode: Option<crate::Mode>,
    show_diff: bool,
    has_error: bool,
    lines: std::sync::Arc<Vec<git::BlameLine>>,
    patch: Option<std::sync::Arc<domain::diff::Patch>>,
}

pub(crate) fn snapshot(tab: &Tab) -> BlameSnapshot {
    BlameSnapshot {
        tab_id: tab.id,
        path: tab.blame_path.clone(),
        revision: tab.blame_revision.clone(),
        head_oid: (tab.blame_revision == "HEAD")
            .then(|| tab.head_oid.clone())
            .flatten(),
        return_mode: tab.blame_return_mode,
        show_diff: tab.blame_show_diff,
        has_error: tab.blame_error.is_some(),
        lines: tab.blame.clone(),
        patch: tab.blame_show_diff.then(|| tab.blame_patch.clone()),
    }
}

pub(crate) fn blame_view(
    language: Signal<SharedString>,
    tab: BlameSnapshot,
    selected_line: Memo<Option<u32>>,
    cmd: HistoryCommands,
) -> impl IntoElement {
    let selected_mode = if tab.show_diff { "diff" } else { "blame" };
    let extension = std::path::Path::new(tab.path.as_str())
        .extension()
        .and_then(std::ffi::OsStr::to_str)
        .unwrap_or("");
    log::debug!(
        target: "gitui::history",
        "event=blame_view.render revision={} extension={} mode={} lines={} patch_bytes={} blame_source=appkit",
        tab.revision.chars().take(7).collect::<String>(),
        extension,
        selected_mode,
        tab.lines.len(),
        tab.patch.as_ref().map_or(0, |patch| patch.raw.len()),
    );
    let back_key = if tab.return_mode == Some(crate::Mode::Changes) {
        "blame.backToChanges"
    } else {
        "history.backToList"
    };
    let line_count = tab.lines.len();
    let segment_cmd = cmd.clone();
    let header = view()
        .w_full()
        .h(px(metrics::DIFF_RETURN_H))
        .flex_shrink_0()
        .px(px(ui::GAP_LG))
        .flex_row()
        .items_center()
        .gap(px(ui::GAP))
        .border_b_1()
        .border_color(move || design::line())
        .bg(move || design::panel())
        .child(ui::button::button_icon(
            move || i18n::t(language.get().as_str(), back_key),
            "chev-left",
            ui::button::ButtonVariant::Secondary,
            ui::button::ButtonSize::Small,
            false,
            {
                let cmd = cmd.clone();
                move || cmd.return_from_blame()
            },
        ))
        .child(
            text(tab.path.clone())
                .flex_1()
                .min_w_0()
                .font_family(ui::MONO)
                .text_size(px(ui::CODE))
                .text_color(move || design::text())
                .number_of_lines(1)
                .text_overflow(nsh_core::EllipsizeMode::Head),
        )
        .child({
            let revision = if tab.revision == "HEAD" {
                tab.head_oid.clone().unwrap_or_else(|| tab.revision.clone())
            } else {
                tab.revision.clone()
            };
            let label = revision_label(revision.as_str());
            let copy_notice = cmd.session.notice;
            let tooltip = i18n::t(language.get().as_str(), "history.copySha");
            view()
                .flex_shrink_0()
                .tooltip(ui::button::text_tooltip(tooltip))
                .child(ui::button::button(
                    move || label.clone(),
                    ui::button::ButtonVariant::Ghost,
                    ui::button::ButtonSize::Small,
                    false,
                    move || crate::shared::os::copy_text(copy_notice, language, revision.clone()),
                ))
        })
        .child(
            text(move || {
                let language_now = language.get();
                i18n::with_arguments(
                    language_now.as_str(),
                    "blame.lines",
                    &[("count", line_count.to_string())],
                )
            })
            .flex_shrink_0()
            .text_size(px(ui::META))
            .text_color(move || design::text3()),
        )
        .child(dynamic(move || -> AnyElement {
            let cmd = segment_cmd.clone();
            ui::segmented::segmented(
                vec![
                    ui::segmented::Segment {
                        id: "blame",
                        label: Box::new({
                            let language = language;
                            move || i18n::t(language.get().as_str(), "blame.blame")
                        }),
                    },
                    ui::segmented::Segment {
                        id: "diff",
                        label: Box::new({
                            let language = language;
                            move || i18n::t(language.get().as_str(), "blame.diff")
                        }),
                    },
                ],
                selected_mode,
                {
                    let cmd = cmd.clone();
                    move |id| cmd.toggle_blame_diff(id == "diff")
                },
            )
            .into_element()
        }));

    let body = if tab.has_error {
        dynamic(move || centered_message(i18n::t(language.get().as_str(), "blame.error")))
            .into_element()
    } else if let Some(patch) = tab.patch {
        blame_diff(language, &cmd, patch)
    } else if tab.lines.is_empty() {
        dynamic(move || centered_message(i18n::t(language.get().as_str(), "blame.empty")))
            .into_element()
    } else {
        blame_lines(&cmd, &tab, selected_line)
    };

    return view()
        .w_full()
        .h_full()
        .min_w_0()
        .min_h_0()
        .flex_col()
        .bg(move || design::content())
        .child(header)
        .child(view().w_full().flex_1().min_h_0().child(body));
}

fn revision_label(revision: &str) -> String {
    if revision == "HEAD" {
        return "HEAD".to_string();
    }
    return revision.chars().take(7).collect();
}

fn blame_lines(
    cmd: &HistoryCommands,
    tab: &BlameSnapshot,
    selected_line: Memo<Option<u32>>,
) -> AnyElement {
    let source = tab
        .lines
        .iter()
        .map(|line| line.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    #[cfg(target_os = "macos")]
    {
        let rows = tab
            .lines
            .iter()
            .map(|line| (line.short.clone(), line.author.clone()))
            .collect();
        let attributions: Vec<_> = tab
            .lines
            .iter()
            .map(|line| (line.sha.clone(), line.line))
            .collect();
        let cmd = cmd.clone();
        return ui::projected_text::blame_source(
            source,
            tab.path.clone(),
            rows,
            selected_line,
            move |index| {
                if let Some((sha, line)) = attributions.get(index) {
                    cmd.focus_blame_commit(sha.clone(), *line);
                }
            },
        )
        .into_element();
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (cmd, selected_line);
        ui::text_input::code_view(tab.path.clone(), source, "").into_element()
    }
}

fn blame_diff(
    language: Signal<SharedString>,
    cmd: &HistoryCommands,
    patch: std::sync::Arc<domain::diff::Patch>,
) -> AnyElement {
    return crate::shared::diff::diff_panel(
        &cmd.diff.state,
        &cmd.diff,
        language,
        &patch,
        &patch,
        Some("history.diffEmpty"),
        None,
        Some({
            let cmd = cmd.clone();
            std::sync::Arc::new(move |ignore| cmd.reload_blame_diff(ignore))
        }),
        None,
    );
}

fn centered_message(message: String) -> AnyElement {
    return view()
        .w_full()
        .h_full()
        .items_center()
        .justify_center()
        .px(px(ui::GAP_LG))
        .child(
            text(message)
                .text_size(px(ui::SECONDARY))
                .text_color(move || design::text3()),
        )
        .into_element();
}

pub(crate) mod panel;
pub(crate) use panel::blame_history_panel;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_blame_content_changes_invalidate_the_center_view() {
        let mut tab = Tab {
            blame_revision: "HEAD".into(),
            blame_path: "src/lib.rs".into(),
            ..Tab::default()
        };
        let initial = snapshot(&tab);

        tab.blame_selected_line = Some(20);
        tab.blame_focus_sha = Some("selected-commit".into());
        tab.ahead = 3;
        assert_eq!(snapshot(&tab), initial);

        tab.head_oid = Some("new-head".into());
        let new_head = snapshot(&tab);
        assert_ne!(new_head, initial);

        tab.blame_show_diff = true;
        let diff = snapshot(&tab);
        assert_ne!(diff, new_head);
        std::sync::Arc::make_mut(&mut tab.blame_patch).raw = "updated patch".into();
        assert_ne!(snapshot(&tab), diff);

        tab.blame_show_diff = false;
        std::sync::Arc::make_mut(&mut tab.blame).push(git::BlameLine::default());
        assert_ne!(snapshot(&tab), new_head);
    }
}
