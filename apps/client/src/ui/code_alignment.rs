use std::cell::Cell;
use std::ops::Range;
use std::rc::Rc;

use super::diff_rows::ChangeBlock;
use imara_diff::{Algorithm, Diff, InternedInput};
use nsh_base::{
    Editor, EditorApi, EditorDecoration, EditorGutterMark, EditorGutterPlacement, EditorPosition,
    EditorRange,
};
use nsh_core::prelude::*;

// Keep a token for every source line, including an unterminated line made of spaces.
pub(crate) fn without_inline_whitespace(text: &str) -> String {
    let mut normalized = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        normalized.push('x');
        normalized.extend(
            line.chars()
                .filter(|ch| *ch == '\n' || !matches!(ch, ' ' | '\t' | '\r' | '\x0b' | '\x0c')),
        );
    }
    normalized
}

pub(crate) fn visible_changed_lines(
    before: &str,
    after: &str,
    ignore: bool,
) -> [Vec<Range<usize>>; 2] {
    if ignore {
        changed_lines(
            &without_inline_whitespace(before),
            &without_inline_whitespace(after),
        )
    } else {
        changed_lines(before, after)
    }
}

pub(crate) fn changed_lines(before: &str, after: &str) -> [Vec<Range<usize>>; 2] {
    let input = InternedInput::new(before, after);
    let mut diff = Diff::compute(Algorithm::Histogram, &input);
    diff.postprocess_lines(&input);
    let (before, after) = diff
        .hunks()
        .map(|hunk| {
            (
                hunk.before.start as usize..hunk.before.end as usize,
                hunk.after.start as usize..hunk.after.end as usize,
            )
        })
        .unzip();
    [before, after]
}

fn corresponding_line(line: f32, changes: &[Vec<Range<usize>>; 2], source: usize) -> f32 {
    let mut shift = 0.0;
    for (from, to) in changes[source].iter().zip(&changes[1 - source]) {
        if line < from.start as f32 {
            break;
        }
        if line < from.end as f32 {
            let progress = (line - from.start as f32) / from.len() as f32;
            return to.start as f32 + progress * to.len() as f32;
        }
        shift = to.end as f32 - from.end as f32;
    }
    (line + shift).max(0.0)
}

pub(crate) fn worktree_decorations(
    changes: &[Vec<Range<usize>>; 2],
    split: bool,
    line_count: usize,
) -> Vec<EditorDecoration> {
    let mut decorations = decorate(&changes[1], true);
    let style = nsh_core::element::Style::from(
        nsh_core::element::StyleRefinement::default().bg(crate::design::del_fg()),
    );
    for (head, worktree) in changes[0].iter().zip(&changes[1]) {
        let block = ChangeBlock {
            head: head.clone(),
            worktree: worktree.clone(),
        };
        let marker = if split {
            if !worktree.is_empty() {
                continue;
            }
            let [_, worktree] = block.split_rows();
            worktree
        } else {
            block.unified_rows()
        };
        let Some(marker) = marker else { continue };
        let line = marker.before_line.min(line_count.saturating_sub(1));
        let column = if marker.before_line >= line_count {
            u32::MAX
        } else {
            0
        };
        let at = EditorPosition::new(line as u32, column);
        let mut gutter = EditorGutterMark::default();
        gutter.style = Some(style.clone());
        gutter.placement = EditorGutterPlacement::Before;
        let mut decoration = EditorDecoration::default();
        decoration.range = EditorRange::new(at, at);
        decoration.gutter = Some(gutter);
        decorations.push(decoration);
    }
    decorations
}

pub(crate) fn sync_diff_editors(
    split: Signal<bool>,
    editors: [ComponentRef<Editor>; 2],
    changes: Signal<[Vec<Range<usize>>; 2]>,
) {
    effect(move || {
        if !split.get() {
            return;
        }
        let editors = editors.clone();
        spawn(async move {
            // 发布版 Editor 可读取偏移量。只在两栏打开期间采样，只在偏移量变化时写回。
            let mut previous: Option<[f32; 2]> = None;
            let mut expected: Option<(usize, u8)> = None;
            let height = crate::ui::CODE_LINE;
            loop {
                timer(std::time::Duration::from_millis(32)).await;
                if split.try_get() != Some(true) {
                    break;
                }
                let (Some(left), Some(right)) =
                    (editors[0].api::<EditorApi>(), editors[1].api::<EditorApi>())
                else {
                    previous = None;
                    expected = None;
                    continue;
                };
                let pair = [left, right];
                let offsets = pair.each_ref().map(|editor| editor.scroll_offset());
                let now = offsets.map(|offset| offset.y.0);
                let Some(last) = previous.replace(now) else {
                    continue;
                };
                let mut moved = std::array::from_fn::<_, 2, _>(|i| (now[i] - last[i]).abs() > 0.5);
                if let Some((follower, remaining)) = expected.take() {
                    // 忽略跟随栏反馈，包括底部被夹紧后的实际位置。
                    if moved[follower] {
                        moved[follower] = false;
                    } else if remaining > 1 {
                        expected = Some((follower, remaining - 1));
                    }
                }
                let source = match moved {
                    [true, false] => 0,
                    [false, true] => 1,
                    _ => continue,
                };
                let follower = 1 - source;
                let mapped = if pair.iter().any(|editor| !editor.folds().is_empty()) {
                    let source_position = pair[source].visible_range().start;
                    let line = changes.with_untracked(|ranges| {
                        corresponding_line(source_position.line as f32, ranges, source)
                    });
                    let follower_position = EditorPosition::new(line.floor() as u32, 0);
                    let source_bounds = pair[source]
                        .range_bounds(EditorRange::new(source_position, source_position));
                    let follower_bounds = pair[follower]
                        .range_bounds(EditorRange::new(follower_position, follower_position));
                    let (Some(origin), Some(target)) =
                        (source_bounds.first(), follower_bounds.first())
                    else {
                        continue;
                    };
                    now[follower] + target.bounds.origin.y.0 - origin.bounds.origin.y.0
                        + line.fract() * height
                } else {
                    height
                        * changes.with_untracked(|ranges| {
                            corresponding_line(now[source] / height, ranges, source)
                        })
                }
                .max(0.0);
                if (mapped - now[follower]).abs() > 0.5 {
                    let mut target = offsets[follower];
                    target.y = px(mapped);
                    expected = Some((follower, 3));
                    pair[follower].set_scroll_offset(target);
                }
            }
        });
    });
}

const CONNECTOR_WIDTH: f32 = 24.0;

#[derive(Clone, Copy, PartialEq)]
struct ChangeConnector {
    head: [f32; 2],
    worktree: [f32; 2],
    color: Option<AdaptiveColor>,
}

impl ChangeConnector {
    fn visible(self, height: f32) -> bool {
        self.head[0].min(self.worktree[0]) < height && self.head[1].max(self.worktree[1]) >= 0.0
    }

    fn draw(self, painter: Painter) -> Painter {
        let middle = CONNECTOR_WIDTH / 2.0;
        let painter = if let Some(color) = self.color {
            painter.fill_color(if dark() { color.dark } else { color.light })
        } else {
            painter
        };
        painter
            .begin_path()
            .move_to(0.0, self.head[0])
            .bezier_curve_to(
                point(px(middle), px(self.head[0])),
                point(px(middle), px(self.worktree[0])),
                point(px(CONNECTOR_WIDTH), px(self.worktree[0])),
            )
            .line_to(CONNECTOR_WIDTH, self.worktree[1])
            .bezier_curve_to(
                point(px(middle), px(self.worktree[1])),
                point(px(middle), px(self.head[1])),
                point(px(0.0), px(self.head[1])),
            )
            .close_path()
            .fill()
    }
}

pub(crate) fn diff_connectors(
    editors: [ComponentRef<Editor>; 2],
    changes: Signal<[Vec<Range<usize>>; 2]>,
) -> impl IntoElement {
    let height = signal(Points::ZERO);
    let connectors = signal(Vec::<ChangeConnector>::new());
    spawn(async move {
        loop {
            timer(std::time::Duration::from_millis(32)).await;
            let Some(height) = height.try_get() else {
                break;
            };
            let [Some(head), Some(worktree)] =
                editors.each_ref().map(|editor| editor.api::<EditorApi>())
            else {
                continue;
            };
            if height == Points::ZERO {
                continue;
            }
            let top = |editor: &EditorApi, line: usize| {
                let position = EditorPosition::new(line as u32, 0);
                editor
                    .range_bounds(EditorRange::new(position, position))
                    .first()
                    .map(|bounds| bounds.bounds.origin.y.0)
            };
            let rows = changes.with_untracked(|ranges| {
                let head_visible = head.visible_range();
                let worktree_visible = worktree.visible_range();
                let first =
                    ranges[0]
                        .partition_point(|range| range.end < head_visible.start.line as usize)
                        .min(ranges[1].partition_point(|range| {
                            range.end < worktree_visible.start.line as usize
                        }));
                let last = ranges[0]
                    .partition_point(|range| range.start <= head_visible.end.line as usize + 1)
                    .max(ranges[1].partition_point(|range| {
                        range.start <= worktree_visible.end.line as usize + 1
                    }));
                (first..last)
                    .filter_map(|index| {
                        let bounds = |editor: &EditorApi, range: &Range<usize>| {
                            let start = top(editor, range.start)?;
                            let end = if range.is_empty() {
                                start + 1.0
                            } else {
                                top(editor, range.end - 1)? + crate::ui::CODE_LINE
                            };
                            Some([start, end])
                        };
                        let connector = ChangeConnector {
                            head: bounds(&head, &ranges[0][index])?,
                            worktree: bounds(&worktree, &ranges[1][index])?,
                            color: None,
                        };
                        connector.visible(height.0).then_some(connector)
                    })
                    .collect::<Vec<_>>()
            });
            if connectors.with_untracked(|current| *current != rows) {
                connectors.set(rows);
            }
        }
    });
    connector_canvas(height, move |_| connectors.get())
}

fn connector_canvas(
    height: Signal<Points>,
    connectors: impl Fn(f32) -> Vec<ChangeConnector> + 'static,
) -> impl IntoElement {
    canvas(move || {
        let painter = Painter::new()
            .begin_path()
            .rect(Bounds::new(
                point(px(0.0), px(0.0)),
                size(px(CONNECTOR_WIDTH), height.get()),
            ))
            .clip()
            .fill_style_from_view(nsh_core::SvgPaint::CurrentColor);
        connectors(height.get().0)
            .into_iter()
            .fold(painter, |painter, connector| connector.draw(painter))
    })
    .w(px(CONNECTOR_WIDTH))
    .h_full()
    .flex_shrink_0()
    .text_color(crate::design::line)
    .bg(crate::design::panel)
    .on_layout(move |bounds: &Bounds<Points>| {
        if height.get_untracked() != bounds.size.height {
            height.set(bounds.size.height);
        }
    })
}

#[cfg(target_os = "macos")]
fn projected_bounds(
    rows: &[(bool, u32, Points)],
    lines: &Range<usize>,
    other_len: usize,
    document_len: usize,
    height: f32,
) -> Option<[f32; 2]> {
    let first = rows.first()?;
    let last = rows.last()?;
    if first.0 || last.0 {
        return None;
    }
    let stride = crate::ui::CODE_LINE;
    let y_at = |index: usize| {
        let number = index.saturating_add(1);
        match rows.binary_search_by_key(&number, |row| row.1 as usize) {
            Ok(index) => rows[index].2.0,
            Err(0) => first.2.0 - stride * (first.1 as usize - number) as f32,
            Err(index) if index == rows.len() => {
                last.2.0 + stride * (number - last.1 as usize) as f32
            }
            Err(index) => rows[index].2.0,
        }
    };
    if lines.is_empty() {
        let spacing = if lines.start < document_len {
            other_len
        } else {
            0
        };
        let anchor = y_at(lines.start) - stride * spacing as f32;
        return Some([
            anchor.clamp(-stride, height),
            (anchor + 1.0).clamp(-stride, height),
        ]);
    }
    let start = y_at(lines.start);
    let end = y_at(lines.end - 1) + stride;
    Some([start.clamp(-stride, height), end.clamp(-stride, height)])
}

#[cfg(target_os = "macos")]
pub(crate) fn native_diff_connectors(
    head: Signal<Vec<(bool, u32, Points)>>,
    worktree: Signal<Vec<(bool, u32, Points)>>,
    changes: Signal<[Vec<Range<usize>>; 2]>,
    document_lengths: Memo<[usize; 2]>,
    bands: [Signal<Vec<super::projected_text::ChangeBand>>; 2],
) -> impl IntoElement {
    let height = signal(Points::ZERO);
    connector_canvas(height, move |height| {
        if height <= 0.0 {
            return Vec::new();
        }
        let [head_len, worktree_len] = document_lengths.get();
        let bands = bands.map(|bands| bands.get());
        head.with(|head| {
            worktree.with(|worktree| {
                changes.with(|ranges| {
                    let (Some(first), Some(last)) = (
                        head.first().zip(worktree.first()),
                        head.last().zip(worktree.last()),
                    ) else {
                        return Vec::new();
                    };
                    let before = ranges[0]
                        .partition_point(|range| range.end + 1 < first.0.1 as usize)
                        .min(ranges[1].partition_point(|range| range.end + 1 < first.1.1 as usize));
                    let after = ranges[0]
                        .partition_point(|range| range.start <= last.0.1 as usize)
                        .max(ranges[1].partition_point(|range| range.start <= last.1.1 as usize));
                    (before..after)
                        .filter_map(|index| {
                            let left = &ranges[0][index];
                            let right = &ranges[1][index];
                            let bounds = |side: usize, fallback| {
                                bands[side]
                                    .iter()
                                    .find(|(band_index, _, _, _)| *band_index == index)
                                    .map(|(_, _, top, bottom)| [*top, *bottom])
                                    .or(fallback)
                            };
                            let paired = !left.is_empty() && !right.is_empty();
                            let connector = ChangeConnector {
                                head: bounds(
                                    0,
                                    projected_bounds(head, left, right.len(), head_len, height),
                                )?,
                                worktree: bounds(
                                    1,
                                    projected_bounds(
                                        worktree,
                                        right,
                                        left.len(),
                                        worktree_len,
                                        height,
                                    ),
                                )?,
                                color: Some(super::projected_text::change_color(
                                    paired,
                                    !left.is_empty(),
                                )),
                            };
                            connector.visible(height).then_some(connector)
                        })
                        .collect()
                })
            })
        })
    })
}

/// Debounce edits, then publish a background result only for the latest input.
pub(crate) fn compute_alignment<
    I: Send + 'static,
    T: Default + PartialEq + Clone + Send + 'static,
>(
    inputs: impl Fn() -> I + 'static,
    calculate: impl Fn(I) -> T + Send + Sync + 'static,
) -> Signal<T> {
    let current = signal(T::default());
    let revision = Rc::new(Cell::new(0_u64));
    let calculate = std::sync::Arc::new(calculate);
    effect(move || {
        let input = inputs();
        let ticket = revision.get().wrapping_add(1);
        revision.set(ticket);
        let revision = Rc::clone(&revision);
        let calculate = calculate.clone();
        spawn(async move {
            timer(std::time::Duration::from_millis(60)).await;
            if revision.get() != ticket {
                return;
            }
            crate::shared::file_preview::load(
                move || calculate(input),
                move |result| {
                    if revision.get() == ticket {
                        current.try_set(result);
                    }
                },
            );
        });
    });
    current
}

pub(crate) fn decorate(ranges: &[Range<usize>], added: bool) -> Vec<EditorDecoration> {
    let color = if added {
        crate::design::add_bg()
    } else {
        crate::design::del_bg()
    };
    let style =
        nsh_core::element::Style::from(nsh_core::element::StyleRefinement::default().bg(color));
    ranges
        .iter()
        .flat_map(|range| range.clone())
        .map(|line| {
            let mut decoration = EditorDecoration::default();
            let at = EditorPosition::new(line as u32, 0);
            decoration.range = EditorRange::new(at, at);
            decoration.line_style = Some(style.clone());
            decoration
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn native_connector_anchors_in_reserved_space_and_handles_a_tail_insert() {
        let h = crate::ui::CODE_LINE;
        let rows = [(false, 1, px(0.0)), (false, 2, px(h * 3.0))];
        assert_eq!(
            projected_bounds(&rows, &(1..1), 2, 2, 100.0),
            Some([h, h + 1.0])
        );
        assert_eq!(
            projected_bounds(&rows, &(2..2), 2, 2, 100.0),
            Some([h * 4.0, h * 4.0 + 1.0])
        );
        assert_eq!(
            projected_bounds(&rows, &(1..2), 1, 2, 100.0),
            Some([h * 3.0, h * 4.0])
        );
    }

    #[component]
    fn ProjectedGutter() -> impl IntoElement {
        let changes = [vec![1..3, 6..8], vec![1..2, 5..5]];
        let gutter_marks = |split| {
            worktree_decorations(&changes, split, 5)
                .into_iter()
                .filter_map(|style| style.gutter.map(|mark| (style.range.start, mark.placement)))
                .collect::<Vec<_>>()
        };
        let eof = (
            EditorPosition::new(4, u32::MAX),
            EditorGutterPlacement::Before,
        );
        let unified = gutter_marks(false)
            == [
                (EditorPosition::new(1, 0), EditorGutterPlacement::Before),
                eof,
            ];
        let split = gutter_marks(true) == [eof];
        text(format!("Unified markers {unified}, Split markers {split}"))
    }

    #[test]
    fn unified_marks_old_rows_before_the_corresponding_worktree_line() {
        use nsh_core::element::Root;
        let mut app = nsh_testing::Headless::start(nsh_engine::EngineConfig::new(Root::of::<
            ProjectedGutter,
        >()))
        .unwrap();
        app.wait_for("text:Unified markers true, Split markers true")
            .unwrap();
    }

    #[component]
    fn ScrollingEditors() -> impl IntoElement {
        let head = (0..150)
            .map(|line| format!("line {line}\n"))
            .collect::<String>();
        let worktree = format!("added 1\nadded 2\n{head}");
        let left = component_ref::<Editor>();
        let right = component_ref::<Editor>();
        sync_diff_editors(
            signal(true),
            [left.clone(), right.clone()],
            signal(changed_lines(&head, &worktree)),
        );
        let report = signal(String::new());
        spawn(async move {
            timer(std::time::Duration::from_millis(120)).await;
            report.set("Ready".into());
        });
        let source = left.clone();
        let follower = right.clone();
        view()
            .size_full()
            .flex_col()
            .child(crate::ui::button::button(
                || "Scroll head".into(),
                crate::ui::button::ButtonVariant::Secondary,
                crate::ui::button::ButtonSize::Small,
                false,
                move || {
                    let source = source.api::<EditorApi>().unwrap();
                    let follower = follower.api::<EditorApi>().unwrap();
                    source.set_scroll_offset(point(px(0.0), px(40.0 * crate::ui::CODE_LINE)));
                    spawn(async move {
                        timer(std::time::Duration::from_millis(150)).await;
                        let lines = (follower.scroll_offset().y.0 / crate::ui::CODE_LINE).round();
                        report.set(format!("Worktree top row {lines}"));
                    });
                },
            ))
            .child(text(move || report.get()))
            .child(
                view()
                    .flex_row()
                    .flex_1()
                    .min_h_0()
                    .child(
                        view().flex_1().min_w_0().child(
                            crate::ui::text_input::code_view("a.txt".into(), head, "")
                                .component_ref(&left),
                        ),
                    )
                    .child(
                        view().flex_1().min_w_0().child(
                            crate::ui::text_input::code_view("a.txt".into(), worktree, "")
                                .component_ref(&right),
                        ),
                    ),
            )
    }

    #[test]
    fn split_editors_follow_corresponding_scroll_positions() {
        use nsh_core::element::Root;
        let mut app = nsh_testing::Headless::start(nsh_engine::EngineConfig::new(Root::of::<
            ScrollingEditors,
        >()))
        .unwrap();
        app.wait_for("text:Ready").unwrap();
        app.press("Scroll head").unwrap();
        app.wait_for("text:Worktree top row 42").unwrap();
    }

    #[test]
    fn reports_insertions_and_deletions_in_each_pane() {
        let [before, after] = changed_lines("a\nd\n", "a\nb\nc\nd\n");
        assert_eq!(before, vec![1..1]);
        assert_eq!(after, vec![1..3]);
        assert_eq!(changed_lines("a\nb", "a"), [vec![0..2], vec![0..1]]);
    }

    #[test]
    fn maps_scrolling_across_inserted_removed_and_replaced_lines() {
        let hunks = [vec![5..5, 10..14, 20..23], vec![5..8, 13..15, 21..21]];
        assert_eq!(corresponding_line(4.5, &hunks, 0), 4.5);
        assert_eq!(corresponding_line(5.0, &hunks, 0), 8.0);
        assert_eq!(corresponding_line(7.0, &hunks, 1), 5.0);
        assert_eq!(corresponding_line(12.0, &hunks, 0), 14.0);
        assert_eq!(corresponding_line(14.0, &hunks, 1), 12.0);
        assert_eq!(corresponding_line(21.5, &hunks, 0), 21.0);
        assert_eq!(corresponding_line(25.0, &hunks, 0), 23.0);
    }
}
