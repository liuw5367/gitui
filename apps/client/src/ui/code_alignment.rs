use std::cell::Cell;
use std::ops::Range;
use std::rc::Rc;

use imara_diff::{Algorithm, Diff, InternedInput};
use nsh_base::{Editor, EditorApi, EditorDecoration, EditorPosition, EditorRange};
use nsh_core::prelude::*;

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

/// Debounce edits, then publish a background result only for the latest input.
pub(crate) fn compute_alignment<T: Default + PartialEq + Clone + Send + 'static>(
    inputs: impl Fn() -> Vec<String> + 'static,
    calculate: impl Fn(Vec<String>) -> T + Send + Sync + 'static,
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
