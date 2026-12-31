import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { Editor } from "nsh/base";
import { editorSearch } from "../EditorSearch";
export function FileEditorExample() {
  const original = "export const theme = {\n  accent: '#635BFF',\n  name: 'Midnight',\n};\n",
    text = signal(original),
    wrap = signal(true),
    find = editorSearch(() => false);
  return (
    <View class="gap-3">
      <View class="flex-row gap-2 items-center">
        <Label grow text={"theme.ts" + (text() !== original ? " · Modified" : "")} />
        <Button label="Find" action={find.open} />
        <Button label="Wrap" selected={wrap()} action={() => wrap.set(!wrap())} />
        <Button
          label="Revert draft"
          disabled={text() === original}
          action={() => text.set(original)}
        />
      </View>
      <find.Bar />
      <View style={{ height: 340 }}>
        <Editor
          ref={find.attach}
          class="flex-1"
          value={text()}
          onChange={(e) => text.set(e.value)}
          accessibilityLabel="Example code"
          lineNumbers
          language="theme.ts"
          highlighting
          softWrap={wrap()}
          search={find.search()}
          onSearchChange={(e) => find.report(e.result)}
        />
      </View>
    </View>
  );
}
