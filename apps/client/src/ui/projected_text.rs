//! AppKit text storage keeps only working-tree text. Removed rows are views
//! placed in the paragraph spacing reserved by the layout manager.

use std::rc::Rc;

use nsh_core::prelude::*;
use nsh_platform_macos::{
    ComponentContext, Components, NativeComponent,
    objc2::{
        AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send,
        rc::Retained,
        runtime::{NSObjectProtocol, ProtocolObject},
        sel,
    },
    objc2_app_kit::{
        NSAutoresizingMaskOptions, NSBackgroundColorAttributeName, NSButton, NSColor, NSFont,
        NSMutableParagraphStyle, NSParagraphStyleAttributeName, NSScrollView, NSTextDelegate,
        NSTextField, NSTextInputClient, NSTextView, NSTextViewDelegate, NSView,
    },
    objc2_foundation::{
        NSMutableAttributedString, NSNotification, NSObject, NSPoint, NSRange, NSRect, NSSize,
        NSString, NSUndoManager,
    },
};
use serde_json::{Value, json};

mod blame_ruler;
use blame_ruler::BlameRuler;

use super::{
    CODE, CODE_LINE,
    code_alignment::visible_changed_lines,
    diff_rows::{ChangeBlock, DisplayRows, RowKind},
};

const COMPONENT: &str = "gitui/projected-text";
const MERGE_COMPONENT: &str = "gitui/merge-text";

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Projection {
    Unified,
    SplitHead,
    SplitWorktree,
}

fn projected_rows(
    changes: &[Vec<std::ops::Range<usize>>; 2],
    projection: Projection,
) -> Vec<DisplayRows> {
    changes[0]
        .iter()
        .cloned()
        .zip(changes[1].iter().cloned())
        .filter_map(|(head, worktree)| {
            let block = ChangeBlock { head, worktree };
            match projection {
                Projection::Unified => block.unified_rows(),
                Projection::SplitHead => block.split_rows()[0].take(),
                Projection::SplitWorktree => block.split_rows()[1].take(),
            }
        })
        .collect()
}

fn changed_words(before: &str, after: &str) -> [Vec<NSRange>; 2] {
    use imara_diff::{Algorithm, Diff, InternedInput};
    fn words(line: &str) -> Vec<&str> {
        let mut starts = Vec::new();
        let mut previous = None;
        for (offset, ch) in line.char_indices() {
            let kind = if ch.is_alphanumeric() || ch == '_' {
                0
            } else if ch.is_whitespace() {
                1
            } else {
                2
            };
            if previous != Some(kind) || kind == 2 {
                starts.push(offset);
            }
            previous = Some(kind);
        }
        starts.push(line.len());
        starts
            .windows(2)
            .map(|range| &line[range[0]..range[1]])
            .collect()
    }

    // 单行过长时保留整行着色，避免在 AppKit 布局线程比较大段压缩文本。
    if before.len().max(after.len()) > 4096 {
        return Default::default();
    }
    let words = [words(before), words(after)];
    let offsets = words.each_ref().map(|tokens| {
        let mut offsets = Vec::with_capacity(tokens.len() + 1);
        offsets.push(0);
        for token in tokens {
            offsets.push(offsets.last().copied().unwrap_or(0) + token.encode_utf16().count());
        }
        offsets
    });
    let mut input = InternedInput::default();
    input.update_before(words[0].iter().copied());
    input.update_after(words[1].iter().copied());
    let diff = Diff::compute(Algorithm::Myers, &input);
    let mut result = [Vec::new(), Vec::new()];
    for hunk in diff.hunks() {
        for (side, range) in [hunk.before, hunk.after].into_iter().enumerate() {
            if !range.is_empty() {
                let start = offsets[side][range.start as usize];
                let end = offsets[side][range.end as usize];
                result[side].push(NSRange::new(start, end - start));
            }
        }
    }
    result
}

fn syntax_foreground(
    text: &str,
    path: &str,
    dark: bool,
) -> Vec<(NSRange, syntect::highlighting::Color)> {
    use std::sync::LazyLock;
    use syntect::{easy::HighlightLines, highlighting::ThemeSet};
    static SYNTAXES: LazyLock<syntect::parsing::SyntaxSet> =
        LazyLock::new(two_face::syntax::extra_newlines);
    static THEMES: LazyLock<ThemeSet> = LazyLock::new(ThemeSet::load_defaults);
    if text.is_empty() || path.is_empty() || text.len() > 64 * 1024 {
        return Vec::new();
    }
    let file = std::path::Path::new(path);
    let extension = file.extension().and_then(|value| value.to_str());
    let Some(syntax) = extension
        .and_then(|ext| SYNTAXES.find_syntax_by_extension(ext))
        .or_else(|| SYNTAXES.find_syntax_by_token(file.file_name()?.to_str()?))
    else {
        return Vec::new();
    };
    let theme = &THEMES.themes[if dark {
        "base16-ocean.dark"
    } else {
        "InspiredGitHub"
    }];
    let mut highlighter = HighlightLines::new(syntax, theme);
    let mut offset = 0;
    let mut spans = Vec::new();
    for line in text.split_inclusive('\n') {
        let Ok(parts) = highlighter.highlight_line(line, &SYNTAXES) else {
            break;
        };
        for (style, part) in parts {
            let length = part.encode_utf16().count();
            if length > 0 && Some(style.foreground) != theme.settings.foreground {
                spans.push((NSRange::new(offset, length), style.foreground));
            }
            offset += length;
        }
    }
    spans
}

fn syntax_color(color: syntect::highlighting::Color) -> Retained<NSColor> {
    let channel = |value| f64::from(value) / 255.0;
    NSColor::colorWithSRGBRed_green_blue_alpha(
        channel(color.r),
        channel(color.g),
        channel(color.b),
        1.0,
    )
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

fn wrapped_line_heights(text: &str, width: f64, mtm: MainThreadMarker) -> Vec<f64> {
    let view = NSTextView::initWithFrame(
        NSTextView::alloc(mtm),
        NSRect::new(NSPoint::ZERO, NSSize::new(width, 100.0)),
    );
    view.setFont(Some(&font()));
    view.setString(&NSString::from_str(text));
    let (Some(storage), Some(layout), Some(container)) = (unsafe {
        (
            view.textStorage(),
            view.layoutManager(),
            view.textContainer(),
        )
    }) else {
        return Vec::new();
    };
    container.setWidthTracksTextView(false);
    container.setContainerSize(NSSize::new(width, f64::MAX));
    let stride = f64::from(CODE_LINE);
    let style = NSMutableParagraphStyle::new();
    style.setMinimumLineHeight(stride);
    style.setMaximumLineHeight(stride);
    if storage.length() != 0 {
        unsafe {
            storage.addAttribute_value_range(
                NSParagraphStyleAttributeName,
                &style,
                NSRange::new(0, storage.length()),
            );
        }
    }
    layout.ensureLayoutForTextContainer(&container);
    let mut tops: Vec<_> = utf16_paragraphs(text)
        .into_iter()
        .map(|range| {
            let glyph = layout.glyphIndexForCharacterAtIndex(range.location);
            unsafe {
                layout.lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
            }
            .origin
            .y
        })
        .collect();
    let used = layout.usedRectForTextContainer(&container);
    let extra = layout.extraLineFragmentRect();
    tops.push(if extra.size.height > 0.0 {
        extra.origin.y
    } else {
        used.origin.y + used.size.height
    });
    tops.windows(2)
        .map(|span| (span[1] - span[0]).max(stride))
        .collect()
}

fn unchanged_folds(
    lengths: [usize; 2],
    changes: &[Vec<std::ops::Range<usize>>; 2],
    side: usize,
    expanded: &[usize],
) -> Vec<(usize, std::ops::Range<usize>)> {
    if changes[0].is_empty() {
        return Vec::new();
    }
    const CONTEXT: usize = 3;
    let mut previous = [0, 0];
    let mut folds = Vec::new();
    for (index, (old, new)) in changes[0]
        .iter()
        .cloned()
        .zip(changes[1].iter().cloned())
        .chain(std::iter::once((
            lengths[0]..lengths[0],
            lengths[1]..lengths[1],
        )))
        .enumerate()
    {
        let ranges = [old, new];
        let start = previous[side] + CONTEXT;
        let end = ranges[side].start.saturating_sub(CONTEXT);
        if end > start + 1 && !expanded.contains(&index) {
            folds.push((index, start..end));
        }
        previous = ranges.map(|range| range.end);
    }
    folds
}

fn split_wrap_padding(
    heights: [&[f64]; 2],
    changes: &[Vec<std::ops::Range<usize>>; 2],
    side: usize,
) -> Vec<(usize, f64)> {
    let mut padding = std::collections::BTreeMap::new();
    let mut start = [0, 0];
    let totals = heights.map(<[f64]>::len);
    for (old, new) in changes[0]
        .iter()
        .cloned()
        .zip(changes[1].iter().cloned())
        .chain(std::iter::once((
            totals[0]..totals[0],
            totals[1]..totals[1],
        )))
    {
        let ranges = [old, new];
        let unchanged = (ranges[0].start - start[0]).min(ranges[1].start - start[1]);
        for offset in 0..unchanged {
            let line = start[side] + offset;
            let delta = heights[1 - side][start[1 - side] + offset] - heights[side][line];
            if delta > 0.5 {
                *padding.entry(line + 1).or_insert(0.0) += delta;
            }
        }
        let spans = [0, 1].map(|index| {
            heights[index]
                .get(ranges[index].clone())
                .unwrap_or_default()
                .iter()
                .sum::<f64>()
        });
        let delta = spans[1 - side] - spans[side];
        if delta > 0.5 {
            *padding.entry(ranges[side].end).or_insert(0.0) += delta;
        }
        start = ranges.map(|range| range.end);
    }
    padding.into_iter().collect()
}

struct DelegateState {
    context: ComponentContext,
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = DelegateState]
    struct TextEvents;

    impl TextEvents {
        #[unsafe(method(expandContext:))]
        fn expand_context(&self, button: &NSButton) {
            self.ivars().context.emit("expandContext", json!(button.tag()));
        }

        #[unsafe(method(copyOldLine:))]
        fn copy_old_line(&self, item: &NSObject) {
            let value: Option<Retained<NSString>> = unsafe { msg_send![item, representedObject] };
            if let Some(value) = value {
                self.ivars().context.emit("copyOldLine", json!(value.to_string()));
            }
        }
    }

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

define_class!(
    #[unsafe(super(NSTextView))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Retained<NSUndoManager>]
    struct MergeTextView;

    impl MergeTextView {
        #[unsafe(method_id(undoManager))]
        fn undo_manager(&self) -> Retained<NSUndoManager> {
            self.ivars().clone()
        }
    }

    unsafe impl NSObjectProtocol for MergeTextView {}
);

impl MergeTextView {
    fn new(mtm: MainThreadMarker) -> Retained<NSTextView> {
        let allocated = Self::alloc(mtm).set_ivars(NSUndoManager::new(mtm));
        let view: Retained<Self> =
            unsafe { msg_send![super(allocated), initWithFrame: NSRect::default()] };
        Retained::into_super(view)
    }
}

struct WrappedLines {
    text: String,
    width: f64,
    heights: Vec<f64>,
}

// 上下边界以原生排版坐标为准，包含软换行后的最后一个片段。
pub(crate) type ChangeBand = (usize, bool, f32, f32);
pub(crate) type HunkSpan = (usize, f32, f32);

pub(crate) fn change_color(paired: bool, head: bool) -> AdaptiveColor {
    if paired {
        crate::design::accent_soft()
    } else if head {
        crate::design::del_bg()
    } else {
        crate::design::add_bg()
    }
}

struct ProjectedText {
    scroll: Retained<NSScrollView>,
    editor: Retained<NSTextView>,
    blame_ruler: Option<Retained<BlameRuler>>,
    blame_selected: Option<usize>,
    labels: Vec<Retained<NSTextField>>,
    old_numbers: Vec<u32>,
    reported_numbers: Option<Value>,
    split_changes: Vec<(usize, std::ops::Range<usize>, bool)>,
    reported_bands: Vec<ChangeBand>,
    hunk_ranges: Vec<(usize, std::ops::Range<usize>)>,
    reported_hunk_spans: Vec<HunkSpan>,
    split_colors: Option<[[f32; 4]; 3]>,
    merge_padding: Vec<(usize, usize)>,
    merge_bands: Vec<(std::ops::Range<usize>, usize)>,
    paragraphs: Vec<NSRange>,
    final_line: bool,
    show_whitespace: bool,
    soft_wrap: bool,
    wrapped_old_lines: Option<String>,
    old_line_width: f64,
    split_widths: [f64; 2],
    wrapped_lines: [Option<WrappedLines>; 2],
    reported_width: Option<f64>,
    ignore_whitespace: bool,
    copy_old_line_title: String,
    syntax_path: String,
    syntax_dark: bool,
    fold_context: bool,
    expanded_folds: Vec<usize>,
    folded_ranges: Vec<(usize, std::ops::Range<usize>)>,
    fold_buttons: Vec<Retained<NSButton>>,
    fold_title: String,
    requested_lines: Vec<u64>,
    last_hunk_rows: Option<Value>,
    reported_scroll: Option<f64>,
    _events: Option<Retained<TextEvents>>,
    mtm: MainThreadMarker,
}

impl ProjectedText {
    fn new(context: Option<ComponentContext>, mtm: MainThreadMarker) -> Self {
        Self::new_document(context, mtm, false)
    }

    fn new_document(context: Option<ComponentContext>, mtm: MainThreadMarker, merge: bool) -> Self {
        let scroll = NSScrollView::initWithFrame(NSScrollView::alloc(mtm), NSRect::default());
        scroll.setHasVerticalScroller(true);
        scroll.setHasHorizontalScroller(true);
        scroll.setAutohidesScrollers(true);
        let editor = if merge {
            MergeTextView::new(mtm)
        } else {
            NSTextView::initWithFrame(NSTextView::alloc(mtm), NSRect::default())
        };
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
            blame_ruler: None,
            blame_selected: None,
            labels: Vec::new(),
            old_numbers: Vec::new(),
            reported_numbers: None,
            split_changes: Vec::new(),
            reported_bands: Vec::new(),
            hunk_ranges: Vec::new(),
            reported_hunk_spans: Vec::new(),
            split_colors: None,
            merge_padding: Vec::new(),
            merge_bands: Vec::new(),
            paragraphs: Vec::new(),
            final_line: true,
            show_whitespace: false,
            soft_wrap: false,
            wrapped_old_lines: None,
            old_line_width: 0.0,
            split_widths: [0.0; 2],
            wrapped_lines: [None, None],
            reported_width: None,
            ignore_whitespace: false,
            copy_old_line_title: String::new(),
            syntax_path: String::new(),
            syntax_dark: false,
            fold_context: false,
            expanded_folds: Vec::new(),
            folded_ranges: Vec::new(),
            fold_buttons: Vec::new(),
            fold_title: String::new(),
            requested_lines: Vec::new(),
            last_hunk_rows: None,
            reported_scroll: None,
            _events: events,
            mtm,
        }
    }

    fn highlight_blame_line(&self, line: Option<usize>, selected: bool) {
        let Some(range) = line
            .and_then(|line| line.checked_sub(1))
            .and_then(|line| self.paragraphs.get(line))
        else {
            return;
        };
        if let Some(layout) = unsafe { self.editor.layoutManager() } {
            unsafe {
                if selected {
                    layout.addTemporaryAttribute_value_forCharacterRange(
                        NSBackgroundColorAttributeName,
                        &NSColor::selectedTextBackgroundColor(),
                        *range,
                    );
                } else {
                    layout.removeTemporaryAttribute_forCharacterRange(
                        NSBackgroundColorAttributeName,
                        *range,
                    );
                }
            }
        }
    }

    fn clip(&self) -> Retained<NSView> {
        // NSClipView inherits NSView; only its bounds are needed here.
        unsafe { msg_send![&*self.scroll, contentView] }
    }

    fn visible_hunk_rows(&self, lines: &[u64]) -> Vec<(usize, f64)> {
        self.visible_rows(lines.len(), |index| lines[index])
    }

    fn visible_rows(&self, count: usize, line_at: impl Fn(usize) -> u64) -> Vec<(usize, f64)> {
        let Some(layout) = (unsafe { self.editor.layoutManager() }) else {
            return Vec::new();
        };
        let Some(container) = (unsafe { self.editor.textContainer() }) else {
            return Vec::new();
        };
        layout.ensureLayoutForTextContainer(&container);
        let viewport = self.clip().bounds();
        let origin = self.editor.textContainerOrigin().y;
        let stride = f64::from(CODE_LINE);
        let top = |line: u64| {
            if let Some(paragraph) = self.paragraphs.get(line as usize) {
                let glyph = layout.glyphIndexForCharacterAtIndex(paragraph.location);
                let frame = unsafe {
                    layout
                        .lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
                };
                origin + frame.origin.y + (frame.size.height - stride).max(0.0)
            } else {
                let frame = layout.extraLineFragmentRect();
                if frame.size.height > 0.0 {
                    origin + frame.origin.y
                } else {
                    let used = layout.usedRectForTextContainer(&container);
                    origin + used.origin.y + (used.size.height - stride).max(0.0)
                }
            }
        };
        let boundary = |before: &dyn Fn(f64) -> bool| {
            let (mut lo, mut hi) = (0, count);
            while lo < hi {
                let mid = lo + (hi - lo) / 2;
                if before(top(line_at(mid))) {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            lo
        };
        let first = boundary(&|y| y + stride <= viewport.origin.y);
        let last = boundary(&|y| y < viewport.origin.y + viewport.size.height);
        (first..last)
            .map(|index| (index, top(line_at(index)) - viewport.origin.y))
            .collect()
    }

    fn change_bands(&self) -> Vec<ChangeBand> {
        self.visible_spans(self.split_changes.len(), |index| {
            &self.split_changes[index].1
        })
        .into_iter()
        .map(|(index, top, bottom)| {
            let (hunk, _, paired) = &self.split_changes[index];
            (*hunk, *paired, top, bottom)
        })
        .collect()
    }

    fn hunk_spans(&self) -> Vec<HunkSpan> {
        self.visible_spans(self.hunk_ranges.len(), |index| &self.hunk_ranges[index].1)
            .into_iter()
            .map(|(index, top, bottom)| (self.hunk_ranges[index].0, top, bottom))
            .collect()
    }

    fn visible_spans<'a>(
        &self,
        count: usize,
        range_at: impl Fn(usize) -> &'a std::ops::Range<usize>,
    ) -> Vec<HunkSpan> {
        let Some(layout) = (unsafe { self.editor.layoutManager() }) else {
            return Vec::new();
        };
        let Some(container) = (unsafe { self.editor.textContainer() }) else {
            return Vec::new();
        };
        layout.ensureLayoutForTextContainer(&container);
        let viewport = self.clip().bounds();
        let origin = self.editor.textContainerOrigin().y - viewport.origin.y;
        let fragment = |character| {
            let glyph = layout.glyphIndexForCharacterAtIndex(character);
            unsafe {
                layout.lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
            }
        };
        let bottom = |range: &std::ops::Range<usize>| {
            let last = self.paragraphs.get(range.end - 1)?;
            let frame = fragment(last.location + last.length - 1);
            Some(origin + frame.origin.y + frame.size.height)
        };
        let mut first_visible = 0;
        let mut end = count;
        while first_visible < end {
            let middle = first_visible + (end - first_visible) / 2;
            if bottom(range_at(middle)).is_some_and(|bottom| bottom <= 0.0) {
                first_visible = middle + 1;
            } else {
                end = middle;
            }
        }
        (first_visible..count)
            .map_while(|index| {
                let range = range_at(index);
                let first = self.paragraphs.get(range.start)?;
                let start = fragment(first.location);
                let top =
                    origin + start.origin.y + (start.size.height - f64::from(CODE_LINE)).max(0.0);
                if top >= viewport.size.height {
                    return None;
                }
                Some((index, top as f32, bottom(range)? as f32))
            })
            .collect()
    }

    fn line_numbers(&self) -> Vec<(bool, u32, f64)> {
        let viewport = self.clip().bounds();
        let length = self.paragraphs.len();
        let mut rows: Vec<_> = self
            .visible_rows(length + usize::from(self.final_line), |index| index as u64)
            .into_iter()
            .filter(|(index, _)| {
                !self
                    .folded_ranges
                    .iter()
                    .any(|(_, range)| range.contains(index))
            })
            .map(|(index, y)| (false, index as u32 + 1, y))
            .collect();
        rows.extend(
            self.old_numbers
                .iter()
                .zip(&self.labels)
                .filter_map(|(&number, label)| {
                    let frame = label.frame();
                    let y = frame.origin.y - viewport.origin.y;
                    (y + frame.size.height > 0.0 && y < viewport.size.height)
                        .then_some((true, number, y))
                }),
        );
        rows
    }

    fn set_soft_wrap(&mut self, wrap: bool) {
        if self.soft_wrap == wrap {
            return;
        }
        let Some(container) = (unsafe { self.editor.textContainer() }) else {
            return;
        };
        self.soft_wrap = wrap;
        self.scroll.setHasHorizontalScroller(!wrap);
        self.editor.setHorizontallyResizable(!wrap);
        container.setWidthTracksTextView(wrap);
        if wrap {
            let width = self.scroll.contentSize().width.max(1.0);
            self.editor
                .setFrameSize(NSSize::new(width, self.editor.frame().size.height));
            container.setContainerSize(NSSize::new(width, f64::MAX));
            let clip = self.clip();
            let origin = NSPoint::new(0.0, clip.bounds().origin.y);
            // The scroll view's content view is an NSClipView.
            unsafe {
                let _: () = msg_send![&*clip, scrollToPoint: origin];
                let _: () = msg_send![&*self.scroll, reflectScrolledClipView: &*clip];
            }
        } else {
            container.setContainerSize(NSSize::new(f64::MAX, f64::MAX));
        }
    }

    fn display(&mut self, before: &str, after: &str, projection: Projection) {
        if self.editor.hasMarkedText() {
            return;
        }
        let value = if projection == Projection::SplitHead {
            before
        } else {
            after
        };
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
        layout.setShowsInvisibleCharacters(self.show_whitespace);
        for button in self.fold_buttons.drain(..) {
            button.removeFromSuperview();
        }
        self.old_numbers.clear();
        for label in self.labels.drain(..) {
            label.removeFromSuperview();
        }
        let stride = f64::from(CODE_LINE);
        let changes = visible_changed_lines(before, after, self.ignore_whitespace);
        let rows = projected_rows(&changes, projection);
        let source: Vec<_> = before.lines().collect();
        let label_width = if self.soft_wrap {
            self.scroll.contentSize().width.max(1.0)
        } else {
            self.editor
                .frame()
                .size
                .width
                .max(self.scroll.contentSize().width)
        };
        self.old_line_width = label_width;
        let mut blocks: Vec<_> = rows
            .into_iter()
            .map(|block| {
                let labels = match &block.kind {
                    RowKind::Head(lines) => lines
                        .clone()
                        .filter_map(|index| {
                            let line = source.get(index)?;
                            let display = if self.show_whitespace {
                                line.replace(' ', "·").replace('\t', "⇥")
                            } else {
                                line.to_string()
                            };
                            let display = NSString::from_str(&display);
                            let (label, height) = if self.soft_wrap {
                                let label =
                                    NSTextField::wrappingLabelWithString(&display, self.mtm);
                                label.setFont(Some(&font()));
                                // NSTextField owns the NSCell used to lay out its wrapped label.
                                let cell: Option<Retained<NSObject>> =
                                    unsafe { msg_send![&*label, cell] };
                                let bounds =
                                    NSRect::new(NSPoint::ZERO, NSSize::new(label_width, f64::MAX));
                                let measured: NSSize = cell
                                    .map_or(NSSize::new(label_width, stride), |cell| unsafe {
                                        msg_send![&*cell, cellSizeForBounds: bounds]
                                    });
                                (label, measured.height.ceil().max(stride))
                            } else {
                                (NSTextField::labelWithString(&display, self.mtm), stride)
                            };
                            Some((index, label, height))
                        })
                        .collect::<Vec<_>>(),
                    RowKind::Padding(_) => Vec::new(),
                };
                let height = match block.kind {
                    RowKind::Head(_) => labels.iter().map(|(_, _, height)| height).sum(),
                    RowKind::Padding(count) => stride * count as f64,
                };
                (block.before_line, height, labels)
            })
            .collect();
        if self.soft_wrap
            && projection != Projection::Unified
            && self.split_widths.iter().all(|width| *width > 1.0)
        {
            let heights = self
                .wrapped_lines
                .each_mut()
                .into_iter()
                .zip([before, after].into_iter().zip(self.split_widths))
                .map(|(cached, (text, width))| {
                    if !cached
                        .as_ref()
                        .is_some_and(|entry| entry.width == width && entry.text == text)
                    {
                        *cached = Some(WrappedLines {
                            text: text.to_string(),
                            width,
                            heights: wrapped_line_heights(text, width, self.mtm),
                        });
                    }
                    cached.as_ref().unwrap().heights.as_slice()
                })
                .collect::<Vec<_>>();
            let side = usize::from(projection != Projection::SplitHead);
            blocks = split_wrap_padding([heights[0], heights[1]], &changes, side)
                .into_iter()
                .map(|(line, height)| (line, height, Vec::new()))
                .collect();
        }
        blocks.extend(
            self.merge_padding
                .iter()
                .map(|&(line, rows)| (line, stride * rows as f64, Vec::new())),
        );
        self.paragraphs = utf16_paragraphs(value);
        self.final_line = value.is_empty() || value.ends_with('\n');
        self.folded_ranges = if self.fold_context {
            unchanged_folds(
                [source.len(), after.lines().count()],
                &changes,
                usize::from(projection != Projection::SplitHead),
                &self.expanded_folds,
            )
        } else {
            Vec::new()
        };
        blocks.retain(|(line, _, _)| {
            !self
                .folded_ranges
                .iter()
                .any(|(_, range)| *line > range.start && *line <= range.end)
        });
        let paragraphs = &self.paragraphs;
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
            for (line, height, _) in &blocks {
                if let Some(range) = paragraphs.get(*line) {
                    let style = base_style();
                    style.setParagraphSpacingBefore(*height);
                    storage.addAttribute_value_range(NSParagraphStyleAttributeName, &style, *range);
                }
            }
        }
        unsafe {
            for (_, fold) in &self.folded_ranges {
                let style = NSMutableParagraphStyle::new();
                style.setMinimumLineHeight(0.01);
                style.setMaximumLineHeight(0.01);
                let first = paragraphs[fold.start];
                let last = paragraphs[fold.end - 1];
                let range =
                    NSRange::new(first.location, last.location + last.length - first.location);
                storage.addAttribute_value_range(NSParagraphStyleAttributeName, &style, range);
                let padding = blocks
                    .iter()
                    .filter(|(line, _, _)| *line == fold.start)
                    .map(|(_, height, _)| *height)
                    .sum::<f64>();
                let divider_style = NSMutableParagraphStyle::new();
                divider_style.setMinimumLineHeight(0.01);
                divider_style.setMaximumLineHeight(0.01);
                divider_style.setParagraphSpacingBefore(stride + padding);
                storage.addAttribute_value_range(
                    NSParagraphStyleAttributeName,
                    &divider_style,
                    first,
                );
            }
        }
        storage.endEditing();
        let highlight = if projection == Projection::SplitHead {
            NSColor::systemRedColor()
        } else {
            NSColor::systemGreenColor()
        }
        .colorWithAlphaComponent(0.16);
        let all = NSRange::new(0, storage.length());
        if all.length != 0 {
            layout.removeTemporaryAttribute_forCharacterRange(
                unsafe { NSBackgroundColorAttributeName },
                all,
            );
        }
        let side = usize::from(projection != Projection::SplitHead);
        self.split_changes.clear();
        for (index, (range, other)) in changes[side].iter().zip(&changes[1 - side]).enumerate() {
            let Some(last) = range.end.checked_sub(1).filter(|_| !range.is_empty()) else {
                continue;
            };
            let (Some(first), Some(last)) = (paragraphs.get(range.start), paragraphs.get(last))
            else {
                continue;
            };
            let segment =
                NSRange::new(first.location, last.location + last.length - first.location);
            let mut color = highlight.clone();
            if projection != Projection::Unified {
                let paired = !other.is_empty();
                self.split_changes.push((index, range.clone(), paired));
                if let Some(colors) = self.split_colors {
                    let [r, g, b, a] = colors[if paired { 2 } else { side }];
                    color = NSColor::colorWithSRGBRed_green_blue_alpha(
                        r.into(),
                        g.into(),
                        b.into(),
                        a.into(),
                    );
                }
            }
            unsafe {
                layout.addTemporaryAttribute_value_forCharacterRange(
                    NSBackgroundColorAttributeName,
                    &color,
                    segment,
                );
            }
        }
        for (range, color_index) in &self.merge_bands {
            if range.is_empty() {
                continue;
            }
            let (Some(first), Some(last), Some(colors)) = (
                paragraphs.get(range.start),
                paragraphs.get(range.end - 1),
                self.split_colors,
            ) else {
                continue;
            };
            let [r, g, b, a] = colors[*color_index];
            let color =
                NSColor::colorWithSRGBRed_green_blue_alpha(r.into(), g.into(), b.into(), a.into());
            unsafe {
                layout.addTemporaryAttribute_value_forCharacterRange(
                    NSBackgroundColorAttributeName,
                    &color,
                    NSRange::new(first.location, last.location + last.length - first.location),
                );
            }
        }
        let worktree: Vec<_> = after.lines().collect();
        let mut old_words = std::collections::BTreeMap::new();
        let old_word_color = NSColor::systemRedColor().colorWithAlphaComponent(0.27);
        let new_word_color = NSColor::systemGreenColor().colorWithAlphaComponent(0.32);
        for (head, new) in changes[0].iter().zip(&changes[1]) {
            for (old_line, new_line) in head.clone().zip(new.clone()) {
                let (Some(old), Some(new)) = (source.get(old_line), worktree.get(new_line)) else {
                    continue;
                };
                let [old_ranges, new_ranges] = changed_words(old, new);
                if projection == Projection::Unified && !old_ranges.is_empty() {
                    old_words.insert(old_line, old_ranges.clone());
                }
                let (line, ranges, color) = if side == 0 {
                    (old_line, old_ranges, &old_word_color)
                } else {
                    (new_line, new_ranges, &new_word_color)
                };
                if let Some(line) = paragraphs.get(line) {
                    for range in ranges {
                        let range = NSRange::new(line.location + range.location, range.length);
                        unsafe {
                            layout.addTemporaryAttribute_value_forCharacterRange(
                                NSBackgroundColorAttributeName,
                                color,
                                range,
                            )
                        };
                    }
                }
            }
        }
        let foreground =
            unsafe { nsh_platform_macos::objc2_app_kit::NSForegroundColorAttributeName };
        if all.length > 0 {
            layout.removeTemporaryAttribute_forCharacterRange(foreground, all);
        }
        for (range, color) in syntax_foreground(value, &self.syntax_path, self.syntax_dark) {
            unsafe {
                layout.addTemporaryAttribute_value_forCharacterRange(
                    foreground,
                    &syntax_color(color),
                    range,
                );
            }
        }
        for (_, fold) in &self.folded_ranges {
            let first = paragraphs[fold.start];
            let last = paragraphs[fold.end - 1];
            unsafe {
                layout.addTemporaryAttribute_value_forCharacterRange(
                    foreground,
                    &NSColor::clearColor(),
                    NSRange::new(first.location, last.location + last.length - first.location),
                );
            }
        }
        layout.ensureLayoutForTextContainer(&container);
        let label_width = if self.soft_wrap {
            label_width
        } else {
            self.editor.frame().size.width.max(label_width)
        };
        let origin = self.editor.textContainerOrigin();
        for (index, fold) in &self.folded_ranges {
            let glyph = layout.glyphIndexForCharacterAtIndex(paragraphs[fold.start].location);
            let bounds = unsafe {
                layout.lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
            };
            let title = format!(
                "⋯  {}",
                self.fold_title.replace("%{count}", &fold.len().to_string())
            );
            let target = self._events.as_deref().map(|target| &***target);
            let button = unsafe {
                NSButton::buttonWithTitle_target_action(
                    &NSString::from_str(&title),
                    target,
                    Some(sel!(expandContext:)),
                    self.mtm,
                )
            };
            button.setTag(*index as isize);
            button.setBordered(false);
            button.sizeToFit();
            let width = button.frame().size.width;
            button.setFrame(NSRect::new(
                NSPoint::new(
                    origin.x,
                    origin.y + bounds.origin.y + bounds.size.height - stride,
                ),
                NSSize::new(width, stride),
            ));
            self.editor.addSubview(&button);
            self.fold_buttons.push(button);
        }
        let mut bottom = 0.0_f64;
        let (old_paragraphs, old_syntax) = if projection == Projection::Unified
            && blocks.iter().any(|(_, _, labels)| !labels.is_empty())
        {
            (
                utf16_paragraphs(before),
                syntax_foreground(before, &self.syntax_path, self.syntax_dark),
            )
        } else {
            (Vec::new(), Vec::new())
        };
        for (line, height, labels) in blocks {
            let mut y = if let Some(range) = paragraphs.get(line) {
                let glyph = layout.glyphIndexForCharacterAtIndex(range.location);
                let bounds = unsafe {
                    layout
                        .lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
                };
                origin.y + bounds.origin.y + bounds.size.height - stride - height
            } else {
                let used = layout.usedRectForTextContainer(&container);
                origin.y + used.origin.y + used.size.height
            };
            bottom = bottom.max(y + height);
            for (index, label, line_height) in labels {
                let display = label.stringValue();
                label.setFont(Some(&font()));
                label.setTextColor(Some(&NSColor::systemRedColor()));
                label.setDrawsBackground(true);
                label.setBackgroundColor(Some(
                    &NSColor::systemRedColor().colorWithAlphaComponent(0.1),
                ));
                let old_tokens = old_paragraphs.get(index).map(|line| {
                    let first = old_syntax.partition_point(|(range, _)| {
                        range.location + range.length <= line.location
                    });
                    (&old_syntax[first..], line.location)
                });
                if old_words.contains_key(&index) || old_tokens.is_some() {
                    let contents = NSMutableAttributedString::initWithString(
                        NSMutableAttributedString::alloc(),
                        &display,
                    );
                    let whole = NSRange::new(0, contents.length());
                    unsafe {
                        contents.addAttribute_value_range(
                            nsh_platform_macos::objc2_app_kit::NSFontAttributeName,
                            &font(),
                            whole,
                        );
                        contents.addAttribute_value_range(
                            nsh_platform_macos::objc2_app_kit::NSForegroundColorAttributeName,
                            &NSColor::systemRedColor(),
                            whole,
                        );
                        for range in old_words.get(&index).into_iter().flatten() {
                            contents.addAttribute_value_range(
                                NSBackgroundColorAttributeName,
                                &old_word_color,
                                *range,
                            );
                        }
                    }
                    if let Some((tokens, start)) = old_tokens {
                        for &(range, color) in tokens
                            .iter()
                            .take_while(|(range, _)| range.location < start + whole.length)
                        {
                            let from = range.location.max(start) - start;
                            let to = (range.location + range.length - start).min(whole.length);
                            unsafe {
                                contents.addAttribute_value_range(
                                    foreground,
                                    &syntax_color(color),
                                    NSRange::new(from, to - from),
                                );
                            }
                        }
                    }
                    label.setAttributedStringValue(&contents);
                }
                label.setEditable(false);
                label.setSelectable(!self.show_whitespace);
                if let Some(target) = &self._events {
                    let title = NSString::from_str(&self.copy_old_line_title);
                    let item = unsafe {
                        nsh_platform_macos::objc2_app_kit::NSMenuItem::initWithTitle_action_keyEquivalent(
                            nsh_platform_macos::objc2_app_kit::NSMenuItem::alloc(self.mtm),
                            &title,
                            Some(sel!(copyOldLine:)),
                            &NSString::from_str(""),
                        )
                    };
                    let menu = nsh_platform_macos::objc2_app_kit::NSMenu::new(self.mtm);
                    let raw_line = NSString::from_str(source[index]);
                    unsafe {
                        let _: () = msg_send![&*item, setRepresentedObject: &*raw_line];
                        let _: () = msg_send![&*item, setTarget: &**target];
                        menu.addItem(&item);
                        label.setMenu(Some(&menu));
                    }
                }
                label.setFrame(NSRect::new(
                    NSPoint::new(origin.x, y),
                    NSSize::new(label_width, line_height),
                ));
                self.editor.addSubview(&label);
                self.labels.push(label);
                self.old_numbers.push((index + 1) as u32);
                y += line_height;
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
        if name == "blameRows" {
            let rows = value
                .cloned()
                .and_then(|value| serde_json::from_value(value).ok())
                .unwrap_or_default();
            let ruler = self.blame_ruler.get_or_insert_with(|| {
                BlameRuler::new(
                    &self.scroll,
                    &self.editor,
                    self._events
                        .as_ref()
                        .map(|events| events.ivars().context.clone()),
                    self.mtm,
                )
            });
            ruler.set_rows(rows);
            ruler.set_selected(self.blame_selected);
            return;
        }
        if name == "blameSelection" {
            let line = value.and_then(Value::as_u64).map(|line| line as usize);
            self.highlight_blame_line(self.blame_selected, false);
            self.blame_selected = line;
            self.highlight_blame_line(line, true);
            if let Some(ruler) = &self.blame_ruler {
                ruler.set_selected(line);
            }
            return;
        }
        if name == "document" {
            if let Some(value) = value {
                let before = value["head"].as_str().unwrap_or_default();
                let after = value["worktree"].as_str().unwrap_or_default();
                let projection = match value["projection"].as_str() {
                    Some("head") => Projection::SplitHead,
                    Some("worktree") => Projection::SplitWorktree,
                    _ => Projection::Unified,
                };
                self.editor.setEditable(
                    projection != Projection::SplitHead
                        && !value["busy"].as_bool().unwrap_or(false),
                );
                self.set_soft_wrap(value["wrap"].as_bool().unwrap_or(false));
                if !self.soft_wrap || projection == Projection::Unified {
                    self.wrapped_lines = [None, None];
                }
                self.show_whitespace = value["whitespace"].as_bool().unwrap_or(false);
                self.ignore_whitespace = value["ignoreWhitespace"].as_bool().unwrap_or(false);
                self.wrapped_old_lines = (self.soft_wrap && projection == Projection::Unified)
                    .then(|| before.to_string());
                self.split_widths =
                    serde_json::from_value(value["splitWidths"].clone()).unwrap_or_default();
                self.hunk_ranges = serde_json::from_value::<Vec<std::ops::Range<usize>>>(
                    value["hunkRanges"].clone(),
                )
                .unwrap_or_default()
                .into_iter()
                .enumerate()
                .filter(|(_, range)| !range.is_empty())
                .collect();
                self.split_colors = serde_json::from_value(value["splitColors"].clone()).ok();
                self.merge_padding =
                    serde_json::from_value(value["mergePadding"].clone()).unwrap_or_default();
                self.merge_bands =
                    serde_json::from_value(value["mergeBands"].clone()).unwrap_or_default();
                self.copy_old_line_title = value["copyOldLineTitle"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string();
                self.fold_context = value["fold"].as_bool().unwrap_or(false);
                self.expanded_folds =
                    serde_json::from_value(value["expandedFolds"].clone()).unwrap_or_default();
                self.fold_title = value["foldTitle"].as_str().unwrap_or_default().to_string();
                self.syntax_path = value["syntaxPath"].as_str().unwrap_or_default().to_string();
                self.syntax_dark = value["syntaxDark"].as_bool().unwrap_or(false);
                self.display(before, after, projection);
                self.highlight_blame_line(self.blame_selected, true);
                if let Some(ruler) = &self.blame_ruler {
                    ruler.setNeedsDisplay(true);
                }
            }
        }
    }

    fn command(&mut self, name: &str, args: &Value) {
        if name == "lineNumbers" {
            let width = self.scroll.contentSize().width.max(1.0);
            if self.reported_width != Some(width) {
                self.reported_width = Some(width);
                if let Some(events) = &self._events {
                    events.ivars().context.emit("viewportWidth", json!(width));
                }
            }
            if self.old_line_width != width && !self.editor.hasMarkedText() {
                if let Some(before) = self.wrapped_old_lines.take() {
                    let after = self.editor.string().to_string();
                    self.display(&before, &after, Projection::Unified);
                    self.wrapped_old_lines = Some(before);
                }
            }
            if self.editor.isEditable() && !self.editor.hasMarkedText() {
                let caret = self.editor.selectedRange();
                if caret.length == 0
                    && let Some(events) = &self._events
                {
                    for (index, fold) in &self.folded_ranges {
                        let first = self.paragraphs[fold.start];
                        let last = self.paragraphs[fold.end - 1];
                        if (first.location..last.location + last.length).contains(&caret.location) {
                            events.ivars().context.emit("expandContext", json!(index));
                            break;
                        }
                    }
                }
            }
            let rows = json!(self.line_numbers());
            if self.reported_numbers.as_ref() != Some(&rows) {
                if let Some(events) = &self._events {
                    events.ivars().context.emit("lineNumbers", rows.clone());
                }
                self.reported_numbers = Some(rows);
            }
            let bands = self.change_bands();
            if self.reported_bands != bands {
                if let Some(events) = &self._events {
                    events.ivars().context.emit("changeBands", json!(bands));
                }
                self.reported_bands = bands;
            }
            let hunk_spans = self.hunk_spans();
            if self.reported_hunk_spans != hunk_spans {
                if let Some(events) = &self._events {
                    events.ivars().context.emit("hunkSpans", json!(hunk_spans));
                }
                self.reported_hunk_spans = hunk_spans;
            }
            return;
        }
        if name == "resetScrollReport" {
            self.reported_scroll = None;
            return;
        }
        if name == "scrollPosition" {
            let y = self.clip().bounds().origin.y;
            if self.reported_scroll != Some(y) {
                self.reported_scroll = Some(y);
                if let Some(events) = &self._events {
                    events.ivars().context.emit("scrollPosition", json!(y));
                }
            }
            return;
        }
        if name == "setVerticalScroll" {
            if let Some(y) = args.as_f64().filter(|y| y.is_finite()) {
                let clip = self.clip();
                let bounds = clip.bounds();
                let desired = NSRect::new(NSPoint::new(bounds.origin.x, y.max(0.0)), bounds.size);
                // The scroll view's content view is an NSClipView.
                unsafe {
                    let constrained: NSRect = msg_send![&*clip, constrainBoundsRect: desired];
                    let _: () = msg_send![&*clip, scrollToPoint: constrained.origin];
                    let _: () = msg_send![&*self.scroll, reflectScrolledClipView: &*clip];
                }
            }
            return;
        }
        if name == "mergeReplace" {
            if self.editor.isEditable()
                && !self.editor.hasMarkedText()
                && let Ok((expected, start, length, replacement)) =
                    serde_json::from_value::<(String, usize, usize, String)>(args.clone())
                && self.editor.string().to_string() == expected
            {
                if let Some(window) = self.editor.window() {
                    window.makeFirstResponder(Some(&self.editor));
                }
                self.editor.breakUndoCoalescing();
                unsafe {
                    self.editor.insertText_replacementRange(
                        &NSString::from_str(&replacement),
                        NSRange::new(start, length),
                    );
                }
                self.editor.breakUndoCoalescing();
            }
            return;
        }
        if name == "hunkRows" {
            if let Some(lines) = args.as_array() {
                self.requested_lines = lines.iter().filter_map(Value::as_u64).collect();
            }
            if self.requested_lines.is_empty() {
                return;
            }
            let visible = self.visible_hunk_rows(&self.requested_lines);
            let rows = json!({"lines": self.requested_lines, "rows": visible});
            if self.last_hunk_rows.as_ref() != Some(&rows) {
                if let Some(events) = &self._events {
                    events.ivars().context.emit("hunkRows", rows.clone());
                }
                self.last_hunk_rows = Some(rows);
            }
            return;
        }
        if name == "revealLine"
            && let Some(line) = args.as_u64()
        {
            let location = self.paragraphs.get(line as usize).map_or_else(
                || {
                    self.paragraphs
                        .last()
                        .map_or(0, |range| range.location + range.length)
                },
                |range| range.location,
            );
            self.editor.scrollRangeToVisible(NSRange::new(location, 0));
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
    components.register(
        MERGE_COMPONENT,
        Rc::new(|context| {
            Box::new(ProjectedText::new_document(
                Some(context),
                MainThreadMarker::new().expect("AppKit main thread"),
                true,
            ))
        }),
    );
}

pub(crate) fn blame_source(
    source: String,
    path: String,
    rows: Vec<(String, String)>,
    selected_line: Memo<Option<u32>>,
    on_line_press: impl Fn(usize) + 'static,
) -> impl IntoElement {
    let rows = json!(rows);
    native(COMPONENT)
        .size_full()
        .prop("document", move || {
            json!({"head": source, "worktree": source, "projection": "head", "syntaxPath": path, "syntaxDark": dark()})
        })
        .prop("blameRows", move || rows.clone())
        .prop("blameSelection", move || json!(selected_line.get()))
        .on_native_event(move |event: &nsh_core::element::NativeEvent| {
            if event.name.as_ref() == "blameLine"
                && let Some(index) = event.data.as_u64()
            {
                on_line_press(index as usize);
            }
        })
}

pub(crate) fn merge_source(
    element: ElementRef,
    path: String,
    pane: usize,
    get: impl Fn() -> String + 'static,
    padding: impl Fn() -> Vec<(usize, usize)> + 'static,
    ranges: impl Fn() -> Vec<std::ops::Range<usize>> + 'static,
    painted_ranges: impl Fn() -> Vec<(std::ops::Range<usize>, usize)> + 'static,
    numbers: Signal<Vec<(bool, u32, Points)>>,
    hunk_spans: Signal<Vec<HunkSpan>>,
    vertical: Signal<Option<f64>>,
    on_edit: impl Fn(&str) + 'static,
) -> impl IntoElement {
    native(MERGE_COMPONENT)
        .size_full()
        .element_ref(&element)
        .prop("document", move || {
            let source = get();
            let is_dark = dark();
            let colors = [change_color(false, true), change_color(false, false), change_color(true, false)]
                .map(|color| {
                    let rgba = nsh_core::color::Rgba::from(if is_dark { color.dark } else { color.light });
                    [rgba.r, rgba.g, rgba.b, rgba.a]
                });
            json!({
                "head": source, "worktree": source,
                "projection": if pane == 0 { "head" } else { "worktree" },
                "busy": pane != 1, "syntaxPath": path, "syntaxDark": is_dark,
                "splitColors": colors, "hunkRanges": ranges(), "mergePadding": padding(), "mergeBands": painted_ranges(),
            })
        })
        .on_native_event(move |event: &nsh_core::element::NativeEvent| {
            match event.name.as_ref() {
                "edit" => {
                    if let Some(text) = event.data.as_str() { on_edit(text); }
                }
                "lineNumbers" => {
                    let rows = serde_json::from_value::<Vec<(bool, u32, f32)>>(event.data.clone()).unwrap_or_default();
                    numbers.set(rows.into_iter().map(|(old, number, y)| (old, number, px(y))).collect());
                }
                "hunkSpans" => hunk_spans.set(serde_json::from_value(event.data.clone()).unwrap_or_default()),
                "scrollPosition" => vertical.set(event.data.as_f64()),
                _ => {}
            }
        })
}

pub(crate) fn editor(
    element: ElementRef,
    head: String,
    syntax_path: String,
    get: impl Fn() -> String + 'static,
    projection: impl Fn() -> Projection + 'static,
    busy: impl Fn() -> bool + 'static,
    options: impl Fn() -> (bool, bool, bool, bool) + 'static,
    expanded_folds: Signal<Vec<usize>>,
    edit: impl Fn(&str) + 'static,
    hunk_rows: Signal<Option<Value>>,
    scroll_position: Signal<Option<f64>>,
    numbers: Signal<Vec<(bool, u32, Points)>>,
    bands: Signal<Vec<ChangeBand>>,
    hunk_ranges: Memo<Vec<[std::ops::Range<usize>; 2]>>,
    hunk_spans: Signal<Vec<HunkSpan>>,
    widths: [Signal<f64>; 2],
    pane: usize,
    language: Signal<SharedString>,
    notice: Signal<Option<String>>,
) -> impl IntoElement {
    native(COMPONENT)
        .size_full()
        .element_ref(&element)
        .prop("document", move || {
            let projection = match projection() {
                Projection::SplitHead => "head",
                Projection::SplitWorktree => "worktree",
                Projection::Unified => "unified",
            };
            let (show, ignore, wrap, fold) = options();
            let is_dark = dark();
            let split_colors = [
                change_color(false, true),
                change_color(false, false),
                change_color(true, false),
            ]
            .map(|color| {
                let rgba = nsh_core::color::Rgba::from(if is_dark { color.dark } else { color.light });
                [rgba.r, rgba.g, rgba.b, rgba.a]
            });
            let hunk_ranges = hunk_ranges.with(|ranges| {
                ranges.iter().map(|sides| sides[pane].clone()).collect::<Vec<_>>()
            });
            json!({"head": head, "worktree": get(), "busy": busy(), "projection": projection, "whitespace": show, "ignoreWhitespace": ignore, "wrap": wrap, "syntaxPath": syntax_path, "syntaxDark": is_dark, "splitColors": split_colors, "hunkRanges": hunk_ranges, "fold": fold, "expandedFolds": expanded_folds.get(), "foldTitle": crate::i18n::t(&language.get(), "diff.folded"), "copyOldLineTitle": crate::i18n::t(&language.get(), "diff.copyOldLine"), "splitWidths": if wrap && projection != "unified" { widths.map(|width| width.get()) } else { [0.0; 2] }})
        })
        .on_native_event(move |event: &nsh_core::element::NativeEvent| {
            if event.name.as_ref() == "edit" {
                if let Some(text) = event.data.as_str() {
                    edit(text);
                }
            } else if event.name.as_ref() == "expandContext" {
                if let Some(index) = event.data.as_u64() {
                    let index = index as usize;
                    if !expanded_folds.with_untracked(|folds| folds.contains(&index)) {
                        expanded_folds.update(|folds| folds.push(index));
                    }
                }
            } else if event.name.as_ref() == "copyOldLine" {
                if let Some(text) = event.data.as_str() {
                    crate::shared::os::copy_text(notice, language, text.to_string());
                }
            } else if event.name.as_ref() == "hunkRows" {
                hunk_rows.set(Some(event.data.clone()));
            } else if event.name.as_ref() == "scrollPosition" {
                scroll_position.set(event.data.as_f64());
            } else if event.name.as_ref() == "viewportWidth" {
                if let Some(width) = event.data.as_f64() {
                    widths[pane].set(width);
                }
            } else if event.name.as_ref() == "hunkSpans" {
                hunk_spans.set(serde_json::from_value(event.data.clone()).unwrap_or_default());
            } else if event.name.as_ref() == "changeBands" {
                bands.set(serde_json::from_value(event.data.clone()).unwrap_or_default());
            } else if event.name.as_ref() == "lineNumbers" {
                let rows = serde_json::from_value::<Vec<(bool, u32, f32)>>(event.data.clone())
                    .unwrap_or_default();
                numbers.set(
                    rows.into_iter()
                        .map(|(old, number, y)| (old, number, px(y)))
                        .collect(),
                );
            }
        })
}

pub(crate) fn hunk_outlines<const N: usize>(
    spans: [Signal<Vec<HunkSpan>>; N],
) -> Memo<Vec<HunkSpan>> {
    computed(move || {
        let mut outline = std::collections::BTreeMap::new();
        for pane in spans {
            pane.with(|visible| {
                for &(index, top, bottom) in visible {
                    let (start, end) = outline.entry(index).or_insert((top, bottom));
                    *start = start.min(top);
                    *end = end.max(bottom);
                }
            });
        }
        outline
            .into_iter()
            .map(|(index, (top, bottom))| (index, top, bottom))
            .collect()
    })
}

pub(crate) fn hunk_outline(outlines: Memo<Vec<HunkSpan>>, head: bool) -> impl IntoElement {
    hunk_outline_edges(outlines, [head, !head])
}

pub(crate) fn hunk_outline_edges(
    outlines: Memo<Vec<HunkSpan>>,
    edges: [bool; 2],
) -> impl IntoElement {
    each(
        outlines,
        |row| row.0,
        move |row, _| {
            view()
                .absolute()
                .pointer_events(nsh_core::PointerEvents::None)
                .left(px(0.0))
                .w_full()
                .top(move || row.with(|row| px(row.1)))
                .h(move || row.with(|row| px(row.2 - row.1)))
                .border_t_1()
                .border_b_1()
                .when(edges[0], |outline| outline.border_l_1())
                .when(edges[1], |outline| outline.border_r_1())
                .border_color(crate::design::line_strong)
        },
    )
}

pub(crate) fn line_number_gutter(
    editor: ElementRef,
    rows: Signal<Vec<(bool, u32, Points)>>,
    bands: Signal<Vec<ChangeBand>>,
    actions: Option<AnyElement>,
    split: impl Fn() -> bool + 'static,
    head: bool,
) -> impl IntoElement {
    spawn(async move {
        loop {
            timer(std::time::Duration::from_millis(32)).await;
            if rows.try_get().is_none() {
                break;
            }
            editor.command("lineNumbers", Value::Null);
        }
    });
    let numbers = view()
        .relative()
        .overflow_hidden()
        .h_full()
        .w(px(CODE_LINE * 2.0))
        .flex_shrink_0()
        .child(each(
            rows,
            |row| (row.0, row.1),
            move |row, _| {
                let (old, number, _) = row.get_untracked();
                view()
                    .absolute()
                    .top(move || row.with(|row| row.2))
                    .w_full()
                    .h(px(CODE_LINE))
                    .flex_row()
                    .justify_end()
                    .items_center()
                    .pr(px(super::GAP_SM))
                    .child(
                        text(number.to_string())
                            .text_size(px(super::META))
                            .font_family(super::MONO)
                            .text_color(move || {
                                if old {
                                    crate::design::del_fg()
                                } else {
                                    crate::design::text3()
                                }
                            }),
                    )
            },
        ));
    view()
        .relative()
        .overflow_hidden()
        .flex_row()
        .when(head, |gutter| gutter.flex_row_reverse())
        .flex_shrink_0()
        .h_full()
        .bg(crate::design::panel)
        .child(when(split, move || {
            each(
                bands,
                |row| row.0,
                move |row, _| {
                    view()
                        .absolute()
                        .left(px(0.0))
                        .w_full()
                        .top(move || row.with(|row| px(row.2)))
                        .h(move || row.with(|row| px(row.3 - row.2)))
                        .bg(move || row.with(|row| change_color(row.1, head)))
                },
            )
        }))
        .children(actions)
        .child(numbers)
}

pub(crate) fn sync_scroll<const N: usize>(
    enabled: Signal<bool>,
    panes: [(ElementRef, Signal<Option<f64>>); N],
) {
    effect(move || {
        if !enabled.get() {
            return;
        }
        for (pane, offset) in panes {
            offset.set(None);
            pane.command("resetScrollReport", Value::Null);
        }
        spawn(async move {
            let mut previous = None;
            let mut echoes = [0_u8; N];
            loop {
                timer(std::time::Duration::from_millis(32)).await;
                if enabled.try_get() != Some(true) {
                    break;
                }
                for (pane, _) in panes {
                    pane.command("scrollPosition", Value::Null);
                }
                let offsets = panes.map(|(_, offset)| offset.get_untracked());
                if offsets.iter().any(Option::is_none) {
                    continue;
                }
                let now = offsets.map(Option::unwrap_or_default);
                let Some(last) = previous.replace(now) else {
                    continue;
                };
                let mut leaders = (0..N).filter(|&pane| {
                    let moved = (now[pane] - last[pane]).abs() > 0.5;
                    if echoes[pane] == 0 {
                        moved
                    } else {
                        echoes[pane] = if moved { 0 } else { echoes[pane] - 1 };
                        false
                    }
                });
                let Some(leader) = leaders.next() else {
                    continue;
                };
                if leaders.count() != 0 {
                    continue;
                }
                for follower in 0..N {
                    if (now[leader] - now[follower]).abs() > 0.5 {
                        echoes[follower] = 3;
                        panes[follower]
                            .0
                            .command("setVerticalScroll", json!(now[leader]));
                    }
                }
            }
        });
    });
}

#[cfg(debug_assertions)]
pub(crate) fn verify_on_main_thread() {
    let mtm = MainThreadMarker::new().expect("AppKit test must be on the main thread");
    let mut text = ProjectedText::new(None, mtm);
    let mut blame = ProjectedText::new(None, mtm);
    blame.scroll.setFrameSize(NSSize::new(700.0, 240.0));
    let blame_source = (1..=80)
        .map(|line| format!("line {line}"))
        .collect::<Vec<_>>()
        .join("\n");
    blame.set_prop(
        "document",
        Some(&json!({
            "head": blame_source, "worktree": blame_source, "projection": "head"
        })),
    );
    blame.set_prop("blameRows", Some(&json!(vec![("abc1234", "Author"); 80])));
    assert!(!blame.editor.isEditable());
    assert!(blame.scroll.hasVerticalRuler() && blame.scroll.rulersVisible());
    let ruler = blame.blame_ruler.as_ref().unwrap().clone();
    ruler.verify_drawing_bounds();
    let top = ruler.source_top().unwrap();
    let stride = f64::from(CODE_LINE);
    let offset = stride * 25.0;
    blame.command("setVerticalScroll", &json!(offset));
    assert!((ruler.source_top().unwrap() - top + offset).abs() < 0.5);
    let visible = blame.line_numbers();
    let (_, number, y) = visible.iter().find(|(_, number, _)| *number == 27).unwrap();
    assert!((ruler.source_top().unwrap() + f64::from(number - 1) * stride - y).abs() < 0.5);
    blame.set_prop("blameSelection", Some(&json!(27)));
    assert_eq!(blame.clip().bounds().origin.y, offset);
    assert_eq!(blame.blame_selected, Some(27));

    let mut merge_result = ProjectedText::new_document(None, mtm, true);
    merge_result.scroll.setFrameSize(NSSize::new(400.0, 240.0));
    let original_result = "a🌱\r\nours\r\nthird\r\n";
    merge_result.set_prop(
        "document",
        Some(&json!({
            "head": original_result, "worktree": original_result,
            "projection": "worktree", "hunkRanges": [1..2], "mergePadding": [(2, 3)],
        })),
    );
    let lines = merge_result.line_numbers();
    assert!(
        (lines[2].2 - lines[1].2 - f64::from(CODE_LINE) * 4.0).abs() < 0.5,
        "{lines:?}"
    );
    let edit_start = "a🌱\r\n".encode_utf16().count();
    let edit_length = "ours\r\n".encode_utf16().count();
    let request = json!((original_result, edit_start, edit_length, "theirs\r\n"));
    let undo = merge_result
        .editor
        .undoManager()
        .expect("AppKit merge replacement has an undo manager");
    undo.setGroupsByEvent(false);
    undo.beginUndoGrouping();
    merge_result.command("mergeReplace", &request);
    undo.endUndoGrouping();
    assert_eq!(
        merge_result.editor.string().to_string(),
        "a🌱\r\ntheirs\r\nthird\r\n"
    );
    merge_result.command("mergeReplace", &request);
    assert_eq!(
        merge_result.editor.string().to_string(),
        "a🌱\r\ntheirs\r\nthird\r\n"
    );
    undo.undo();
    assert_eq!(merge_result.editor.string().to_string(), original_result);
    undo.redo();
    assert_eq!(
        merge_result.editor.string().to_string(),
        "a🌱\r\ntheirs\r\nthird\r\n"
    );

    let mut syntax = ProjectedText::new(None, mtm);
    let rust = "let text = \"🌱\";\n";
    syntax.set_prop(
        "document",
        Some(&json!({
            "head": rust, "worktree": rust, "syntaxPath": "example.rs"
        })),
    );
    let layout = unsafe { syntax.editor.layoutManager().unwrap() };
    let foreground = unsafe { nsh_platform_macos::objc2_app_kit::NSForegroundColorAttributeName };
    assert!(
        unsafe {
            layout.temporaryAttribute_atCharacterIndex_effectiveRange(
                foreground,
                0,
                std::ptr::null_mut(),
            )
        }
        .is_some()
    );
    assert_eq!(syntax.editor.string().to_string(), rust);

    let mut folded = ProjectedText::new(None, mtm);
    folded.scroll.setFrameSize(NSSize::new(360.0, 200.0));
    let before = format!("{}old\n", "unchanged context\n".repeat(40));
    let after = format!("{}new\n", "unchanged context\n".repeat(40));
    let document = |fold: bool, expanded: Vec<usize>| {
        json!({
            "head": before, "worktree": after, "fold": fold, "expandedFolds": expanded,
            "foldTitle": "%{count} unchanged lines",
        })
    };
    folded.set_prop("document", Some(&document(true, Vec::new())));
    assert_eq!(folded.folded_ranges, vec![(0, 3..37)]);
    assert_eq!(
        folded.fold_buttons[0].title().to_string(),
        "⋯  34 unchanged lines"
    );
    let row = folded.visible_hunk_rows(&[40]);
    assert_eq!(row.len(), 1);
    assert!(
        folded
            .line_numbers()
            .iter()
            .all(|(_, line, _)| !(4..=37).contains(line))
    );
    assert_eq!(folded.editor.string().to_string(), after);
    folded.editor.setSelectedRange(NSRange::new(1, 0));
    folded.set_prop("document", Some(&document(true, vec![0])));
    assert!(folded.fold_buttons.is_empty());
    assert_eq!(folded.editor.selectedRange(), NSRange::new(1, 0));
    assert!(folded.visible_hunk_rows(&[40]).is_empty());

    folded.set_prop("document", Some(&document(false, Vec::new())));
    assert!(folded.fold_buttons.is_empty());
    folded.set_prop("document", Some(&document(true, Vec::new())));
    assert_eq!(folded.folded_ranges, vec![(0, 3..37)]);
    assert_eq!(folded.editor.selectedRange(), NSRange::new(1, 0));

    let mut wrapped = ProjectedText::new(None, mtm);
    wrapped.scroll.setFrameSize(NSSize::new(150.0, 160.0));
    let long = "long code line ".repeat(10) + "\nlast\n";
    wrapped.display(&long, &long, Projection::Unified);
    let last_line_y = |text: &ProjectedText| {
        let layout = unsafe { text.editor.layoutManager().unwrap() };
        let container = unsafe { text.editor.textContainer().unwrap() };
        layout.ensureLayoutForTextContainer(&container);
        let glyph = layout.glyphIndexForCharacterAtIndex(text.paragraphs[1].location);
        let bounds = unsafe {
            layout.lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
        };
        text.editor.textContainerOrigin().y + bounds.origin.y + bounds.size.height
            - f64::from(CODE_LINE)
    };
    let unwrapped_y = last_line_y(&wrapped);
    let selection = NSRange::new(10, 3);
    wrapped.editor.setSelectedRange(selection);
    wrapped.set_prop(
        "document",
        Some(&json!({"head": long, "worktree": long, "wrap": true})),
    );
    assert!(last_line_y(&wrapped) > unwrapped_y + f64::from(CODE_LINE));
    assert_eq!(wrapped.editor.selectedRange(), selection);
    assert_eq!(wrapped.editor.string().to_string(), long);
    wrapped.set_prop(
        "document",
        Some(&json!({"head": long, "worktree": long, "wrap": false})),
    );
    assert!((last_line_y(&wrapped) - unwrapped_y).abs() < 0.5);

    let removed = "line removed from the old version ".repeat(12);
    let before = format!("context\n{removed}\nunchanged\n");
    let after = "context\nunchanged\n";
    wrapped.set_prop(
        "document",
        Some(&json!({"head": before, "worktree": after, "wrap": true})),
    );
    let narrow = wrapped.labels[0].frame();
    assert!(narrow.size.height > f64::from(CODE_LINE));
    assert!(last_line_y(&wrapped) >= narrow.origin.y + narrow.size.height - 0.5);
    assert_eq!(wrapped.editor.string().to_string(), after);
    wrapped.scroll.setFrameSize(NSSize::new(400.0, 160.0));
    wrapped.command("lineNumbers", &Value::Null);
    assert!(wrapped.labels[0].frame().size.height < narrow.size.height);

    let mut split = [ProjectedText::new(None, mtm), ProjectedText::new(None, mtm)];
    let widths = [160.0, 240.0];
    let context = "same context ".repeat(6);
    let before = format!("{context}\n{}\nlast\n", "old code ".repeat(20));
    let after = format!("{context}\nnew\nlast\n");
    for (side, projection) in ["head", "worktree"].into_iter().enumerate() {
        split[side]
            .scroll
            .setFrameSize(NSSize::new(widths[side], 900.0));
        split[side].set_prop(
            "document",
            Some(&json!({
                "head": before, "worktree": after, "projection": projection, "wrap": true,
                "splitWidths": widths, "hunkRanges": [1..2],
            })),
        );
    }
    assert!((last_line_y(&split[0]) - last_line_y(&split[1])).abs() < 0.5);
    let last = split
        .each_ref()
        .map(|pane| pane.visible_hunk_rows(&[2])[0].1);
    assert!((last[0] - last[1]).abs() < 0.5, "{last:?}");
    assert_eq!(split[1].editor.string().to_string(), after);
    let bands = split.each_ref().map(|pane| pane.change_bands());
    let [(0, true, left_top, left_bottom)] = bands[0].as_slice() else {
        panic!("expected one paired change on the HEAD side");
    };
    let [(0, true, right_top, right_bottom)] = bands[1].as_slice() else {
        panic!("expected one paired change on the working-tree side");
    };
    assert!((left_top - right_top).abs() < 0.5, "{bands:?}");
    assert!(left_bottom - left_top > CODE_LINE, "{bands:?}");
    assert!(
        (right_bottom - right_top - CODE_LINE).abs() < 0.5,
        "{bands:?}"
    );

    let mut whitespace = ProjectedText::new(None, mtm);
    whitespace.set_prop(
        "document",
        Some(&json!({
            "head": "a b\nold\n", "worktree": "a\tb\nnew\n",
            "projection": "unified", "ignoreWhitespace": true,
        })),
    );
    assert_eq!(whitespace.labels.len(), 1);
    assert_eq!(whitespace.labels[0].stringValue().to_string(), "old");
    assert_eq!(whitespace.editor.string().to_string(), "a\tb\nnew\n");
    let before = "context before\nold line one\nold line two\ncontext after\n";
    let after = "context before\nnew line\ncontext after\n";
    text.display(before, after, Projection::Unified);
    assert_eq!(text.editor.string().to_string(), after);
    assert_eq!(text.labels.len(), 2);
    assert_eq!(text.labels[0].stringValue().to_string(), "old line one");
    assert!(text.labels[0].isSelectable());
    assert!(!text.labels[0].isEditable());
    let (layout, container) = unsafe {
        (
            text.editor.layoutManager().unwrap(),
            text.editor.textContainer().unwrap(),
        )
    };
    layout.ensureLayoutForTextContainer(&container);
    let changed_at = "context before\n".encode_utf16().count();
    let background = |index| unsafe {
        layout
            .temporaryAttribute_atCharacterIndex_effectiveRange(
                NSBackgroundColorAttributeName,
                index,
                std::ptr::null_mut(),
            )
            .and_then(|color| color.downcast::<NSColor>().ok())
    };
    assert!(background(0).is_none());
    assert!(
        background(changed_at).unwrap().alphaComponent()
            > background(changed_at + 4).unwrap().alphaComponent()
    );
    let old_label = text.labels[0].attributedStringValue();
    let old_word = |index| unsafe {
        old_label.attribute_atIndex_effectiveRange(
            NSBackgroundColorAttributeName,
            index,
            std::ptr::null_mut(),
        )
    };
    assert!(old_word(0).is_some());
    assert!(old_word(4).is_none());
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
    let mut head = ProjectedText::new(None, mtm);
    text.editor.setSelectedRange(NSRange::new(2, 0));
    text.display(before, after, Projection::SplitWorktree);
    head.display(before, after, Projection::SplitHead);
    assert!(text.labels.is_empty());
    assert!(head.labels.is_empty());
    assert_eq!(text.editor.selectedRange(), NSRange::new(2, 0));
    let bounds_for = |editor: &NSTextView, prefix: &str| {
        let layout = unsafe { editor.layoutManager().unwrap() };
        let container = unsafe { editor.textContainer().unwrap() };
        layout.ensureLayoutForTextContainer(&container);
        let glyph = layout.glyphIndexForCharacterAtIndex(prefix.encode_utf16().count());
        let bounds = unsafe {
            layout.lineFragmentRectForGlyphAtIndex_effectiveRange(glyph, std::ptr::null_mut())
        };
        bounds.origin.y + bounds.size.height - f64::from(CODE_LINE)
    };
    let head_y = bounds_for(&head.editor, "context before\nold line one\nold line two\n");
    let worktree_y = bounds_for(&text.editor, "context before\nnew line\n");
    assert!(
        (head_y - worktree_y).abs() < 0.5,
        "{head_y} vs {worktree_y}"
    );
    assert_eq!(head.editor.string().to_string(), before);
    assert_eq!(text.editor.string().to_string(), after);
    text.display(before, after, Projection::Unified);
    assert_eq!(text.editor.selectedRange(), NSRange::new(2, 0));

    text.set_prop(
        "document",
        Some(&json!({
            "head": before, "worktree": after, "projection": "unified", "whitespace": true,
        })),
    );
    assert!(layout.showsInvisibleCharacters());
    assert_eq!(text.labels[0].stringValue().to_string(), "old·line·one");
    assert_eq!(text.editor.string().to_string(), after);
    assert_eq!(text.editor.selectedRange(), NSRange::new(2, 0));
    text.set_prop(
        "document",
        Some(&json!({
            "head": before, "worktree": after, "projection": "unified", "whitespace": false,
        })),
    );
    assert!(!layout.showsInvisibleCharacters());

    text.scroll.setFrameSize(NSSize::new(360.0, 120.0));
    let visible = text.visible_hunk_rows(&[1]);
    assert_eq!(visible.len(), 1);
    let old = text.labels[1].frame();
    let row_top = visible[0].1 + text.clip().bounds().origin.y;
    assert!((row_top - old.origin.y - old.size.height).abs() < 0.5);
    text.command("lineNumbers", &Value::Null);
    let rows = text.reported_numbers.as_ref().unwrap().as_array().unwrap();
    let old_row = rows
        .iter()
        .find(|row| row[0] == true && row[1] == 3)
        .unwrap();
    let new_row = rows
        .iter()
        .find(|row| row[0] == false && row[1] == 2)
        .unwrap();
    assert!(
        (new_row[2].as_f64().unwrap() - old_row[2].as_f64().unwrap() - f64::from(CODE_LINE)).abs()
            < 0.5
    );

    let long: String = (0..80).map(|line| format!("line {line}\n")).collect();
    text.scroll.setFrameSize(NSSize::new(360.0, 120.0));
    text.display(&long, &long, Projection::Unified);
    text.editor.setSelectedRange(NSRange::new(2, 0));
    text.command("revealLine", &json!(50));
    assert!(text.clip().bounds().origin.y > 0.0);
    let rows = text.line_numbers();
    assert!(rows.iter().all(|row| !row.0 && row.1 != 1));
    assert!(rows.iter().any(|row| row.1 == 51));
    text.command("hunkRows", &json!([0, 50, 79]));
    let visible = &text.last_hunk_rows.as_ref().unwrap()["rows"];
    assert_eq!(visible.as_array().unwrap().len(), 1);
    assert_eq!(visible[0][0], 1);
    assert_eq!(text.editor.selectedRange(), NSRange::new(2, 0));

    head.scroll.setFrameSize(NSSize::new(360.0, 120.0));
    head.display(&long, &long, Projection::SplitHead);
    text.command("scrollPosition", &Value::Null);
    let y = text.reported_scroll.unwrap();
    let head_x = head.clip().bounds().origin.x;
    head.command("setVerticalScroll", &json!(y));
    assert!((head.clip().bounds().origin.y - y).abs() < 0.5);
    assert_eq!(head.clip().bounds().origin.x, head_x);
    head.command("setVerticalScroll", &json!(1_000_000.0));
    assert!(head.clip().bounds().origin.y < 1_000_000.0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inline_diff_keeps_unchanged_words_and_respects_utf16_boundaries() {
        let [old, new] = changed_words("🙂 let count = 41;", "🙂 let count = 42;");
        assert_eq!(old, [NSRange::new(15, 2)]);
        assert_eq!(new, [NSRange::new(15, 2)]);
        let [old, new] = changed_words("x😀!", "x🦀!");
        assert_eq!(old, [NSRange::new(1, 2)]);
        assert_eq!(new, [NSRange::new(1, 2)]);
    }

    #[test]
    fn utf16_offsets_keep_worktree_text_and_old_rows_separate() {
        assert_eq!(
            utf16_paragraphs("🙂\na"),
            [NSRange::new(0, 3), NSRange::new(3, 1)]
        );
        let rows = projected_rows(
            &visible_changed_lines("old\nkeep\ntail\n", "new\nkeep\n", false),
            Projection::Unified,
        );
        assert_eq!(rows.len(), 2);
        assert_eq!(
            (rows[0].before_line, rows[0].kind.clone()),
            (0, RowKind::Head(0..1))
        );
        assert_eq!(
            (rows[1].before_line, rows[1].kind.clone()),
            (2, RowKind::Head(2..3))
        );
    }
}
