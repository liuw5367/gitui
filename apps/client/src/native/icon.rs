//! TSX 用的原生 SVG 图标入口，复用客户端现有图标路径与主题语义色。

use crate::design;
use nsh_core::prelude::*;

#[derive(Clone, PartialEq, Props)]
pub struct IconProps {
    /// `src/design/icons.rs` 中登记的图标名。
    pub name: String,
    /// 图标边长，单位为 points。
    pub size: Option<f32>,
    /// 主题颜色语义：primary、secondary、muted、danger、success、warning 或 branch。
    pub tone: Option<String>,
}

#[component]
/// Native path icon backed by the client's shared SVG sprite.
pub fn Icon(props: IconProps) -> impl IntoElement {
    let points = props.size.unwrap_or(16.0);
    let foreground = match props.tone.as_deref() {
        Some("secondary") => design::text2(),
        Some("muted") => design::text3(),
        Some("danger") => design::danger(),
        Some("success") => design::add_fg(),
        Some("warning") => design::warn(),
        Some("branch") => design::branch_fg(),
        Some("accent") => design::accent(),
        _ => design::text(),
    };
    let mut holder = view().w(px(points)).h(px(points)).flex_shrink_0();
    debug_assert!(
        design::icons::icon(&props.name).is_some(),
        "图标名不存在：{}（可用名字见 design/icons.rs）",
        props.name
    );
    if let Some(source) = design::icons::icon(&props.name) {
        holder = holder.child(
            svg(source)
                .w(px(points))
                .h(px(points))
                .text_color(move || foreground),
        );
    }
    return holder;
}
