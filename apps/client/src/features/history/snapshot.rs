use super::{commands::HistoryCommands, state::HistoryState};
use crate::shared::file_preview::Content;
use crate::{i18n, ui};
use git::SnapshotEntry;
use nsh_core::prelude::*;
use std::sync::Arc;

pub(crate) type Revision = (u64, String);
type Entries = Arc<Vec<SnapshotEntry>>;
type Load<T> = Option<Result<T, domain::GitError>>;

#[derive(Clone)]
pub(crate) struct TreeLoad {
    pub(super) revision: Revision,
    pub(super) result: Load<Entries>,
    pub(super) request: git::ReadCancellation,
}

#[derive(Clone)]
pub(crate) struct Preview {
    pub(crate) revision: Revision,
    pub(super) entry: SnapshotEntry,
    pub(super) result: Load<Content>,
    pub(super) request: git::ReadCancellation,
}

pub(crate) fn clear_tree(tree: Signal<Option<TreeLoad>>) {
    tree.with_untracked(|state| {
        if let Some(state) = state {
            state.request.cancel();
        }
    });
    tree.set(None);
}

pub(crate) fn clear_preview(preview: Signal<Option<Preview>>) {
    preview.with_untracked(|state| {
        if let Some(state) = state {
            state.request.cancel();
        }
    });
    preview.set(None);
}

pub(crate) fn enabled(state: &HistoryState, tab_id: u64) -> bool {
    state.snapshot_tabs.with(|tabs| tabs.contains(&tab_id))
}

pub(crate) fn revision(
    state: &HistoryState,
    tab_id: u64,
    selected_sha: Option<&str>,
) -> Option<Revision> {
    state
        .fast_selection
        .get()
        .filter(|(id, _)| *id == tab_id)
        .or_else(|| selected_sha.map(|sha| (tab_id, sha.to_owned())))
}

pub(crate) fn toggle(
    state: &HistoryState,
    tab_id: u64,
    language: Signal<SharedString>,
    active: bool,
) -> AnyElement {
    let tabs = state.snapshot_tabs;
    let label = move || {
        i18n::t(
            language.get().as_str(),
            if active {
                "files.showChanges"
            } else {
                "files.showSnapshot"
            },
        )
    };
    ui::button::icon_button_tip(
        if active { "unified" } else { "tree" },
        label,
        ui::button::ButtonSize::Small,
        false,
        label,
        move || {
            tabs.update(|tabs| {
                if active {
                    tabs.remove(&tab_id);
                } else {
                    tabs.insert(tab_id);
                }
            });
        },
    )
    .into_element()
}

pub(crate) fn panel(
    commands: HistoryCommands,
    revision: Revision,
    language: Signal<SharedString>,
    options: crate::app::session::TreeOptions,
) -> AnyElement {
    let state = commands.state.clone();
    let tab_id = revision.0;
    let label = move || i18n::t(language.get().as_str(), "files.snapshotTree");
    view()
        .w_full()
        .h_full()
        .min_h_0()
        .flex_col()
        .child(
            view()
                .w_full()
                .h(px(ui::ROW))
                .pl(px(10.0))
                .pr(px(4.0))
                .flex_row()
                .items_center()
                .gap(px(ui::GAP_SM))
                .border_b_1()
                .border_color(crate::design::line_soft)
                .child(toggle(&state, tab_id, language, true))
                .child(
                    text(label)
                        .text_size(px(ui::SECONDARY))
                        .text_color(crate::design::text2),
                ),
        )
        .child(view().w_full().flex_1().min_h_0().child(dynamic(move || {
            let result = state.snapshot_tree.with(|tree| {
                tree.as_ref()
                    .filter(|tree| tree.revision == revision)
                    .and_then(|tree| tree.result.clone())
            });
            let entries = match result {
                None => return status(language, "files.snapshotLoading"),
                Some(Err(_)) => {
                    let commands = commands.clone();
                    let revision = revision.clone();
                    return retry_status(language, "files.snapshotFailed", move || {
                        commands.load_snapshot_tree(revision.clone(), true);
                    });
                }
                Some(Ok(entries)) if entries.is_empty() => {
                    return status(language, "files.snapshotEmpty");
                }
                Some(Ok(entries)) => entries,
            };
            let (items, _) = ui::tree::file_tree(
                entries.iter().map(|entry| entry.path.clone()),
                options.merge_empty_dirs,
                options.compact_single_child,
            );
            let expanded = state.snapshot_expanded;
            let preview = state.snapshot_preview;
            let selected_revision = revision.clone();
            let selected = move || {
                ui::tree::SelectValue::from(preview.with(|preview| {
                    preview
                        .as_ref()
                        .filter(|preview| preview.revision == selected_revision)
                        .map(|preview| SharedString::from(format!("file:{}", preview.entry.path)))
                }))
            };
            let commands = commands.clone();
            let revision = revision.clone();
            ui::tree::tree_with_renderer(
                items,
                vec![],
                move || expanded.with(|dirs| dirs.get(&tab_id).cloned()),
                selected,
                move |id| {
                    let Some(path) = id.strip_prefix("file:") else {
                        return;
                    };
                    if let Some(entry) = entries.iter().find(|entry| entry.path == path) {
                        commands.open_snapshot_file(revision.clone(), entry.clone());
                    }
                },
                move |dirs| {
                    expanded.update(|expanded| {
                        expanded.insert(tab_id, dirs);
                    })
                },
                |entry| {
                    super::inspector::file_path_row(entry, crate::design::text2()).into_element()
                },
            )
            .into_element()
        })))
        .into_element()
}

pub(crate) fn preview_panel(
    preview: Preview,
    commands: &HistoryCommands,
    language: Signal<SharedString>,
    close: impl Fn() + 'static,
) -> AnyElement {
    let label = move || i18n::t(language.get().as_str(), "files.snapshotBack");
    let path = preview.entry.path;
    let heading = text(path.clone())
        .number_of_lines(1)
        .text_overflow(nsh_core::EllipsizeMode::Head)
        .text_size(px(ui::SECONDARY))
        .text_color(crate::design::text);
    let content = match preview.result {
        Some(Ok(content)) => ui::file_preview::content(path, content, language),
        Some(Err(_)) => {
            let commands = commands.clone();
            retry_status(language, "files.snapshotPreviewFailed", move || {
                commands.retry_snapshot_file()
            })
        }
        None => status(language, "files.snapshotLoading"),
    };
    view()
        .w_full()
        .h_full()
        .min_h_0()
        .flex_col()
        .bg(crate::design::content)
        .child(
            view()
                .w_full()
                .h(px(ui::ROW))
                .flex_shrink_0()
                .flex_row()
                .items_center()
                .gap(px(ui::GAP_SM))
                .border_b_1()
                .border_color(crate::design::line_soft)
                .child(ui::button::icon_button_tip(
                    "chev-left",
                    label,
                    ui::button::ButtonSize::Small,
                    false,
                    label,
                    close,
                ))
                .child(heading),
        )
        .child(view().w_full().flex_1().min_h_0().child(content))
        .into_element()
}

fn status(language: Signal<SharedString>, key: &'static str) -> AnyElement {
    view()
        .p(px(ui::GAP_SM))
        .child(
            text(move || i18n::t(language.get().as_str(), key))
                .text_size(px(ui::SECONDARY))
                .text_color(crate::design::text3),
        )
        .into_element()
}

fn retry_status(
    language: Signal<SharedString>,
    key: &'static str,
    retry: impl Fn() + 'static,
) -> AnyElement {
    let label = move || i18n::t(language.get().as_str(), "files.retry");
    view()
        .flex_col()
        .items_start()
        .gap(px(ui::GAP_SM))
        .child(status(language, key))
        .child(ui::button::icon_button_tip(
            "refresh",
            label,
            ui::button::ButtonSize::Small,
            false,
            label,
            retry,
        ))
        .into_element()
}
