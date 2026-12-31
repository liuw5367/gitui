import { signal, View } from "nsh";
import { Label } from "../Controls";
import { DocumentModes, type DocumentMode } from "../files/DocumentModes";
import { Editor } from "nsh/base";
import { SvgPreview } from "../diff/SvgPreview";
export function SVGPreviewExample() {
  const mode = signal<DocumentMode>("Split");
  const text = signal(
    '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="180">\n<circle cx="110" cy="90" r="72" fill="#6454E8"/>\n<path d="M70 90 L100 120 L152 62" stroke="white" stroke-width="12" fill="none"/>\n</svg>',
  );
  return (
    <View class="gap-3">
      <DocumentModes wide mode={mode()} change={(v) => mode.set(v)} />
      <View class="flex-row gap-2" style={{ height: 380 }}>
        <If when={mode() !== "Preview"}>
          <Editor
            class="flex-1"
            accessibilityLabel="Example source"
            value={text()}
            onChange={(e) => text.set(e.value)}
            softWrap
          />
        </If>
        <If when={mode() !== "Code"}>
          <View class="flex-1">
            <SvgPreview text={text()} label="icon.svg" />
          </View>
        </If>
      </View>
    </View>
  );
}
