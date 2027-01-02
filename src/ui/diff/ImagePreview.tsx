import { primaryModifier } from "../../platform";
import { t } from "../../settings/i18n";
import { ImageSurface, type Offset } from "./ImageSurface";
import { cleanup, signal, View } from "nsh";
import type { MediaSide } from "../../git/media";
import { colors } from "../../design/theme";
import { Button, Label } from "../Controls";
import { formatBytes } from "../files/editorStatus";
import { StatusIcon } from "../files/StatusBar";

import { scales, zoomStep } from "./imageScale";

export interface ImageView {
  files: () => MediaSide[];
  mode: () => string;
  cycleMode: () => void;
  linked: () => boolean;
  toggleLinked: () => void;
  zoom: () => number;
  scale: () => number;
  actual: () => number;
  pair: () => boolean;
  narrow: () => boolean;
  toggle: () => void;
  step: (direction: number) => void;
  meta: () => string;
}

export function mediaDescription(files: MediaSide[]) {
  if (!files.length) return t("Image");
  const multiple = files.length > 1;
  const describe = (file: MediaSide) =>
    [
      multiple && file.label ? t(file.label) : "",
      file.format || (!multiple ? t("Image") : ""),
      file.width && file.height ? file.width + " × " + file.height : "",
      file.size !== undefined ? formatBytes(file.size) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const body = files.map(describe).join(" → ");
  return (files.length === 1 && files[0].unchanged ? t("Image unchanged") + " · " : "") + body;
}

function Pane(p: {
  file: MediaSide;
  second?: MediaSide;
  mode: string;
  scale: number;
  offset: Offset;
  move: (pos: Offset) => void;
  fit: (scale: number) => void;
  toggle: () => void;
  chrome: boolean;
  divider: boolean;
}) {
  const failed = signal(false);
  const width = signal(320);
  return (
    <View
      class="flex-1 min-w-0"
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={{
        backgroundColor: p.chrome ? colors().sidebar : colors().canvas,
        borderLeftWidth: p.divider ? 1 : 0,
        borderLeftColor: colors().line,
      }}
    >
      <If when={p.chrome}>
        <View
          class="flex-row items-center px-2 gap-2"
          style={{ height: 26, backgroundColor: colors().toolbar }}
        >
          <Label
            text={
              (p.file.unchanged ? t("Image unchanged") + " · " : "") +
              t(p.file.label) +
              (p.second ? " → " + t(p.second.label) : "")
            }
            size="meta"
            bold
            grow
          />
          <If when={p.file.width}>
            <Label text={p.file.width + " × " + p.file.height} size="small" mono />
          </If>
          <If when={width() >= 240 && p.file.size !== undefined}>
            <Label text={formatBytes(p.file.size ?? 0)} size="small" tone="muted" />
          </If>
        </View>
      </If>
      <If
        when={p.file.src && !failed()}
        else={
          <View class="flex-1 items-center justify-center">
            <Label text={t(p.file.message ?? "Cannot display image")} tone="muted" />
          </View>
        }
      >
        <ImageSurface
          file={p.file}
          second={p.second}
          mode={p.mode}
          scale={p.scale}
          offset={p.offset}
          move={p.move}
          fit={p.fit}
          toggle={p.toggle}
          fail={() => failed.set(true)}
        />
      </If>
    </View>
  );
}

export function ImagePreview(p: {
  files: MediaSide[];
  initial: number;
  reload: (zoom: number) => void;
  chrome?: boolean;
  onView?: (view: ImageView | null) => void;
}) {
  const mode = signal("Side by Side"),
    linked = signal(true);
  const offsets = [signal({ x: 0, y: 0 }), signal({ x: 0, y: 0 })];
  const pair = () => p.files.length === 2 && p.files.every((f) => !!f.src);
  const zoom = signal(p.initial);
  const fitted = [signal(1), signal(1)];
  const width = signal(800);
  const narrow = () => width() < 600;
  function change(next: number) {
    // 只有离开缩略图模式时才需要原图。返回 Fit 时释放大图引用。
    if ((next >= 0 && p.files.some((f) => f.reduced)) || (next < 0 && p.initial >= 0))
      p.reload(next);
    else zoom.set(next);
  }
  const scale = () => scales[zoom()] ?? 0;
  const actual = () =>
    scale() ||
    (pair() && mode() === "Side by Side" ? Math.min(fitted[0](), fitted[1]()) : fitted[0]());
  function step(direction: number) {
    if (direction < 0 && actual() <= scales[0]) return;
    change(zoomStep(actual(), direction));
  }
  const showChrome = () => p.chrome !== false;
  const toggle = () => change(scale() ? -1 : 4);
  const view: ImageView = {
    files: () => p.files,
    mode,
    cycleMode: () =>
      mode.set(
        mode() === "Side by Side" ? "Swipe" : mode() === "Swipe" ? "Overlay" : "Side by Side",
      ),
    linked,
    toggleLinked: () => {
      if (!linked()) offsets[1].set(offsets[0]());
      linked.set(!linked());
    },
    zoom,
    scale,
    actual,
    pair,
    narrow,
    toggle,
    step,
    meta: () => mediaDescription(p.files),
  };
  if (p.onView) {
    p.onView(view);
    cleanup(() => p.onView?.(null));
  }
  return (
    <View
      class="flex-1"
      onLayout={(e) => width.set(e.bounds.size.width)}
      onKeyDown={(e) => {
        if (!primaryModifier(e.modifiers)) return;
        if (e.key === "0") change(-1);
        if (e.key === "+" || e.key === "=") step(1);
        if (e.key === "-") step(-1);
      }}
    >
      <View class="flex-row flex-1">
        <Each of={mode() === "Side by Side" ? p.files : p.files.slice(0, 1)}>
          {(file, index) => (
            <Pane
              file={file()}
              scale={scale()}
              mode={mode()}
              second={mode() === "Side by Side" ? undefined : p.files[1]}
              offset={offsets[index()]()}
              move={(pos) => {
                offsets[index()].set(pos);
                if (linked()) offsets[1 - index()].set(pos);
              }}
              fit={(value) => fitted[index()].set(value)}
              toggle={toggle}
              chrome={showChrome()}
              divider={mode() === "Side by Side" && index() > 0}
            />
          )}
        </Each>
      </View>
      <If when={showChrome()}>
        <View
          class="flex-row flex-wrap px-2 items-center gap-1"
          style={{ backgroundColor: colors().toolbar }}
        >
          <Label
            text={
              p.files
                .map((f) => f.format)
                .filter(Boolean)
                .join(" → ") || t("Image")
            }
            size="meta"
            grow
            tone="muted"
          />
          <If when={pair()}>
            <Button
              small
              compact={narrow()}
              icon={
                narrow()
                  ? mode() === "Side by Side"
                    ? "Columns2"
                    : mode() === "Swipe"
                      ? "GitCompare"
                      : "Layers"
                  : undefined
              }
              label={mode()}
              action={() =>
                mode.set(
                  mode() === "Side by Side"
                    ? "Swipe"
                    : mode() === "Swipe"
                      ? "Overlay"
                      : "Side by Side",
                )
              }
            />
            <If when={mode() === "Side by Side"}>
              <Button
                small
                compact={narrow()}
                icon={narrow() ? "UnfoldVertical" : undefined}
                label="Sync pan"
                selected={linked()}
                action={() => {
                  if (!linked()) offsets[1].set(offsets[0]());
                  linked.set(!linked());
                }}
              />
            </If>
          </If>
          <Button
            compact={narrow()}
            icon={narrow() ? (scale() ? "Maximize2" : "Square") : undefined}
            label={scale() ? "Fit" : "Actual size"}
            action={toggle}
          />
          <Button
            compact
            icon="Minus"
            label="Zoom out"
            disabled={actual() <= scales[0]}
            action={() => step(-1)}
          />
          <Label text={scale() ? scale() * 100 + "%" : t("Auto")} mono size="small" />
          <Button
            compact
            icon="Plus"
            label="Zoom in"
            disabled={zoom() === scales.length - 1}
            action={() => step(1)}
          />
        </View>
      </If>
    </View>
  );
}

// 状态栏里的紧凑视图控制，复用图片预览的缩放、适应与对比模式状态。
export function ImageViewBar(p: { view: ImageView }) {
  const v = p.view;
  return (
    <View class="flex-row items-center gap-1">
      <If when={v.pair()}>
        <StatusIcon
          icon={
            v.mode() === "Side by Side"
              ? "Columns2"
              : v.mode() === "Swipe"
                ? "GitCompare"
                : "Layers"
          }
          label={v.mode()}
          onPress={v.cycleMode}
        />
        <If when={v.mode() === "Side by Side"}>
          <StatusIcon
            icon="UnfoldVertical"
            label="Sync pan"
            selected={v.linked()}
            onPress={v.toggleLinked}
          />
        </If>
      </If>
      <StatusIcon
        icon={v.scale() ? "Maximize2" : "Square"}
        label={v.scale() ? "Fit" : "Actual size"}
        onPress={v.toggle}
      />
      <StatusIcon
        icon="Minus"
        label="Zoom out"
        disabled={v.actual() <= scales[0]}
        onPress={() => v.step(-1)}
      />
      <Label text={v.scale() ? v.scale() * 100 + "%" : t("Auto")} mono size="meta" tone="muted" />
      <StatusIcon
        icon="Plus"
        label="Zoom in"
        disabled={v.zoom() === scales.length - 1}
        onPress={() => v.step(1)}
      />
    </View>
  );
}
