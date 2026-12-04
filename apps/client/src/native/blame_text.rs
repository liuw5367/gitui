//! The AppKit source editor used by the TSX blame page.

use crate::ui::projected_text;
use nsh_core::prelude::*;

#[derive(Clone, PartialEq, Props)]
pub struct BlameSourceProps {
    /// Full text for the selected revision.
    pub source: String,
    /// Repository relative path used to select syntax highlighting.
    pub path: String,
    /// Per-line short SHA and author shown in the native blame ruler.
    pub rows_json: String,
    /// Source line selected by a prior click, if any.
    pub selected_line: Option<u32>,
}

#[derive(Event)]
pub enum BlameSourceEvent {
    /// A source row was pressed.
    #[args(index)]
    LinePress(u32),
}

/// AppKit source view with syntax colors and the native blame ruler.
#[component]
pub fn BlameSource(props: BlameSourceProps, cx: Scope<BlameSourceEvent>) -> impl IntoElement {
    let selected_line = computed(move || props.selected_line);
    let rows = serde_json::from_str(&props.rows_json).unwrap_or_default();
    projected_text::blame_source(
        props.source,
        props.path,
        rows,
        selected_line,
        move |index| cx.emit(BlameSourceEvent::LinePress(index as u32)),
    )
}
