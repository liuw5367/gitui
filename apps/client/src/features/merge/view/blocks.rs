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
        let mut theirs_start = None;
        while let Some(&(_, (_, content))) = lines.peek() {
            if fence(content, b'<').is_some() {
                break;
            }
            let (_, (at, content)) = lines.next().unwrap();
            if fence(content, b'|') == Some(width) && theirs_start.is_none() {
                ours_end = Some(at);
            } else if fence(content, b'=') == Some(width)
                && content.trim_end_matches(['\r', '\n']).len() == width
                && theirs_start.is_none()
            {
                ours_end = ours_end.or(Some(at));
                theirs_start = Some(at + content.len());
            } else if fence(content, b'>') == Some(width) {
                if let (Some(ours_end), Some(theirs_start)) = (ours_end, theirs_start) {
                    blocks.push(Block {
                        start_line: line as u32,
                        range: start..at + content.len(),
                        ours: ours_start..ours_end,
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

#[cfg(test)]
mod tests {
    use super::*;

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
