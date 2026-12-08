//! 根组件：窗口属性、主题装载、语言状态与屏幕路由。
//!
//! 一个窗口、多个仓库标签页；屏幕为欢迎页、仓库管理页与工作区。当前只读：
//! 打开/克隆/初始化仓库、按条件筛选历史、多提交对比、查看提交内单文件补丁。
//! 写路径在后续阶段加入。
//!
//! P4 起本文件只留模块声明与根转发：引导在 `app::bootstrap`，主窗口版式在
//! `app::workspace`，菜单、快捷键与窗口函数分别在 `app::{menu, hotkeys, windows}`。

mod acceptance;
mod app;
mod askpass;
mod askpass_helper;
pub mod brand;
mod dates;
mod design;
mod features;
mod filters;
mod i18n;
mod interactions;
mod native;
mod shared;
mod shell;
mod shortcuts;
#[cfg(test)]
mod test_support;
// ui 层已建立；P1–P7 逐组迁入后仍有为后续阶段准备的组件，P8 收尾时
// 全部组件都有使用者，届时删除这条 allow 并保持零警告。
#[allow(dead_code)]
mod ui;
mod widgets;

use nsh_core::prelude::*;

/// 供子模块使用的设计常量。
pub use design::metrics;

pub(crate) use app::Mode;
pub(crate) use app::windows::{persist, window_insets};

/// Run this executable as the lightweight Git/OpenSSH AskPass helper when requested.
pub fn run_askpass_helper() -> Option<i32> {
    return askpass_helper::run_askpass_helper();
}

/// 应用根组件。
#[component]
pub fn App() -> impl IntoElement {
    app::bootstrap::app()
}

/// TSX 界面使用的应用内容；窗口由 `App.tsx` 声明。
#[component(methods = native::app::AppApi)]
pub fn AppContent(_props: AppContentProps, cx: Scope<NoEvent>) -> impl IntoElement {
    app::bootstrap::app_content_for_tsx(
        cx,
        _props.titlebar,
        _props.toolbar,
        _props.banners,
        _props.statusbar,
        _props.right_panel,
        _props.blame_panel,
        _props.commit_panel,
        _props.commit_dialogs,
        _props.settings_general,
        _props.settings_git,
        _props.settings_credentials,
        _props.settings_shortcuts,
        _props.settings_about,
        _props.settings_agent,
        _props.workspace_status,
        _props.refs_sidebar,
        _props.refs_manager,
        _props.refs_dialogs,
        _props.refs_reflog,
        _props.reflog_inspector,
        _props.history_page,
        _props.history_inspector,
        _props.search_palette,
        _props.search_form,
        _props.merge_page,
        _props.children,
    )
}

#[derive(Clone, PartialEq, Props)]
pub struct AppContentProps {
    /// TSX titlebar content mounted above the workspace toolbar.
    pub titlebar: Option<Slot>,
    /// TSX toolbar content mounted between the titlebar and repository banners.
    pub toolbar: Option<Slot>,
    /// TSX repository and operation banners mounted above the three-column workspace.
    pub banners: Option<Slot>,
    /// TSX status bar content mounted at the bottom of the main workspace.
    pub statusbar: Option<Slot>,
    /// TSX page content mounted in the right workspace panel for migrated features.
    pub right_panel: Option<Slot>,
    /// TSX file history mounted in the right panel while Blame is active.
    pub blame_panel: Option<Slot>,
    /// TSX commit form mounted below the native Changes list.
    pub commit_panel: Option<Slot>,
    /// Commit confirmation and log dialogs mounted above the workspace.
    pub commit_dialogs: Option<Slot>,
    /// General settings controls mounted inside the native Settings window.
    pub settings_general: Option<Slot>,
    /// Git settings controls mounted inside the native Settings window.
    pub settings_git: Option<Slot>,
    /// Credentials and tools settings controls mounted inside the native Settings window.
    pub settings_credentials: Option<Slot>,
    /// Shortcut settings controls mounted inside the native Settings window.
    pub settings_shortcuts: Option<Slot>,
    /// About settings controls mounted inside the native Settings window.
    pub settings_about: Option<Slot>,
    /// Agent settings controls mounted inside the native Settings window.
    pub settings_agent: Option<Slot>,
    /// TSX-owned empty, loading and repository error states in the workspace center.
    pub workspace_status: Option<Slot>,
    /// TSX ref tree mounted in the workspace's left sidebar.
    pub refs_sidebar: Option<Slot>,
    /// TSX management table mounted in the Refs center column.
    pub refs_manager: Option<Slot>,
    /// TSX owner of the Refs delete and push confirmation dialogs.
    pub refs_dialogs: Option<Slot>,
    /// TSX Reflog list mounted in the Refs center column.
    pub refs_reflog: Option<Slot>,
    /// TSX Reflog commit and file inspector mounted in the workspace right panel.
    pub reflog_inspector: Option<Slot>,
    /// TSX History list mounted in the workspace center column.
    pub history_page: Option<Slot>,
    /// TSX selected commit details and file list mounted in the right panel.
    pub history_inspector: Option<Slot>,
    /// TSX command palette mounted in the main window.
    pub search_palette: Option<Slot>,
    /// TSX Search form mounted in the main window.
    pub search_form: Option<Slot>,
    /// TSX conflict resolver mounted above the complete workspace.
    pub merge_page: Option<Slot>,
    /// TSX pages mounted in the workspace's center column; Welcome may cover the window.
    pub children: Children,
}

#[derive(Clone, PartialEq, Props)]
pub struct BrandMarkProps {
    /// Brand image edge length in points.
    pub size: Option<f32>,
}

/// App icon artwork rendered by the existing native asset view.
#[component]
pub fn BrandMark(props: BrandMarkProps) -> impl IntoElement {
    ui::icon::brand_mark(props.size.unwrap_or(36.0))
}

/// AppKit-backed diff surfaces retained for projected editors and media previews.
#[component]
pub fn NativeChangesSurface() -> impl IntoElement {
    app::workspace::native_changes_surface()
}

/// History 检查器包含选中提交的变更文件与版本文件树。
#[component]
pub fn NativeHistoryInspector() -> impl IntoElement {
    app::workspace::native_history_inspector()
}

/// AppKit-backed file preview retained for History diffs.
#[component]
pub fn NativeHistoryPreviewSurface() -> impl IntoElement {
    app::workspace::native_history_preview_surface()
}

/// History 版本文件预览层。
#[component]
pub fn NativeHistorySnapshotPreview() -> impl IntoElement {
    app::workspace::native_history_snapshot_preview()
}

/// AppKit-backed file preview retained for Reflog diffs.
#[component]
pub fn NativeReflogPreviewSurface() -> impl IntoElement {
    app::workspace::native_reflog_preview_surface()
}

/// 由 `nsh.json` 的应用显示名称创建窗口标题。
#[module]
pub struct Brand;

#[module]
impl Brand {
    /// 当前应用显示名称。
    pub fn product_name() -> String {
        brand::PRODUCT_NAME.to_owned()
    }
}

/// NSH 原生模块入口：注册本 crate 的组件。
///
/// `#[native_module]` 必须在 crate 根（NSH 的生成代码按 `crate::__nsh_native_module`
/// 调用）。
#[native_module("app/native")]
fn native(registry: &mut Registry) {
    registry.assets(assets!());
    registry
        .register::<AppContent>()
        .module::<Brand>()
        .register::<native::icon::Icon>()
        .register::<native::blame_text::BlameSource>()
        .register::<BrandMark>()
        .register::<NativeChangesSurface>()
        .register::<NativeHistoryInspector>()
        .register::<NativeHistoryPreviewSurface>()
        .register::<NativeHistorySnapshotPreview>()
        .register::<NativeReflogPreviewSurface>();
    app::hotkeys::register(registry);
}

#[nsh_core::element::native_components(macos)]
fn native_previews(components: &nsh_platform_macos::Components) {
    ui::file_preview::register(components);
    ui::projected_text::register(components);
}

#[cfg(all(target_os = "macos", debug_assertions))]
#[doc(hidden)]
pub fn verify_projected_text_on_main_thread() {
    ui::projected_text::verify_on_main_thread();
}
