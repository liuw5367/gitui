use std::cell::{Cell, RefCell};

use nsh_platform_macos::{
    ComponentContext,
    objc2::{
        AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send,
        rc::Retained,
        runtime::{AnyObject, NSObjectProtocol},
        sel,
    },
    objc2_app_kit::{
        NSBezierPath, NSColor, NSEvent, NSFont, NSFontAttributeName,
        NSForegroundColorAttributeName, NSLineBreakMode, NSMutableParagraphStyle,
        NSParagraphStyleAttributeName, NSRulerOrientation, NSRulerView, NSScrollView,
        NSStringDrawing, NSTextAlignment, NSTextView, NSViewBoundsDidChangeNotification,
    },
    objc2_foundation::{
        NSDictionary, NSIntersectionRect, NSIsEmptyRect, NSNotification, NSNotificationCenter,
        NSPoint, NSRect, NSSize, NSString,
    },
};
use serde_json::json;

use crate::ui::{CODE_LINE, GAP_SM, META};

const ATTRIBUTION_WIDTH: f64 = 220.0;
const SHA_WIDTH: f64 = 56.0;
const NUMBER_WIDTH: f64 = 40.0;

pub(super) struct RulerState {
    context: Option<ComponentContext>,
    rows: RefCell<Vec<(Retained<NSString>, Retained<NSString>)>>,
    selected: Cell<Option<usize>>,
}

define_class!(
    #[unsafe(super(NSRulerView))]
    #[thread_kind = MainThreadOnly]
    #[ivars = RulerState]
    pub(super) struct BlameRuler;

    impl BlameRuler {
        #[unsafe(method(isFlipped))]
        fn flipped(&self) -> bool {
            true
        }

        #[unsafe(method(blameClipBoundsChanged:))]
        fn clip_bounds_changed(&self, _notification: &NSNotification) {
            self.setNeedsDisplay(true);
        }

        #[unsafe(method(drawHashMarksAndLabelsInRect:))]
        fn draw_rows(&self, dirty: NSRect) {
            // AppKit 可以传入大于标尺边界的重绘区域。
            let dirty = NSIntersectionRect(dirty, self.bounds());
            if NSIsEmptyRect(dirty) {
                return;
            }
            let Some(top) = self.source_top() else {
                return;
            };
            NSColor::windowBackgroundColor().setFill();
            NSBezierPath::fillRect(dirty);

            let stride = f64::from(CODE_LINE);
            let first = ((dirty.origin.y - top) / stride).floor().max(0.0) as usize;
            let end = ((dirty.origin.y + dirty.size.height - top) / stride).ceil().max(0.0) as usize;
            let rows = self.ivars().rows.borrow();
            let mono = NSFont::monospacedSystemFontOfSize_weight(f64::from(META), 0.0);
            let system = NSFont::systemFontOfSize(f64::from(META));
            let color = NSColor::secondaryLabelColor();
            let truncation = NSMutableParagraphStyle::new();
            truncation.setLineBreakMode(NSLineBreakMode::ByTruncatingTail);
            let trailing = NSMutableParagraphStyle::new();
            trailing.setAlignment(NSTextAlignment::Right);
            let attributes = |font: &NSFont, style: &NSMutableParagraphStyle| unsafe {
                NSDictionary::<NSString, AnyObject>::from_slices(
                    &[NSFontAttributeName, NSForegroundColorAttributeName, NSParagraphStyleAttributeName],
                    &[font.as_ref(), color.as_ref(), style.as_ref()],
                )
            };
            let sha_style = attributes(&mono, &truncation);
            let author_style = attributes(&system, &truncation);
            let number_style = attributes(&mono, &trailing);
            let width = self.bounds().size.width;
            let gap = f64::from(GAP_SM);
            let author_left = SHA_WIDTH + gap * 2.0;
            let number_left = width - NUMBER_WIDTH - gap;
            for (index, (sha, author)) in rows.iter().enumerate().take(end).skip(first) {
                let y = top + index as f64 * stride;
                if self.ivars().selected.get() == Some(index + 1) {
                    NSColor::selectedTextBackgroundColor().setFill();
                    NSBezierPath::fillRect(NSRect::new(NSPoint::new(0.0, y), NSSize::new(width, stride)));
                }
                let label_rect = |x, width| NSRect::new(NSPoint::new(x, y), NSSize::new(width, stride));
                unsafe {
                    sha.drawInRect_withAttributes(label_rect(gap, SHA_WIDTH), Some(&sha_style));
                    author.drawInRect_withAttributes(
                        label_rect(author_left, (number_left - author_left - gap).max(0.0)),
                        Some(&author_style),
                    );
                    NSString::from_str(&(index + 1).to_string()).drawInRect_withAttributes(
                        label_rect(number_left, NUMBER_WIDTH), Some(&number_style),
                    );
                }
            }
        }

        #[unsafe(method(mouseDown:))]
        fn select_line(&self, event: &NSEvent) {
            let point = self.convertPoint_fromView(event.locationInWindow(), None);
            let Some(top) = self.source_top() else {
                return;
            };
            let offset = point.y - top;
            let index = (offset / f64::from(CODE_LINE)).floor() as usize;
            if offset >= 0.0 && index < self.ivars().rows.borrow().len()
                && let Some(context) = &self.ivars().context
            {
                context.emit("blameLine", json!(index));
            }
        }

        #[unsafe(method(scrollWheel:))]
        fn scroll_source(&self, event: &NSEvent) {
            if let Some(scroll) = self.scrollView() {
                scroll.scrollWheel(event);
            }
        }
    }

    unsafe impl NSObjectProtocol for BlameRuler {}
);

impl BlameRuler {
    pub(super) fn new(
        scroll: &NSScrollView,
        editor: &NSTextView,
        context: Option<ComponentContext>,
        mtm: MainThreadMarker,
    ) -> Retained<Self> {
        let allocated = Self::alloc(mtm).set_ivars(RulerState {
            context,
            rows: RefCell::new(Vec::new()),
            selected: Cell::new(None),
        });
        let ruler: Retained<Self> = unsafe {
            msg_send![super(allocated), initWithScrollView: scroll, orientation: NSRulerOrientation::VerticalRuler]
        };
        ruler.setClipsToBounds(true);
        ruler.setRuleThickness(ATTRIBUTION_WIDTH + NUMBER_WIDTH);
        ruler.setClientView(Some(editor));
        scroll.setVerticalRulerView(Some(&ruler));
        scroll.setHasVerticalRuler(true);
        scroll.setRulersVisible(true);
        // 原生正文已经安装到主线程上的 NSScrollView。
        if let Some(clip) = unsafe { editor.superview() } {
            clip.setPostsBoundsChangedNotifications(true);
            // 原生滚动仅让归属列重绘，不会写回正文或创建第二个滚动视图。
            unsafe {
                NSNotificationCenter::defaultCenter().addObserver_selector_name_object(
                    ruler.as_ref(),
                    sel!(blameClipBoundsChanged:),
                    Some(NSViewBoundsDidChangeNotification),
                    Some(clip.as_ref()),
                );
            }
        }
        ruler
    }

    pub(super) fn source_top(&self) -> Option<f64> {
        let editor = self.clientView()?.downcast::<NSTextView>().ok()?;
        Some(
            self.convertPoint_fromView(editor.textContainerOrigin(), Some(&editor))
                .y,
        )
    }

    pub(super) fn set_rows(&self, rows: Vec<(String, String)>) {
        self.ivars().rows.replace(
            rows.into_iter()
                .map(|(sha, author)| (NSString::from_str(&sha), NSString::from_str(&author)))
                .collect(),
        );
        self.setNeedsDisplay(true);
    }

    pub(super) fn set_selected(&self, line: Option<usize>) {
        self.ivars().selected.set(line);
        self.setNeedsDisplay(true);
    }
}

#[cfg(debug_assertions)]
impl BlameRuler {
    pub(super) fn verify_drawing_bounds(&self) {
        use nsh_platform_macos::objc2_app_kit::{
            NSBitmapImageRep, NSDeviceRGBColorSpace, NSGraphicsContext,
        };

        let bounds = self.bounds();
        let width = bounds.size.width.ceil() as isize;
        let height = bounds.size.height.ceil() as isize;
        assert!(width > 0 && height > 0);
        let bitmap = unsafe {
            NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
                NSBitmapImageRep::alloc(), std::ptr::null_mut(), width + 32, height + 32, 8, 4, true, false, NSDeviceRGBColorSpace, 0, 0,
            )
        }.unwrap();
        unsafe {
            std::ptr::write_bytes(
                bitmap.bitmapData(),
                0,
                (bitmap.bytesPerRow() * (height + 32)) as usize,
            );
        }
        let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap).unwrap();
        NSGraphicsContext::saveGraphicsState_class();
        NSGraphicsContext::setCurrentContext(Some(&context));
        self.drawHashMarksAndLabelsInRect(NSRect::new(
            NSPoint::ZERO,
            NSSize::new((width + 32) as f64, (height + 32) as f64),
        ));
        NSGraphicsContext::restoreGraphicsState_class();

        assert!(
            bitmap
                .colorAtX_y(width / 2, height / 2)
                .unwrap()
                .alphaComponent()
                > 0.0
        );
        assert_eq!(
            bitmap
                .colorAtX_y(width + 8, height / 2)
                .unwrap()
                .alphaComponent(),
            0.0,
            "a dirty rect wider than the ruler must not paint the editor"
        );
    }
}
