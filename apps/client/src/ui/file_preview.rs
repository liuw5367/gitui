//! Diff 和历史文件树共享的只读文件预览。
use crate::shared::file_preview::{Content, PreviewPath};
use crate::{i18n, ui};
use nsh_core::prelude::*;
use std::{path::Path, sync::Arc};

pub(crate) fn status(language: Signal<SharedString>, key: &'static str) -> AnyElement {
    view()
        .w_full()
        .flex_1()
        .min_h_0()
        .items_center()
        .justify_center()
        .child(
            text(move || i18n::t(language.get().as_str(), key))
                .text_size(px(ui::SECONDARY))
                .text_color(crate::design::text2),
        )
        .into_element()
}

pub(crate) fn content(
    file_name: String,
    content: Content,
    language: Signal<SharedString>,
) -> AnyElement {
    match content {
        Content::Text(value) => ui::text_input::code_view(file_name, value, "").into_element(),
        Content::File(file) => {
            #[cfg(target_os = "macos")]
            return macos::view_file(file, language);
            #[cfg(not(target_os = "macos"))]
            return status(language, "files.snapshotBinary");
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use nsh_platform_macos::{
        ComponentContext, Components, NativeComponent,
        objc2::{
            AnyThread, MainThreadMarker, MainThreadOnly, class, msg_send,
            rc::{Allocated, Retained},
            runtime::{AnyObject, Bool},
        },
        objc2_app_kit::{NSAutoresizingMaskOptions, NSImage, NSImageScaling, NSView},
        objc2_foundation::{NSRect, NSString, NSURL},
    };

    #[link(name = "Quartz", kind = "framework")]
    #[link(name = "UniformTypeIdentifiers", kind = "framework")]
    unsafe extern "C" {}

    const COMPONENT: &str = "gitui/file-preview";

    fn file_url(path: &Path) -> Retained<NSURL> {
        NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()))
    }

    fn system_type(path: &Path) -> Option<Retained<AnyObject>> {
        let extension = path.extension()?.to_str()?;
        // UTType methods return Objective-C objects retained by objc2.
        unsafe {
            msg_send![class!(UTType), typeWithFilenameExtension: &*NSString::from_str(extension)]
        }
    }

    fn type_conforms(actual: Option<&AnyObject>, identifier: &str) -> bool {
        let Some(actual) = actual else {
            return false;
        };
        unsafe {
            let base: Option<Retained<AnyObject>> =
                msg_send![class!(UTType), typeWithIdentifier: &*NSString::from_str(identifier)];
            base.is_some_and(|base| {
                let conforms: Bool = msg_send![actual, conformsToType: &*base];
                conforms.as_bool()
            })
        }
    }

    fn has_document_type(kind: Option<&AnyObject>) -> bool {
        kind.is_some_and(|kind| unsafe {
            let dynamic: Bool = msg_send![kind, isDynamic];
            let identifier: Retained<NSString> = msg_send![kind, identifier];
            !dynamic.as_bool()
                && !matches!(
                    identifier.to_string().as_str(),
                    "public.data"
                        | "public.item"
                        | "public.html"
                        | "public.xhtml"
                        | "com.apple.webarchive"
                )
        })
    }

    pub(super) fn view_file(file: Arc<PreviewPath>, language: Signal<SharedString>) -> AnyElement {
        let path = file.path.to_string_lossy().into_owned();
        let failed = signal(false);
        let player = type_conforms(system_type(&file.path).as_deref(), "public.movie");
        view()
            .w_full()
            .flex_1()
            .min_h_0()
            .min_w_0()
            .overflow_hidden()
            .child(dynamic(move || -> AnyElement {
                if failed.get() {
                    return status(language, "files.snapshotBinary");
                }
                // 此视图闭包持有文件，播放器和 Quick Look 销毁后再清理提交内容。
                if player {
                    return video_preview(file.clone(), failed);
                }
                native(COMPONENT)
                    .w_full()
                    .h_full()
                    .prop("path", serde_json::Value::String(path.clone()))
                    .on_native_event(move |_: &nsh_core::element::NativeEvent| failed.set(true))
                    .into_element()
            }))
            .into_element()
    }

    fn video_preview(file: Arc<PreviewPath>, failed: Signal<bool>) -> AnyElement {
        let available = signal((0.0_f32, 0.0_f32));
        let dimensions = signal(None::<(f32, f32)>);
        let url = file_url(&file.path)
            .absoluteString()
            .map(|value| value.to_string())
            .unwrap_or_default();
        let fitted = move || {
            let (max_width, max_height) = available.get();
            let Some((width, height)) = dimensions.get() else {
                return (max_width, max_height);
            };
            let scale = 1.0_f32.min(max_width / width).min(max_height / height);
            (width * scale, height * scale)
        };
        view()
            .w_full()
            .h_full()
            .items_center()
            .justify_center()
            .overflow_hidden()
            .on_layout(move |bounds: &Bounds<Points>| {
                let next = (bounds.size.width.0, bounds.size.height.0);
                if available.get_untracked() != next {
                    available.set(next);
                }
            })
            .child(
                video(url)
                    .w(move || px(fitted().0))
                    .h(move || px(fitted().1))
                    .paused(true)
                    .controls(true)
                    .on_load(move |info: &nsh_core::element::VideoInfo| {
                        let size = (info.size.width.0 as f32, info.size.height.0 as f32);
                        if size.0 > 0.0 && size.1 > 0.0 {
                            dimensions.set(Some(size));
                        }
                    })
                    .on_error(move |_: &str| failed.set(true)),
            )
            .into_element()
    }

    struct PreviewView {
        host: Retained<NSView>,
        quick_look: Option<Retained<NSView>>,
        context: ComponentContext,
    }

    impl PreviewView {
        fn clear(&mut self) {
            if let Some(preview) = self.quick_look.take() {
                // QLPreviewView requires close when detached before its window.
                unsafe {
                    let _: () = msg_send![&*preview, close];
                }
            }
            for child in self.host.subviews().iter() {
                child.removeFromSuperview();
            }
        }

        fn install(&self, child: &NSView) {
            child.setFrame(self.host.bounds());
            child.setAutoresizingMask(
                NSAutoresizingMaskOptions::ViewWidthSizable
                    | NSAutoresizingMaskOptions::ViewHeightSizable,
            );
            self.host.addSubview(child);
        }
    }

    impl Drop for PreviewView {
        fn drop(&mut self) {
            self.clear();
        }
    }

    impl NativeComponent for PreviewView {
        fn view(&self) -> Retained<NSView> {
            self.host.clone()
        }

        fn set_prop(&mut self, name: &str, value: Option<&serde_json::Value>) {
            if name != "path" {
                return;
            }
            self.clear();
            let Some(path) = value.and_then(|value| value.as_str()).map(Path::new) else {
                return;
            };
            let file = NSString::from_str(&path.to_string_lossy());
            // PDF 也能被 NSImage 解码。保留 PDF 的系统翻页能力。
            let kind = system_type(path);
            if !type_conforms(kind.as_deref(), "com.adobe.pdf")
                && let Some(image) = NSImage::initWithContentsOfFile(NSImage::alloc(), &file)
                && image.isValid()
            {
                // NSImageView is available on macOS but is outside NSH's objc2 feature set.
                let view: Retained<NSView> = unsafe {
                    let allocated: Allocated<NSView> = msg_send![class!(NSImageView), alloc];
                    let view: Retained<NSView> =
                        msg_send![allocated, initWithFrame: self.host.bounds()];
                    let _: () = msg_send![&*view, setImage: &*image];
                    let _: () =
                        msg_send![&*view, setImageScaling: NSImageScaling::ScaleProportionallyDown];
                    let _: () = msg_send![&*view, setAnimates: true];
                    view
                };
                self.install(&view);
                return;
            }
            if !has_document_type(kind.as_deref()) {
                self.context.emit("unavailable", serde_json::Value::Null);
                return;
            }
            // Quartz 提供 QLPreviewView 和 NSURL 的 QLPreviewItem 实现。
            // 用 AppKit 容器承载它，NSH 负责外层布局与生命周期。
            let preview: Option<Retained<NSView>> = unsafe {
                let allocated: Allocated<NSView> = msg_send![class!(QLPreviewView), alloc];
                msg_send![allocated, initWithFrame: self.host.bounds(), style: 0_usize]
            };
            let Some(preview) = preview else {
                self.context.emit("unavailable", serde_json::Value::Null);
                return;
            };
            let url = file_url(path);
            unsafe {
                let _: () = msg_send![&*preview, setShouldCloseWithWindow: false];
                let _: () = msg_send![&*preview, setAutostarts: false];
                let _: () = msg_send![&*preview, setPreviewItem: &*url];
            }
            self.install(&preview);
            self.quick_look = Some(preview);
        }
    }

    pub(crate) fn register(components: &Components) {
        components.register(
            COMPONENT,
            std::rc::Rc::new(|context| {
                let mtm = MainThreadMarker::new()
                    .expect("macOS native components are mounted on the main thread");
                Box::new(PreviewView {
                    host: NSView::initWithFrame(NSView::alloc(mtm), NSRect::default()),
                    quick_look: None,
                    context,
                })
            }),
        );
    }
}

#[cfg(target_os = "macos")]
pub(crate) use macos::register;
