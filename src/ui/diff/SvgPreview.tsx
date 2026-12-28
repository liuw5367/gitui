import { computed, effect, signal } from "nsh";
import type { MediaSide } from "../../git/media";
import { ImagePreview, type ImageView } from "./ImagePreview";

export function svgPath(path: string) {
  return path.toLowerCase().endsWith(".svg");
}

// 只把静态几何图元交给原生图片控件，不处理脚本、样式表、实体和外部资源。
export function staticSvg(text: string, label: string): MediaSide {
  const invalid = { label, format: "SVG", message: "Unsupported SVG · view source" };
  // 跳过文件开头的 XML 声明；禁止后续处理指令、实体及 CSS 转义。
  const svg = text.trim().replace(/^<\?xml\s[^?]*\?>\s*/i, "");
  if (svg.length > 524288 || !svg.startsWith("<svg") || /[&\\]|<\?|<!|@/.test(svg)) return invalid;
  // 仅接受本地颜色渐变的 url(#id)，拒绝事件处理器和任何超链接。
  if (/\bon[a-z]+\s*=|href\s*=|style\s*=|url\s*\((?!#[a-z0-9_-]+\))/i.test(svg)) return invalid;
  const allowed = new Set([
    "svg",
    "g",
    "path",
    "rect",
    "line",
    "circle",
    "ellipse",
    "polygon",
    "polyline",
    "defs",
    "linearGradient",
    "radialGradient",
    "stop",
    "title",
    "desc",
    "text",
    "tspan",
  ]);
  let count = 0;
  // 扫描起始与结束标签，不允许嵌套图片、动画、滤镜、外部文档或引用递归。
  for (const part of svg.split("<").slice(1)) {
    const name = part.match(/^\/?([a-zA-Z]+)(?:\s|\/?>)/)?.[1];
    if (!name || !allowed.has(name) || ++count > 5000) return invalid;
  }
  const header = svg.slice(0, svg.indexOf(">"));
  // 读取根节点的整数字段或带小数的像素尺寸，缺失时使用 viewBox 宽高。
  const view = header
    .match(/\sviewBox\s*=\s*["']([^"']+)["']/)?.[1]
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const width = Number(
    header.match(/\swidth\s*=\s*["']([\d.]+)(?:px)?["']/)?.[1] ?? view?.[2] ?? 300,
  );
  const height = Number(
    header.match(/\sheight\s*=\s*["']([\d.]+)(?:px)?["']/)?.[1] ?? view?.[3] ?? 150,
  );
  if (!(width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 12000000))
    return invalid;
  return {
    label,
    width,
    height,
    format: "SVG",
    src: "data:image/svg+xml," + encodeURIComponent(svg),
  };
}
export function SvgPreview(p: {
  text: string;
  label: string;
  chrome?: boolean;
  onView?: (view: ImageView | null) => void;
}) {
  const body = signal(p.text);
  effect(() => {
    const next = p.text;
    const timer = setTimeout(() => body.set(next), 200);
    return () => clearTimeout(timer);
  });
  const files = computed(() => [staticSvg(body(), p.label)]);
  return (
    <ImagePreview
      files={files()}
      initial={-1}
      reload={() => {}}
      chrome={p.chrome}
      onView={p.onView}
    />
  );
}
