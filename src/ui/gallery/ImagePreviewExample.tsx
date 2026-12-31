import { View } from "nsh";
import { ImagePreview } from "../diff/ImagePreview";
import { staticSvg } from "../diff/SvgPreview";
export function ImagePreviewExample() {
  const files = ["#7357e4", "#159473"].map((color, i) =>
    staticSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><rect x="12" y="12" width="216" height="216" rx="48" fill="' +
        color +
        '"/><path d="M65 65 H175 L65 175 H175" stroke="white" stroke-width="20" fill="none"/></svg>',
      i ? "Working Tree" : "HEAD",
    ),
  );
  return (
    <View class="gap-3">
      <View style={{ height: 400 }}>
        <ImagePreview files={files} initial={-1} reload={() => {}} />
      </View>
    </View>
  );
}
