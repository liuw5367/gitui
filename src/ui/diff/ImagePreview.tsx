import { t } from "../../settings/i18n";
import { Image, Scroll, signal, View } from "nsh";
import type { MediaSide } from "../../git/media";
import { colors } from "../../design/theme";
import { Button, Label } from "../Controls";

const scales = [0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

function Pane(p: { file: MediaSide; scale: number }) {
  const failed = signal(false);
  const size = () => p.file.size ?? 0;
  const bytes = () => (size() < 1024 ? size() + " B" : (size() / 1024).toFixed(1) + " KiB");
  return (
    <View class="flex-1" style={{ backgroundColor: colors().sidebar }}>
      <View
        class="flex-row items-center px-2 gap-2"
        style={{ height: 26, backgroundColor: colors().toolbar }}
      >
        <Label text={t(p.file.label)} size="meta" bold grow />
        <If when={p.file.width}>
          <Label text={p.file.width + " × " + p.file.height} size="small" mono />
        </If>
        <If when={p.file.size !== undefined}>
          <Label text={bytes()} size="small" tone="muted" />
        </If>
      </View>
      <If
        when={p.file.src && !failed()}
        else={
          <View class="flex-1 items-center justify-center">
            <Label text={t(p.file.message ?? "Cannot display image")} tone="muted" />
          </View>
        }
      >
        <If
          when={p.scale === 0}
          else={
            <Scroll class="flex-1">
              <Scroll horizontal style={{ height: (p.file.height ?? 0) * p.scale }}>
                <Image
                  src={p.file.src}
                  onError={() => failed.set(true)}
                  style={{
                    width: (p.file.width ?? 0) * p.scale,
                    height: (p.file.height ?? 0) * p.scale,
                  }}
                />
              </Scroll>
            </Scroll>
          }
        >
          <View class="flex-1 p-2">
            <Image
              class="flex-1"
              src={p.file.src}
              style={{ objectFit: "contain" }}
              onError={() => failed.set(true)}
            />
          </View>
        </If>
      </If>
    </View>
  );
}

export function ImagePreview(p: {
  files: MediaSide[];
  initial: number;
  reload: (zoom: number) => void;
}) {
  const zoom = signal(p.initial);
  function change(next: number) {
    // 只有离开缩略图模式时才需要原图。返回 Fit 时释放大图引用。
    if ((next >= 0 && p.files.some((f) => f.reduced)) || (next < 0 && p.initial >= 0))
      p.reload(next);
    else zoom.set(next);
  }
  const scale = () => scales[zoom()] ?? 0;
  return (
    <View class="flex-1">
      <View class="flex-row gap-1 flex-1" style={{ backgroundColor: colors().line }}>
        <Each of={p.files}>{(file) => <Pane file={file()} scale={scale()} />}</Each>
      </View>
      <View class="flex-row px-2 items-center gap-1" style={{ backgroundColor: colors().toolbar }}>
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
        <Button label="Fit" selected={!scale()} action={() => change(-1)} />
        <Button label="Actual size" action={() => change(4)} />
        <Button
          compact
          icon="Minus"
          label="Zoom out"
          disabled={zoom() === 0}
          action={() => change((zoom() < 0 ? 4 : zoom()) - 1)}
        />
        <Label text={scale() ? scale() * 100 + "%" : t("Auto")} mono size="small" />
        <Button
          compact
          icon="Plus"
          label="Zoom in"
          disabled={zoom() === scales.length - 1}
          action={() => change((zoom() < 0 ? 4 : zoom()) + 1)}
        />
      </View>
    </View>
  );
}
