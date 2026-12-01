use std::cell::Cell;
use std::ops::Range;
use std::rc::Rc;

use nsh_base::{Editor, EditorApi, EditorDecoration, EditorElement, EditorPosition, EditorRange};
use nsh_core::prelude::*;

#[derive(Clone, Default, PartialEq)]
pub(crate) struct PaneAlignment {
    pub(crate) spacers: Vec<(usize, usize)>,
    pub(crate) changes: Vec<Range<usize>>,
}

pub(crate) fn align_pair(left: &str, right: &str) -> [PaneAlignment; 2] {
    let [mut left_pane, mut right_pane] = <[PaneAlignment; 2]>::default();
    for (left, right) in nsh_base::diff_line_changes(left, right) {
        match left.len().cmp(&right.len()) {
            std::cmp::Ordering::Less => {
                left_pane.spacers.push((left.end, right.len() - left.len()))
            }
            std::cmp::Ordering::Greater => right_pane
                .spacers
                .push((right.end, left.len() - right.len())),
            std::cmp::Ordering::Equal => {}
        }
        left_pane.changes.push(left);
        right_pane.changes.push(right);
    }
    let left_lines = left.split('\n').count();
    let right_lines = right.split('\n').count();
    let left_height = left_lines
        + left_pane
            .spacers
            .iter()
            .map(|&(_, rows)| rows)
            .sum::<usize>();
    let right_height = right_lines
        + right_pane
            .spacers
            .iter()
            .map(|&(_, rows)| rows)
            .sum::<usize>();
    if left_height < right_height {
        left_pane
            .spacers
            .push((left_lines, right_height - left_height));
    } else if right_height < left_height {
        right_pane
            .spacers
            .push((right_lines, left_height - right_height));
    }
    [left_pane, right_pane]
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

#[derive(Clone)]
pub(crate) struct AlignedScroll<const N: usize> {
    editors: [ComponentRef<Editor>; N],
    forwarded: Rc<Cell<[Option<Points>; N]>>,
}

impl<const N: usize> AlignedScroll<N> {
    pub(crate) fn new() -> Self {
        Self {
            editors: std::array::from_fn(|_| component_ref()),
            forwarded: Rc::new(Cell::new([None; N])),
        }
    }

    pub(crate) fn editor(&self, pane: usize) -> Option<Rc<EditorApi>> {
        self.editors[pane].api::<EditorApi>()
    }

    pub(crate) fn bind(&self, pane: usize, editor: EditorElement) -> EditorElement {
        let scroll = self.clone();
        editor
            .component_ref(&self.editors[pane])
            .on_vertical_scroll(move |offset: &Points| {
                let mut pending = scroll.forwarded.get();
                let expected = pending[pane].take();
                scroll.forwarded.set(pending);
                if expected.is_some_and(|expected| (expected - *offset).abs() < px(1.0)) {
                    return;
                }
                for follower in (0..N).filter(|index| *index != pane) {
                    if let Some(api) = scroll.editor(follower) {
                        let previous = api.scroll_offset();
                        if (previous.y - *offset).abs() >= px(1.0) {
                            pending[follower] = Some(*offset);
                            scroll.forwarded.set(pending);
                            api.set_scroll_offset(Point::new(previous.x, *offset));
                        }
                    }
                }
            })
    }
}

pub(crate) fn spacers(pane: &PaneAlignment) -> Vec<nsh_base::EditorSpacer> {
    pane.spacers
        .iter()
        .map(|&(line, rows)| nsh_base::EditorSpacer {
            line: line as u32,
            rows: rows as u32,
        })
        .collect()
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

    #[test]
    fn an_insertion_adds_visual_rows_before_the_next_matching_line() {
        let [left, right] = align_pair("a\nd\n", "a\nb\nc\nd\n");
        assert_eq!(left.spacers, vec![(1, 2)]);
        assert!(right.spacers.is_empty());
        assert_eq!(right.changes, vec![1..3]);
    }
}
