use std::cell::Cell;
use std::ops::Range;
use std::rc::Rc;

use imara_diff::{Algorithm, Diff, InternedInput};
use nsh_base::{EditorDecoration, EditorPosition, EditorRange};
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

    #[test]
    fn reports_insertions_and_deletions_in_each_pane() {
        let [before, after] = changed_lines("a\nd\n", "a\nb\nc\nd\n");
        assert_eq!(before, vec![1..1]);
        assert_eq!(after, vec![1..3]);
        assert_eq!(changed_lines("a\nb", "a"), [vec![0..2], vec![0..1]]);
    }
}
