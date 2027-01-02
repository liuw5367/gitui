import { signal, View } from "nsh";
import { Label } from "../Controls";
import { DocumentModes, type DocumentMode } from "../files/DocumentModes";
import { Editor } from "nsh/base";
import { Markdown } from "../files/Markdown";
export function MarkdownPreviewExample() {
  const mode = signal<DocumentMode>("Split");
  const text = signal(
    "# Review checklist\n\n- Check **diff**\n- Inspect changes\n\n```ts\nconst ready = true;\n```",
  );
  return (
    <View class="gap-3">
      <DocumentModes wide editable={false} mode={mode()} change={(v) => mode.set(v)} />
      <View class="flex-row gap-2" style={{ height: 380 }}>
        <If when={mode() !== "Preview"}>
          <Editor
            readOnly
            class="flex-1"
            accessibilityLabel="Example source"
            value={text()}
            onChange={(e) => text.set(e.value)}
            softWrap
          />
        </If>
        <If when={mode() !== "Code"}>
          <View class="flex-1">
            <Markdown root="" source={{ label: "Preview", path: "README.md" }} text={text()} />
          </View>
        </If>
      </View>
    </View>
  );
}
