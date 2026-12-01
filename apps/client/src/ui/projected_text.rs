//! AppKit text storage keeps only working-tree text. Removed rows are views
//! placed in the paragraph spacing reserved by the layout manager.

use std::{ops::Range, rc::Rc};

use nsh_core::prelude::*;
use nsh_platform_macos::{
    ComponentContext, Components, NativeComponent,
    objc2::{
        DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send,
        rc::Retained,
        runtime::{NSObjectProtocol, ProtocolObject},
    },
    objc2_app_kit::{
        NSAutoresizingMaskOptions, NSColor, NSFont, NSMutableParagraphStyle,
        NSParagraphStyleAttributeName, NSScrollView, NSTextDelegate, NSTextField,
        NSTextInputClient, NSTextView, NSTextViewDelegate, NSView,
    },
    objc2_foundation::{NSNotification, NSObject, NSPoint, NSRange, NSRect, NSSize, NSString},
};
use serde_json::{Value, json};

use super::{
    CODE, CODE_LINE,
    code_alignment::changed_lines,
    diff_rows::{ChangeBlock, RowKind},
};

const COMPONENT: &str = "gitui/projected-text";

struct RemovedRows {
    anchor: usize,
    text: Range<usize>,
}

fn removed_rows(before: &str, after: &str) -> Vec<RemovedRows> {
    let [head, worktree] = changed_lines(before, after);
    head.into_iter()
        .zip(worktree)
        .filter_map(|(head, worktree)| {
            let projected = ChangeBlock { head, worktree }.unified_rows()?;
            let RowKind::Head(text) = projected.kind else {
                return None;
            };
            Some(RemovedRows {
                anchor: projected.before_line,
                text,
            })
        })
        .collect()
}

fn utf16_paragraphs(text: &str) -> Vec<NSRange> {
    let mut start = 0;
    text.split_inclusive('\n')
        .map(|line| {
            let length = line.encode_utf16().count();
            let range = NSRange::new(start, length);
            start += length;
            range
        })
        .collect()
}

struct DelegateState {
    context: ComponentContext,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = DelegateState]
    struct TextEvents;

    unsafe impl NSObjectProtocol for TextEvents {}
    unsafe impl NSTextViewDelegate for TextEvents {}
    unsafe impl NSTextDelegate for TextEvents {
        #[unsafe(method(textDidChange:))]
        fn text_did_change(&self, notification: &NSNotification) {
            let Some(object) = notification.object() else {
                return;
            };
            let Ok(text) = object.downcast::<NSTextView>() else {
                return;
            };
            self.ivars()
                .context
                .emit("edit", json!(text.string().to_string()));
        }
    }
);

struct ProjectedText {
    scroll: Retained<NSScrollView>,
    editor: Retained<NSTextView>,
    labels: Vec<Retained<NSTextField>>,
    _events: Option<Retained<TextEvents>>,
    mtm: MainThreadMarker,
}

impl ProjectedText {
    fn new(context: Option<ComponentContext>, mtm: MainThreadMarker) -> Self {
        let scroll = NSScrollView::initWithFrame(NSScrollView::alloc(mtm), NSRect::default());
        scroll.setHasVerticalScroller(true);
        scroll.setHasHorizontalScroller(true);
        scroll.setAutohidesScrollers(true);
        let editor = NSTextView::initWithFrame(NSTextView::alloc(mtm), NSRect::default());
        editor.setRichText(false);
        editor.setAllowsUndo(true);
        editor.setAutomaticQuoteSubstitutionEnabled(false);
        editor.setAutomaticDashSubstitutionEnabled(false);
        editor.setAutomaticTextReplacementEnabled(false);
        editor.setFont(Some(&font()));
        editor.setVerticallyResizable(true);
        editor.setHorizontallyResizable(true);
        editor.setAutoresizingMask(NSAutoresizingMaskOptions::ViewWidthSizable);
        editor.setMaxSize(NSSize::new(f64::MAX, f64::MAX));
        if let Some(container) = unsafe { editor.textContainer() } {
            container.setWidthTracksTextView(false);
            container.setContainerSize(NSSize::new(f64::MAX, f64::MAX));
        }
        let events = context.map(|context| {
            let events = TextEvents::alloc(mtm).set_ivars(DelegateState { context });
            let events: Retained<TextEvents> = unsafe { msg_send![super(events), init] };
            editor.setDelegate(Some(ProtocolObject::from_ref(&*events)));
            events
        });
        scroll.setDocumentView(Some(&editor));
        Self {
            scroll,
            editor,
            labels: Vec::new(),
            _events: events,
            mtm,
        }
    }

    fn display(&mut self, before: &str, value: &str) {
        if self.editor.hasMarkedText() {
            return;
        }
        if self.editor.string().to_string() != value {
            self.editor.setString(&NSString::from_str(value));
        }
        let (Some(storage), Some(layout), Some(container)) = (unsafe {
            (
                self.editor.textStorage(),
                self.editor.layoutManager(),
                self.editor.textContainer(),
            )
        }) else {
            return;
        };
        for label in self.labels.drain(..) {
            label.removeFromSuperview();
        }
        let stride = f64::from(CODE_LINE);
        let rows = removed_rows(before, value);
        let paragraphs = utf16_paragraphs(value);
        let base_style = || {
            let style = NSMutableParagraphStyle::new();
            style.setMinimumLineHeight(stride);
            style.setMaximumLineHeight(stride);
            style
        };
        storage.beginEditing();
        // Both ranges come from the same text stored in NSTextStorage.
        unsafe {
            let all = NSRange::new(0, storage.length());
            if all.length != 0 {
                storage.addAttribute_value_range(NSParagraphStyleAttributeName, &base_style(), all);
            }
            for block in &rows {
                if let Some(range) = paragraphs.get(block.anchor) {
                    let style = base_style();
                    style.setParagraphSpacingBefore(stride * block.text.len() as f64);
                    storage.addAttribute_value_range(NSParagraphStyleAttributeName, &style, *range);
                }
            }
        }
        storage.endEditing();
        layout.ensureLayoutForTextContainer(&container);
        let origin = self.editor.textContainerOrigin();
        let source: Vec<_> = before.lines().collect();
        let mut bottom = 0.0_f64;
        for block in rows {
            let count = block.text.len();
            let top = if let Some(range) = paragraphs.get(block.anchor) {
                let glyph = layout.glyphIndexForCharacterAtIndex(range.location);
                let bounds = unsafe {
                    layout
                        .lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
                };
                origin.y + bounds.origin.y + bounds.size.height - stride * (count + 1) as f64
            } else {
                let used = layout.usedRectForTextContainer(&container);
                origin.y + used.origin.y + used.size.height
            };
            for (offset, line) in source
                .get(block.text)
                .unwrap_or_default()
                .iter()
                .enumerate()
            {
                let label = NSTextField::labelWithString(&NSString::from_str(line), self.mtm);
                label.setFont(Some(&font()));
                label.setTextColor(Some(&NSColor::systemRedColor()));
                label.setDrawsBackground(true);
                label.setBackgroundColor(Some(
                    &NSColor::systemRedColor().colorWithAlphaComponent(0.1),
                ));
                label.setSelectable(false);
                let y = top + stride * offset as f64;
                let width = self
                    .editor
                    .frame()
                    .size
                    .width
                    .max(self.scroll.contentSize().width);
                label.setFrame(NSRect::new(
                    NSPoint::new(origin.x, y),
                    NSSize::new(width, stride),
                ));
                self.editor.addSubview(&label);
                self.labels.push(label);
                bottom = bottom.max(y + stride);
            }
        }
        self.editor.setMinSize(NSSize::new(0.0, bottom));
        let frame = self.editor.frame();
        if bottom > frame.size.height {
            self.editor
                .setFrameSize(NSSize::new(frame.size.width, bottom));
        }
    }
}

fn font() -> Retained<NSFont> {
    NSFont::monospacedSystemFontOfSize_weight(f64::from(CODE), 0.0)
}

impl NativeComponent for ProjectedText {
    fn view(&self) -> Retained<NSView> {
        Retained::into_super(self.scroll.clone())
    }

    fn set_prop(&mut self, name: &str, value: Option<&Value>) {
        if name == "document" {
            if let Some(value) = value {
                let before = value["head"].as_str().unwrap_or_default();
                let after = value["worktree"].as_str().unwrap_or_default();
                self.editor
                    .setEditable(!value["busy"].as_bool().unwrap_or(false));
                self.display(before, after);
            }
        }
    }
}

pub(crate) fn register(components: &Components) {
    components.register(
        COMPONENT,
        Rc::new(|context| {
            Box::new(ProjectedText::new(
                Some(context),
                MainThreadMarker::new().expect("AppKit main thread"),
            ))
        }),
    );
}

pub(crate) fn editor(
    head: String,
    get: impl Fn() -> String + 'static,
    busy: impl Fn() -> bool + 'static,
    edit: impl Fn(&str) + 'static,
) -> impl IntoElement {
    native(COMPONENT)
        .size_full()
        .prop(
            "document",
            move || json!({"head": head, "worktree": get(), "busy": busy()}),
        )
        .on_native_event(move |event: &nsh_core::element::NativeEvent| {
            if event.name.as_ref() == "edit" {
                if let Some(text) = event.data.as_str() {
                    edit(text);
                }
            }
        })
}

#[cfg(debug_assertions)]
pub(crate) fn verify_on_main_thread() {
    let mtm = MainThreadMarker::new().expect("AppKit test must be on the main thread");
    let mut text = ProjectedText::new(None, mtm);
    let before = "context before\nold line one\nold line two\ncontext after\n";
    let after = "context before\nnew line\ncontext after\n";
    text.display(before, after);
    assert_eq!(text.editor.string().to_string(), after);
    assert_eq!(text.labels.len(), 2);
    assert_eq!(text.labels[0].stringValue().to_string(), "old line one");
    let (layout, container) = unsafe {
        (
            text.editor.layoutManager().unwrap(),
            text.editor.textContainer().unwrap(),
        )
    };
    layout.ensureLayoutForTextContainer(&container);
    let row_frame = |character| {
        let glyph = layout.glyphIndexForCharacterAtIndex(character);
        unsafe {
            layout.lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
        }
    };
    let previous = row_frame(0);
    let current = row_frame("context before\n".encode_utf16().count());
    let origin = text.editor.textContainerOrigin().y;
    assert!(
        text.labels[0].frame().origin.y >= origin + previous.origin.y + previous.size.height - 0.5
    );
    assert!(
        text.labels[1].frame().origin.y + text.labels[1].frame().size.height
            <= origin + current.origin.y + current.size.height - f64::from(CODE_LINE) + 0.5
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_offsets_keep_worktree_text_and_old_rows_separate() {
        assert_eq!(
            utf16_paragraphs("🙂\na"),
            [NSRange::new(0, 3), NSRange::new(3, 1)]
        );
        let rows = removed_rows("old\nkeep\ntail\n", "new\nkeep\n");
        assert_eq!(rows.len(), 2);
        assert_eq!((rows[0].anchor, rows[0].text.clone()), (0, 0..1));
        assert_eq!((rows[1].anchor, rows[1].text.clone()), (2, 2..3));
    }
}
