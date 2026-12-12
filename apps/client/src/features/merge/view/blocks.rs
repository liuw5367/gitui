use std::ops::Range;

use domain::conflict::Side;
use nsh_core::prelude::*;

use crate::i18n;
use crate::ui::button::{ButtonSize, ButtonVariant, button, icon_button};
use nsh_base::{Editor, EditorApi};

#[derive(Clone, Debug, PartialEq)]
struct Block {
    start_line: u32,
    range: Range<usize>,
    ours: Range<usize>,
    base: Option<Range<usize>>,
    theirs: Range<usize>,
}

fn fence(line: &str, marker: u8) -> Option<usize> {
    let count = line.bytes().take_while(|&byte| byte == marker).count();
    (count >= 7 && (line[count..].is_empty() || line[count..].starts_with([' ', '\r', '\n'])))
        .then_some(count)
}

fn blocks(text: &str) -> Vec<Block> {
    let mut blocks = Vec::new();
    let mut lines = text
        .split_inclusive('\n')
        .scan(0, |offset, line| {
            let start = *offset;
            *offset += line.len();
            Some((start, line))
        })
        .enumerate()
        .peekable();
    while let Some((line, (start, opening))) = lines.next() {
        let Some(width) = fence(opening, b'<') else {
            continue;
        };
        let ours_start = start + opening.len();
        let mut ours_end = None;
        let mut base_range = None;
        let mut theirs_start = None;
        while let Some(&(_, (_, content))) = lines.peek() {
            if fence(content, b'<').is_some() {
                break;
            }
            let (_, (at, content)) = lines.next().unwrap();
            if fence(content, b'|') == Some(width) && theirs_start.is_none() {
                ours_end = Some(at);
                base_range = Some(at + content.len()..at + content.len());
            } else if fence(content, b'=') == Some(width)
                && content.trim_end_matches(['\r', '\n']).len() == width
                && theirs_start.is_none()
            {
                ours_end = ours_end.or(Some(at));
                if let Some(base) = &mut base_range {
                    base.end = at;
                }
                theirs_start = Some(at + content.len());
            } else if fence(content, b'>') == Some(width) {
                if let (Some(ours_end), Some(theirs_start)) = (ours_end, theirs_start) {
                    blocks.push(Block {
                        start_line: line as u32,
                        range: start..at + content.len(),
                        ours: ours_start..ours_end,
                        base: base_range,
                        theirs: theirs_start..at,
                    });
                }
                break;
            }
        }
    }
    blocks
}

fn accept(mut text: String, block: &Block, side: Side) -> String {
    let replacement = match side {
        Side::Ours => text[block.ours.clone()].to_owned(),
        Side::Theirs => text[block.theirs.clone()].to_owned(),
        Side::Both => [&text[block.ours.clone()], &text[block.theirs.clone()]].concat(),
    };
    text.replace_range(block.range.clone(), &replacement);
    text
}

pub(super) fn toolbar(
    language: Signal<SharedString>,
    result: Memo<String>,
    result_editor: ComponentRef<Editor>,
    #[cfg(target_os = "macos")] native: Option<ElementRef>,
) -> AnyElement {
    let current = signal(0_usize);
    let all = computed(move || result.with(|text| blocks(text)));
    dynamic(move || {
        let count = all.with(Vec::len);
        let index = current.get().min(count.saturating_sub(1));
        let navigate = {
            let result_editor = result_editor.clone();
            move |target: usize| {
                let line =
                    all.with_untracked(|blocks| blocks.get(target).map(|block| block.start_line));
                #[cfg(target_os = "macos")]
                if let (Some(line), Some(editor)) = (line, native) {
                    current.set(target);
                    editor.command("revealLine", serde_json::json!(line));
                    editor.focus();
                    return;
                }
                if let (Some(line), Some(editor)) = (line, result_editor.api::<EditorApi>()) {
                    current.set(target);
                    editor.go_to_line(line);
                    editor.focus();
                }
            }
        };
        let mut controls = view()
            .flex_row()
            .items_center()
            .gap(px(6.0))
            .px(px(12.0))
            .h(px(crate::design::metrics::MERGE_TOOLBAR_H))
            .flex_shrink_0()
            .border_b_1()
            .border_color(crate::design::line);
        let previous = navigate.clone();
        controls = controls
            .child(icon_button(
                "chev-left",
                move || i18n::t(language.get().as_str(), "conflicts.previousBlock"),
                ButtonSize::Small,
                count == 0,
                move || previous(index.saturating_sub(1)),
            ))
            .child(
                text(if count == 0 {
                    "0 / 0".to_owned()
                } else {
                    format!("{} / {count}", index + 1)
                })
                .text_size(px(crate::ui::CODE)),
            )
            .child(icon_button(
                "chev-right",
                move || i18n::t(language.get().as_str(), "conflicts.nextBlock"),
                ButtonSize::Small,
                count == 0,
                move || navigate((index + 1).min(count.saturating_sub(1))),
            ));
        for (side, label) in [
            (Side::Ours, "conflicts.acceptBlockOurs"),
            (Side::Theirs, "conflicts.acceptBlockTheirs"),
            (Side::Both, "conflicts.acceptBlockBoth"),
        ] {
            let result_editor = result_editor.clone();
            controls = controls.child(button(
                move || i18n::t(language.get().as_str(), label),
                ButtonVariant::Secondary,
                ButtonSize::Small,
                count == 0,
                move || {
                    #[cfg(target_os = "macos")]
                    if let Some(editor) = native {
                        let value = result.get_untracked();
                        if let Some(block) = blocks(&value).get(index) {
                            let next = match side {
                                Side::Ours => [true, false],
                                Side::Theirs => [false, true],
                                Side::Both => [true, true],
                            };
                            replace_native(
                                editor,
                                &value,
                                block.range.clone(),
                                &replacement(&value, block, next),
                            );
                        }
                        return;
                    }
                    if let Some(editor) = result_editor.api::<EditorApi>() {
                        let value = editor.value();
                        let live_blocks = blocks(&value);
                        if let Some(block) = live_blocks.get(index) {
                            editor.set_value(accept(value, block, side));
                            editor.focus();
                        }
                    }
                },
            ));
        }
        controls
    })
    .into_element()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct DraftBlock {
    range: Range<usize>,
    keep: Option<[bool; 2]>,
    rejected: [bool; 2],
}

fn line_offsets(text: &str) -> Vec<usize> {
    std::iter::once(0)
        .chain(text.split_inclusive('\n').scan(0, |at, line| {
            *at += line.len();
            Some(*at)
        }))
        .collect()
}

fn line_span(offsets: &[usize], bytes: &Range<usize>) -> Range<usize> {
    let from = offsets
        .partition_point(|&offset| offset <= bytes.start)
        .saturating_sub(1);
    let to = if bytes.is_empty() {
        from
    } else {
        offsets.partition_point(|&offset| offset < bytes.end)
    };
    from..to
}

// 只接受落在块内部的改动。一个 diff 编辑跨过块边界时，不能据此覆盖 Result。
fn project_ranges(
    before: &str,
    after: &str,
    ranges: &[Option<Range<usize>>],
) -> Vec<Option<Range<usize>>> {
    if before == after {
        return ranges.to_vec();
    }
    let [source, target] = crate::ui::code_alignment::changed_lines(before, after);
    let old_offsets = line_offsets(before);
    let offsets = line_offsets(after);
    ranges
        .iter()
        .map(|range| {
            let range = range.as_ref()?;
            let span = line_span(&old_offsets, range);
            let mut shift = 0isize;
            let mut length = span.len() as isize;
            for (old, new) in source.iter().zip(&target) {
                let insertion_in_empty =
                    span.is_empty() && old.is_empty() && old.start == span.start;
                if old.end <= span.start && !insertion_in_empty {
                    shift += new.len() as isize - old.len() as isize;
                } else if old.start >= span.end && !insertion_in_empty {
                    break;
                } else if old.start < span.start || old.end > span.end {
                    return None;
                } else {
                    length += new.len() as isize - old.len() as isize;
                }
            }
            let start = span.start.checked_add_signed(shift)?;
            let end = start.checked_add_signed(length)?;
            Some(*offsets.get(start)?..*offsets.get(end)?)
        })
        .collect()
}

fn side_ranges(
    original: &str,
    blocks: &[Block],
    side: usize,
    actual: &str,
) -> Vec<Option<Range<usize>>> {
    let mut variant = String::new();
    let mut previous = 0;
    let projected: Vec<_> = blocks
        .iter()
        .map(|block| {
            variant.push_str(&original[previous..block.range.start]);
            let start = variant.len();
            let value = if side == 0 {
                &original[block.ours.clone()]
            } else {
                &original[block.theirs.clone()]
            };
            variant.push_str(value);
            previous = block.range.end;
            Some(start..variant.len())
        })
        .collect();
    variant.push_str(&original[previous..]);
    project_ranges(&variant, actual, &projected)
        .into_iter()
        .zip(projected)
        .map(|(mapping, expected)| {
            let mapping = mapping?;
            (actual.get(mapping.clone())? == variant.get(expected?)?).then_some(mapping)
        })
        .collect()
}

fn selection(original: &str, block: &Block, value: &str) -> Option<[bool; 2]> {
    for keep in [[false, false], [true, false], [false, true], [true, true]] {
        if replacement(original, block, keep) == value {
            return Some(keep);
        }
    }
    None
}

fn replacement(original: &str, block: &Block, keep: [bool; 2]) -> String {
    match keep {
        [false, false] => original[block.range.clone()].to_owned(),
        [true, false] => original[block.ours.clone()].to_owned(),
        [false, true] => original[block.theirs.clone()].to_owned(),
        [true, true] => [
            &original[block.ours.clone()],
            &original[block.theirs.clone()],
        ]
        .concat(),
    }
}

fn decision_text(
    original: &str,
    block: &Block,
    base: Option<&str>,
    keep: [bool; 2],
    rejected: [bool; 2],
) -> Option<String> {
    if rejected == [true, true] {
        return base.map(str::to_owned);
    }
    Some(replacement(original, block, keep))
}

type DraftSnapshot = (String, Vec<Option<DraftBlock>>);
#[cfg(target_os = "macos")]
pub(super) type DraftHistory = std::rc::Rc<std::cell::RefCell<Vec<DraftSnapshot>>>;

// 窗口只保留每个文件当前的块位置和选择。全文撤销历史随编辑器销毁。
#[cfg(target_os = "macos")]
type FileKey = (u64, String);

#[cfg(target_os = "macos")]
struct SavedBlocks {
    source: u64,
    result: u64,
    mapped: Vec<Option<DraftBlock>>,
}

#[cfg(target_os = "macos")]
#[derive(Clone, Default)]
pub(super) struct DraftRecovery(
    std::rc::Rc<std::cell::RefCell<std::collections::HashMap<FileKey, SavedBlocks>>>,
);

#[cfg(target_os = "macos")]
fn version(value: impl std::hash::Hash) -> u64 {
    use std::hash::Hasher;
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    value.hash(&mut hasher);
    hasher.finish()
}

#[cfg(target_os = "macos")]
pub(super) fn source_version(original: &str, sides: &domain::conflict::ConflictSides) -> u64 {
    version((original, &sides.base, &sides.ours, &sides.theirs))
}

#[cfg(target_os = "macos")]
impl DraftRecovery {
    pub(super) fn retain_open_files(&self, tabs: &[crate::app::session::Tab]) {
        self.0.borrow_mut().retain(|(id, path), _| {
            tabs.iter().find(|tab| tab.id == *id).is_some_and(|tab| {
                if tab.loaded {
                    tab.conflicts.contains(path)
                } else {
                    tab.conflict_paths.contains(path) && !tab.resolved_conflicts.contains_key(path)
                }
            })
        });
    }

    pub(super) fn save(
        &self,
        key: FileKey,
        source: u64,
        text: &str,
        mapped: Vec<Option<DraftBlock>>,
    ) {
        log::debug!(
            target: "gitui::history",
            "event=conflict_recovery tab_id={} blocks={} mapped_bytes={}",
            key.0, mapped.len(), std::mem::size_of_val(mapped.as_slice()),
        );
        self.0.borrow_mut().insert(
            key,
            SavedBlocks {
                source,
                result: version(text),
                mapped,
            },
        );
    }

    pub(super) fn restore(&self, key: &FileKey, source: u64, text: &str) -> DraftHistory {
        let snapshots = DraftHistory::default();
        if let Some(saved) = self.0.borrow_mut().remove(key)
            && saved.source == source
            && saved.result == version(text)
        {
            snapshots.borrow_mut().push((text.to_owned(), saved.mapped));
        }
        snapshots
    }
}

#[derive(Clone)]
#[cfg(target_os = "macos")]
pub(super) struct InlineBlocks {
    original: std::rc::Rc<String>,
    blocks: std::rc::Rc<Vec<Block>>,
    base_blocks: std::rc::Rc<Vec<Option<String>>>,
    snapshots: DraftHistory,
    snapshot_revision: Signal<u64>,
    pub(super) projected: Memo<Vec<Option<DraftBlock>>>,
    result: Memo<String>,
    sources: std::rc::Rc<[String; 2]>,
    side_colors: std::rc::Rc<[Vec<(Range<usize>, usize)>; 2]>,
    editors: [ElementRef; 3],
    native_spans: [Signal<Vec<crate::ui::projected_text::HunkSpan>>; 3],
    offsets: [Signal<Option<f64>>; 3],
    outlines: Memo<Vec<crate::ui::projected_text::HunkSpan>>,
    spans: Memo<[Vec<Option<Range<usize>>>; 3]>,
    language: Signal<SharedString>,
}

#[cfg(target_os = "macos")]
impl InlineBlocks {
    pub(super) fn new(
        original: String,
        ours: &str,
        theirs: &str,
        base: &str,
        result: Memo<String>,
        snapshots: DraftHistory,
        language: Signal<SharedString>,
    ) -> Self {
        let blocks = std::rc::Rc::new(blocks(&original));
        let sides = [ours, theirs].map(str::to_owned);
        let side_ranges: [_; 2] =
            std::array::from_fn(|side| side_ranges(&original, &blocks, side, &sides[side]));
        let [left_base, right_base] = std::array::from_fn::<_, 2, _>(|side| {
            project_ranges(&sides[side], base, &side_ranges[side])
        });
        let base_blocks = blocks
            .iter()
            .enumerate()
            .map(|(index, block)| {
                if let Some(range) = &block.base {
                    return original.get(range.clone()).map(str::to_owned);
                }
                let left = left_base[index].as_ref()?;
                let right = right_base[index].as_ref()?;
                (left == right).then(|| base[left.clone()].to_owned())
            })
            .collect();
        let side_spans: [_; 2] = std::array::from_fn(|side| {
            let offsets = line_offsets(&sides[side]);
            side_ranges[side]
                .iter()
                .map(|range| range.as_ref().map(|bytes| line_span(&offsets, bytes)))
                .collect::<Vec<_>>()
        });
        let side_colors = [ours, theirs].map(|side| {
            let [before, after] = crate::ui::code_alignment::changed_lines(base, side);
            before
                .into_iter()
                .zip(after)
                .map(|(old, new)| (new, if old.is_empty() { 1 } else { 2 }))
                .collect()
        });
        let original = std::rc::Rc::new(original);
        let snapshot_revision = signal(0_u64);
        let projected = {
            let original = original.clone();
            let blocks = blocks.clone();
            let snapshots = snapshots.clone();
            computed(move || {
                snapshot_revision.get();
                result.with(|text| {
                    let snapshots = snapshots.borrow();
                    {
                        if let Some((_, mapped)) =
                            snapshots.iter().rev().find(|(value, _)| value == text)
                        {
                            return mapped.clone();
                        }
                        let initial;
                        let (base, ranges) = if let Some((before, known)) = snapshots.last() {
                            (
                                before.as_str(),
                                known
                                    .iter()
                                    .map(|entry| entry.as_ref().map(|entry| entry.range.clone()))
                                    .collect::<Vec<_>>(),
                            )
                        } else {
                            initial = blocks
                                .iter()
                                .map(|block| Some(block.range.clone()))
                                .collect::<Vec<_>>();
                            (original.as_str(), initial)
                        };
                        project_ranges(base, text, &ranges)
                            .into_iter()
                            .zip(blocks.iter())
                            .map(|(range, block)| {
                                let range = range?;
                                Some(DraftBlock {
                                    keep: selection(&original, block, text.get(range.clone())?),
                                    rejected: [false; 2],
                                    range,
                                })
                            })
                            .collect()
                    }
                })
            })
        };
        let [left, right] = side_spans;
        let spans = computed(move || {
            let middle = result.with(|text| {
                let offsets = line_offsets(text);
                projected.with(|mapped| {
                    mapped
                        .iter()
                        .map(|block| {
                            block
                                .as_ref()
                                .map(|block| line_span(&offsets, &block.range))
                        })
                        .collect()
                })
            });
            [left.clone(), middle, right.clone()]
        });
        let editors = [element_ref(), element_ref(), element_ref()];
        let offsets = [signal(None), signal(None), signal(None)];
        let native_spans = std::array::from_fn(|_| signal(Vec::new()));
        let outlines = crate::ui::projected_text::hunk_outlines(native_spans);
        crate::ui::projected_text::sync_scroll::<3>(
            signal(true),
            std::array::from_fn(|pane| (editors[pane], offsets[pane])),
        );
        Self {
            original,
            blocks,
            base_blocks: std::rc::Rc::new(base_blocks),
            snapshots,
            snapshot_revision,
            projected,
            result,
            sources: std::rc::Rc::new(sides),
            side_colors: std::rc::Rc::new(side_colors),
            editors,
            native_spans,
            offsets,
            outlines,
            spans,
            language,
        }
    }

    fn choose(&self, index: usize, side: usize, accept_side: bool) {
        let value = self.result.get_untracked();
        let mapped = self.projected.get_untracked();
        let Some(Some(target)) = mapped.get(index) else {
            return;
        };
        let mut keep = target.keep.unwrap_or_default();
        let mut rejected = target.rejected;
        keep[side] = accept_side;
        rejected[side] = !accept_side;
        let Some(next) = decision_text(
            &self.original,
            &self.blocks[index],
            self.base_blocks[index].as_deref(),
            keep,
            rejected,
        ) else {
            let language = self.language.get_untracked();
            crate::interactions::alert(
                i18n::t(&language, "conflicts.baseBlockUnavailable"),
                i18n::t(&language, "conflicts.baseBlockUnavailableMessage"),
                i18n::t(&language, "common.cancel"),
            );
            return;
        };
        let range = target.range.clone();
        let mut new_value = value.clone();
        new_value.replace_range(target.range.clone(), &next);
        let updated = remap_after_edit(&mapped, index, next.len(), keep, rejected);
        let apply = {
            let editor = self.editors[1];
            let snapshots = self.snapshots.clone();
            let snapshot_revision = self.snapshot_revision;
            let result = self.result;
            move || {
                if snapshot_revision.try_get().is_none()
                    || result.try_get().as_ref() != Some(&value)
                {
                    return;
                }
                {
                    let mut history = snapshots.borrow_mut();
                    if !history.iter().any(|(text, _)| *text == value) {
                        history.push((value.clone(), mapped));
                    }
                    history.retain(|(text, _)| *text != new_value);
                    history.push((new_value, updated));
                }
                snapshot_revision.update(|revision| *revision += 1);
                replace_native(editor, &value, range, &next);
            }
        };
        if self.projected.with_untracked(|entries| {
            entries[index]
                .as_ref()
                .is_some_and(|entry| entry.keep.is_none())
        }) {
            let language = self.language.get_untracked();
            let confirmed = crate::interactions::confirm(
                i18n::t(&language, "conflicts.replaceEditedBlock"),
                i18n::t(&language, "conflicts.replaceEditedBlockMessage"),
                "replace",
                i18n::t(&language, "conflicts.replaceEditedBlockAction"),
                i18n::t(&language, "common.cancel"),
                true,
            );
            spawn(async move {
                if confirmed.await {
                    apply();
                }
            });
        } else {
            apply();
        }
    }

    pub(super) fn editor_ref(&self) -> ElementRef {
        self.editors[1]
    }

    pub(super) fn pane(
        &self,
        pane: usize,
        path: String,
        on_edit: impl Fn(&str) + 'static,
    ) -> impl IntoElement {
        use crate::ui::projected_text as native;
        let visible = self.outlines;
        let numbers = signal(Vec::new());
        let bands = signal(Vec::new());
        let editor = self.editors[pane];
        let get = {
            let sources = self.sources.clone();
            let result = self.result;
            move || match pane {
                0 => sources[0].clone(),
                1 => result.get(),
                _ => sources[1].clone(),
            }
        };
        let spans = self.spans;
        let lengths = {
            let sources = self.sources.clone();
            let result = self.result;
            move || {
                [
                    sources[0].lines().count(),
                    result.with(|text| text.lines().count()),
                    sources[1].lines().count(),
                ]
            }
        };
        let ranges = computed(move || {
            spans.with(|spans| {
                (0..spans[1].len())
                    .map(|index| {
                        if spans.iter().all(|source| source[index].is_some()) {
                            spans[pane][index].clone().unwrap_or_default()
                        } else {
                            0..0
                        }
                    })
                    .collect::<Vec<_>>()
            })
        });
        let paint = self.side_colors.clone();
        let content = native::merge_source(
            editor,
            path,
            pane,
            get,
            move || spans.with(|spans| aligned_padding(spans, lengths(), pane)),
            move || ranges.get(),
            move || {
                ranges.with(|ranges| {
                    if pane == 1 {
                        return ranges.iter().cloned().map(|range| (range, 2)).collect();
                    }
                    let side = usize::from(pane == 2);
                    ranges
                        .iter()
                        .flat_map(|range| {
                            paint[side].iter().filter_map(|(change, color)| {
                                let from = range.start.max(change.start);
                                let to = range.end.min(change.end);
                                (from < to).then_some((from..to, *color))
                            })
                        })
                        .collect()
                })
            },
            numbers,
            self.native_spans[pane],
            self.offsets[pane],
            on_edit,
        );
        let controls = (pane != 1).then(|| {
            let model = self.clone();
            view()
                .h_full()
                .w(px(crate::ui::CONTROL_SMALL * 2.0))
                .flex_shrink_0()
                .relative()
                .bg(crate::design::panel)
                .child(each(
                    visible,
                    |row| row.0,
                    move |row, _| {
                        let index = row.get_untracked().0;
                        let model = model.clone();
                        let projected = model.projected;
                        let language = model.language;
                        let side = usize::from(pane == 2);
                        let arrow_model = model.clone();
                        let label = if side == 0 {
                            "conflicts.acceptBlockOurs"
                        } else {
                            "conflicts.acceptBlockTheirs"
                        };
                        let discard_label = if side == 0 {
                            "conflicts.ignoreBlockOurs"
                        } else {
                            "conflicts.ignoreBlockTheirs"
                        };
                        view()
                            .absolute()
                            .top(move || row.with(|row| px(row.1)))
                            .w_full()
                            .h(px(crate::ui::CODE_LINE))
                            .items_center()
                            .justify_center()
                            .flex_row()
                            .bg(move || {
                                if ranges
                                    .with(|entries| entries.get(index).is_some_and(Range::is_empty))
                                {
                                    crate::design::del_bg()
                                } else {
                                    AdaptiveColor::TRANSPARENT
                                }
                            })
                            .child(when(
                                move || {
                                    projected
                                        .with(|rows| rows.get(index).is_some_and(Option::is_some))
                                },
                                move || {
                                    let arrow_model = arrow_model.clone();
                                    let model = model.clone();
                                    view()
                                        .flex_row()
                                        .items_center()
                                        .when(side == 1, |row| row.flex_row_reverse())
                                        .child(crate::ui::button::icon_button_tuned_tip(
                                            "x",
                                            move || i18n::t(&language.get(), discard_label),
                                            ButtonSize::Small,
                                            Some(crate::ui::icon::IconSize::Inline),
                                            Some(std::rc::Rc::new(move || {
                                                if projected.with(|rows| {
                                                    rows[index]
                                                        .as_ref()
                                                        .is_some_and(|block| block.rejected[side])
                                                }) {
                                                    crate::design::danger()
                                                } else {
                                                    crate::design::text3()
                                                }
                                            })),
                                            None,
                                            false,
                                            move || {
                                                let ignored = projected.with(|rows| {
                                                    rows[index]
                                                        .as_ref()
                                                        .is_some_and(|block| block.rejected[side])
                                                });
                                                i18n::t(
                                                    &language.get(),
                                                    if ignored {
                                                        "conflicts.blockSideIgnored"
                                                    } else {
                                                        discard_label
                                                    },
                                                )
                                            },
                                            move || model.choose(index, side, false),
                                        ))
                                        .child(crate::ui::button::icon_button_tuned_tip(
                                            if side == 0 {
                                                "chev-double-right"
                                            } else {
                                                "chev-double-left"
                                            },
                                            move || i18n::t(&language.get(), label),
                                            ButtonSize::Small,
                                            Some(crate::ui::icon::IconSize::Inline),
                                            Some(std::rc::Rc::new(move || {
                                                if projected.with(|rows| {
                                                    rows[index]
                                                        .as_ref()
                                                        .and_then(|block| block.keep)
                                                        .is_some_and(|keep| keep[side])
                                                }) {
                                                    crate::design::accent()
                                                } else {
                                                    crate::design::text2()
                                                }
                                            })),
                                            None,
                                            false,
                                            move || i18n::t(&language.get(), label),
                                            move || arrow_model.choose(index, side, true),
                                        ))
                                },
                            ))
                    },
                ))
                .into_element()
        });
        view()
            .size_full()
            .relative()
            .overflow_hidden()
            .flex_row()
            .when(pane == 0, |row| row.flex_row_reverse())
            .child(native::line_number_gutter(
                editor,
                numbers,
                bands,
                controls,
                || true,
                pane == 0,
            ))
            .child(view().flex_1().min_w_0().h_full().child(content))
            .child(native::hunk_outline_edges(
                self.outlines,
                [pane == 0, pane == 2],
            ))
    }
}

#[cfg(target_os = "macos")]
fn replace_native(editor: ElementRef, value: &str, range: Range<usize>, replacement: &str) {
    if &value[range.clone()] == replacement {
        return;
    }
    let start = value[..range.start].encode_utf16().count();
    let length = value[range].encode_utf16().count();
    editor.command(
        "mergeReplace",
        serde_json::json!((value, start, length, replacement)),
    );
    editor.focus();
}

// 两侧长短不一的行段共用最大行数，正文之外的留白交由原生排版绘制。
#[cfg(target_os = "macos")]
fn aligned_padding(
    spans: &[Vec<Option<Range<usize>>>; 3],
    lengths: [usize; 3],
    pane: usize,
) -> Vec<(usize, usize)> {
    let mut previous = [0; 3];
    let mut padding = std::collections::BTreeMap::new();
    for index in 0..spans[1].len() {
        let [Some(left), Some(result), Some(right)] =
            spans.each_ref().map(|side| side[index].as_ref())
        else {
            continue;
        };
        let ranges = [left, result, right];
        if (0..3).any(|side| ranges[side].start < previous[side]) {
            continue;
        }
        let gap = std::array::from_fn::<_, 3, _>(|side| ranges[side].start - previous[side]);
        let size = ranges.map(|range| range.len());
        let gap_padding = gap.into_iter().max().unwrap_or_default() - gap[pane];
        let block_padding = size.into_iter().max().unwrap_or_default().max(1) - size[pane];
        *padding.entry(ranges[pane].start).or_insert(0) += gap_padding;
        *padding.entry(ranges[pane].end).or_insert(0) += block_padding;
        previous = ranges.map(|range| range.end);
    }
    let remaining =
        std::array::from_fn::<_, 3, _>(|side| lengths[side].saturating_sub(previous[side]));
    *padding.entry(lengths[pane]).or_insert(0) +=
        remaining.into_iter().max().unwrap_or_default() - remaining[pane];
    padding.into_iter().filter(|&(_, rows)| rows != 0).collect()
}

fn remap_after_edit(
    mapped: &[Option<DraftBlock>],
    index: usize,
    length: usize,
    keep: [bool; 2],
    rejected: [bool; 2],
) -> Vec<Option<DraftBlock>> {
    let original = &mapped[index].as_ref().unwrap().range;
    let delta = length as isize - original.len() as isize;
    mapped
        .iter()
        .enumerate()
        .map(|(position, block)| {
            let mut block = block.clone()?;
            if position == index {
                block.range.end = block.range.start + length;
                block.keep = Some(keep);
                block.rejected = rejected;
            } else if position > index {
                block.range = block.range.start.saturating_add_signed(delta)
                    ..block.range.end.saturating_add_signed(delta);
            }
            Some(block)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn recovery_keeps_only_the_latest_decision_for_matching_file_and_version() {
        let recovery = DraftRecovery::default();
        let key = (8, "file".to_owned());
        let block = DraftBlock {
            range: 0..1,
            keep: Some([false, false]),
            rejected: [true, false],
        };
        recovery.save(key.clone(), 1, "a", vec![None]);
        recovery.save(key.clone(), 1, "a", vec![Some(block.clone())]);
        assert_eq!(recovery.0.borrow().len(), 1);
        assert_eq!(
            recovery.restore(&key, 1, "a").borrow()[0].1,
            vec![Some(block.clone())]
        );
        recovery.save(key.clone(), 1, "a", vec![Some(block.clone())]);
        assert!(recovery.restore(&key, 2, "a").borrow().is_empty());
        recovery.save(key.clone(), 1, "a", vec![Some(block.clone())]);
        assert!(recovery.restore(&key, 1, "b").borrow().is_empty());
        recovery.save(key.clone(), 1, "a", vec![Some(block)]);
        let mut tab = crate::app::session::Tab {
            id: 8,
            conflict_paths: vec![key.1.clone()],
            ..Default::default()
        };
        recovery.retain_open_files(std::slice::from_ref(&tab));
        assert_eq!(recovery.0.borrow().len(), 1);
        tab.loaded = true;
        recovery.retain_open_files(&[tab]);
        assert!(recovery.0.borrow().is_empty());
    }

    #[test]
    fn ignoring_one_side_does_not_accept_the_other_and_ignoring_both_uses_base() {
        let text = "<<<<<<< HEAD\nours\n||||||| base\ncommon\n=======\ntheirs\n>>>>>>> other\n";
        let block = blocks(text).remove(0);
        let base = block.base.clone().map(|range| &text[range]);
        assert_eq!(base, Some("common\n"));
        assert_eq!(
            decision_text(text, &block, base, [false; 2], [true, false]).as_deref(),
            Some(text)
        );
        assert_eq!(
            decision_text(text, &block, base, [false, true], [true, false]).as_deref(),
            Some("theirs\n")
        );
        assert_eq!(
            decision_text(text, &block, base, [false; 2], [true; 2]).as_deref(),
            Some("common\n")
        );
        assert!(decision_text(text, &block, None, [false; 2], [true; 2]).is_none());
    }

    #[test]
    fn adjacent_repeated_blocks_keep_their_own_ranges_after_acceptance() {
        let first = "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n";
        let original = format!("prefix\n{first}{first}tail");
        let blocks = blocks(&original);
        let ours = side_ranges(&original, &blocks, 0, "prefix\nours\nours\ntail");
        assert_eq!(ours, [Some(7..12), Some(12..17)]);
        let mapped: Vec<_> = blocks
            .iter()
            .map(|block| {
                Some(DraftBlock {
                    range: block.range.clone(),
                    keep: Some([false, false]),
                    rejected: [false, false],
                })
            })
            .collect();
        let next = replacement(&original, &blocks[0], [true, true]);
        let after = accept(original.clone(), &blocks[0], Side::Both);
        let relocated = remap_after_edit(&mapped, 0, next.len(), [true, true], [false, false]);
        let first_range = relocated[0].as_ref().unwrap().range.clone();
        let second_range = relocated[1].as_ref().unwrap().range.clone();
        assert_eq!(&after[first_range], "ours\ntheirs\n");
        assert_eq!(&after[second_range], first);
        assert_eq!(relocated[0].as_ref().unwrap().keep, Some([true, true]));
        assert_eq!(replacement(&original, &blocks[0], [false, false]), first);
    }

    #[test]
    fn inserts_at_block_start_stay_outside_the_action() {
        let block = "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n";
        let before = format!("prefix\n{block}tail\n");
        let after = format!("prefix\nmanually added\n{block}tail\n");
        let ranges = [Some(blocks(&before)[0].range.clone())];
        let shifted = project_ranges(&before, &after, &ranges);
        assert_eq!(&after[shifted[0].clone().unwrap()], block);
        assert_eq!(project_ranges(&before, "new text\n", &ranges), [None]);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn three_panes_reserve_the_same_height_for_an_empty_side() {
        let ranges = [
            vec![Some(1..1), Some(3..4)],
            vec![Some(2..7), Some(9..14)],
            vec![Some(2..4), Some(6..7)],
        ];
        let lengths = [7, 18, 8];
        let padding = [0, 1, 2].map(|side| aligned_padding(&ranges, lengths, side));
        let second = padding
            .iter()
            .enumerate()
            .map(|(side, padding)| {
                let start = ranges[side][1].as_ref().unwrap().start;
                start
                    + padding
                        .iter()
                        .filter(|(line, _)| *line <= start)
                        .map(|(_, rows)| rows)
                        .sum::<usize>()
            })
            .collect::<Vec<_>>();
        assert_eq!(second, [9, 9, 9]);
        assert_eq!(padding[0], [(1, 6), (4, 4), (7, 1)]);
    }

    #[test]
    fn a_truncated_block_does_not_hide_the_next_complete_one() {
        let text = "<<<<<<< broken\nfirst\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> branch\n";
        let spans = blocks(text);
        assert_eq!(spans.len(), 1);
        assert_eq!(spans[0].start_line, 2);
    }

    #[test]
    fn accepts_one_diff3_block_and_preserves_other_blocks_and_line_endings() {
        let first = "<<<<<<< HEAD\r\nour a\r\n||||||| base\r\nbase a\r\n=======\r\ntheir a\r\n>>>>>>> branch\r\n";
        let second = "<<<<<<< HEAD\r\nour b\r\n=======\r\ntheir b\r\n>>>>>>> branch";
        let text = format!("prefix\r\n{first}middle\r\n{second}");
        let spans = blocks(&text);
        assert_eq!(spans.len(), 2);
        assert_eq!(spans[1].start_line, 9);
        assert_eq!(
            accept(text, &spans[0], Side::Both),
            format!("prefix\r\nour a\r\ntheir a\r\nmiddle\r\n{second}")
        );
    }
}
