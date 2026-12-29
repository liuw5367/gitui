import { fitScale } from "./imageScale";
import { Canvas, colorScheme, effect, Image, signal, View } from "nsh";
import { colors } from "../../design/theme";
import type { MediaSide } from "../../git/media";

export type Offset = { x: number; y: number };
export function ImageSurface(p: {
  file: MediaSide;
  second?: MediaSide;
  mode: string;
  scale: number;
  offset: Offset;
  move: (pos: Offset) => void;
  fit: (scale: number) => void;
  toggle: () => void;
  fail: () => void;
}) {
  const size = signal({ width: 0, height: 0 });
  effect(() => {
    const { width, height } = size();
    if (width && height)
      p.fit(
        fitScale(
          width,
          height,
          Math.max(p.file.width ?? 1, p.second?.width ?? 1),
          Math.max(p.file.height ?? 1, p.second?.height ?? 1),
        ),
      );
  });
  const fraction = signal(0.5);
  let last: Offset | undefined;
  let adjusting: boolean | undefined;
  const bounds = () => {
    const width = Math.max(p.file.width ?? 1, p.second?.width ?? 1),
      height = Math.max(p.file.height ?? 1, p.second?.height ?? 1);
    const scale = p.scale || fitScale(size().width, size().height, width, height);
    const w = width * scale,
      h = height * scale;
    const dx = Math.max(0, (w - size().width) / 2),
      dy = Math.max(0, (h - size().height) / 2);
    return {
      scale,
      w,
      h,
      dx,
      dy,
      left: Math.round((size().width - w) / 2 + dx * p.offset.x),
      top: Math.round((size().height - h) / 2 + dy * p.offset.y),
    };
  };
  // 同步相对位置，不转发原生滚动事件；不同尺寸的图片都能到达边缘。
  function pan(x: number, y: number) {
    const { dx, dy } = bounds();
    const clamp = (n: number) => Math.min(1, Math.max(-1, n));
    p.move({ x: dx ? clamp(p.offset.x + x / dx) : 0, y: dy ? clamp(p.offset.y + y / dy) : 0 });
  }
  const divider = () => fraction() * size().width;
  function layer(file: MediaSide) {
    return (
      <Image
        src={file.src!}
        onError={p.fail}
        style={{
          position: "absolute",
          left: bounds().left,
          top: bounds().top,
          width: (file.width ?? 1) * bounds().scale,
          height: (file.height ?? 1) * bounds().scale,
        }}
      />
    );
  }
  return (
    <View
      class="flex-1"
      focusable
      style={{ overflow: "hidden" }}
      onLayout={(e) => {
        size.set(e.bounds.size);
      }}
      onPress={(e) => {
        if (e.clickCount === 2) p.toggle();
      }}
      onWheel={(e) => {
        const k = e.deltaMode === "lines" ? 24 : 1;
        pan(-e.delta.x * k, -e.delta.y * k);
      }}
      onMouseLeave={() => {
        last = undefined;
        adjusting = undefined;
      }}
      onMouseUp={() => {
        adjusting = undefined;
        last = undefined;
      }}
      onMouseMove={(e) => {
        if (e.pressedButton === "left") {
          // 一次拖动只决定一次操作，平移经过分割线时不会突然改成调整透明度。
          if (adjusting === undefined)
            adjusting = !!p.second && Math.abs((last ?? e.position).x - divider()) < 10;
          if (adjusting)
            fraction.set(Math.max(0, Math.min(1, e.position.x / Math.max(1, size().width))));
          else if (last) pan(e.position.x - last.x, e.position.y - last.y);
        } else adjusting = undefined;
        last = e.position;
      }}
    >
      <Canvas
        class="flex-1"
        draw={(ctx, { width, height }) => {
          const { w, h, left, top } = bounds();
          const dark = colorScheme() === "dark";
          ctx.fillStyle = dark ? "#292B2F" : "#E7E8EA";
          ctx.fillRect(0, 0, width, height);
          // 在图片边缘外绘制一圈，保持透明度和原始像素不变。
          ctx.fillStyle = dark ? "#74777B" : "#ADB1B6";
          ctx.fillRect(left - 1, top - 1, w + 2, h + 2);
          ctx.fillStyle = dark ? "#35373B" : "#F1F2F3";
          ctx.fillRect(left, top, w, h);
          ctx.fillStyle = dark ? "#414348" : "#DDDFE2";
          // 只绘制视口以内的格子，放大原图时仍然维持 8 点间距。
          for (let y = Math.max(0, Math.floor(-top / 8)); y * 8 < Math.min(h, height - top); y++)
            for (let x = Math.max(0, Math.floor(-left / 8)); x * 8 < Math.min(w, width - left); x++)
              if ((x + y) % 2)
                ctx.fillRect(
                  left + x * 8,
                  top + y * 8,
                  Math.min(8, w - x * 8),
                  Math.min(8, h - y * 8),
                );
        }}
      />
      {layer(p.file)}
      <If when={p.second}>
        {(file) => (
          <View
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              height: size().height,
              width: p.mode === "Swipe" ? divider() : size().width,
              overflow: "hidden",
              opacity: p.mode === "Overlay" ? fraction() : 1,
            }}
          >
            {layer(file())}
          </View>
        )}
      </If>
      <If when={p.second}>
        <View
          style={{
            position: "absolute",
            top: 0,
            left: divider() - 1,
            width: 2,
            height: p.mode === "Swipe" ? size().height : 16,
            backgroundColor: colors().accent,
          }}
        />
      </If>
    </View>
  );
}
