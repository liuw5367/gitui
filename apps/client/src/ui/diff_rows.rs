use std::ops::Range;

/// A change's coordinates in the unmodified source documents.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ChangeBlock {
    pub(crate) head: Range<usize>,
    pub(crate) worktree: Range<usize>,
}

/// Rows inserted by the display before a real document line. At the document
/// end, the anchor is one past the final line. These rows never enter the text.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct DisplayRows {
    pub(crate) before_line: usize,
    pub(crate) kind: RowKind,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum RowKind {
    Head(Range<usize>),
    Padding(usize),
}

impl ChangeBlock {
    pub(crate) fn split_rows(&self) -> [Option<DisplayRows>; 2] {
        let padding = |range: &Range<usize>, other: &Range<usize>| {
            (other.len() > range.len()).then(|| DisplayRows {
                before_line: range.end,
                kind: RowKind::Padding(other.len() - range.len()),
            })
        };
        [
            padding(&self.head, &self.worktree),
            padding(&self.worktree, &self.head),
        ]
    }

    pub(crate) fn unified_rows(&self) -> Option<DisplayRows> {
        (!self.head.is_empty()).then(|| DisplayRows {
            before_line: self.worktree.start,
            kind: RowKind::Head(self.head.clone()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_inserts_padding_only_in_the_shorter_side() {
        let replacement = ChangeBlock {
            head: 4..5,
            worktree: 4..7,
        };
        let [head, worktree] = replacement.split_rows();
        assert_eq!(
            head,
            Some(DisplayRows {
                before_line: 5,
                kind: RowKind::Padding(2)
            })
        );
        assert_eq!(worktree, None);
        let deletion = ChangeBlock {
            head: 9..12,
            worktree: 11..11,
        };
        assert_eq!(
            deletion.split_rows()[1],
            Some(DisplayRows {
                before_line: 11,
                kind: RowKind::Padding(3),
            })
        );
    }

    #[test]
    fn unified_keeps_deleted_and_replaced_head_lines_outside_worktree_coordinates() {
        let insertion = ChangeBlock {
            head: 0..0,
            worktree: 0..2,
        };
        let replacement = ChangeBlock {
            head: 4..6,
            worktree: 6..7,
        };
        let tail_deletion = ChangeBlock {
            head: 15..16,
            worktree: 16..16,
        };
        assert_eq!(insertion.unified_rows(), None);
        let old = replacement.unified_rows().unwrap();
        assert_eq!(old.before_line, 6);
        assert_eq!(old.kind, RowKind::Head(4..6));
        assert_eq!(
            tail_deletion.unified_rows(),
            Some(DisplayRows {
                before_line: 16,
                kind: RowKind::Head(15..16),
            })
        );
    }
}
