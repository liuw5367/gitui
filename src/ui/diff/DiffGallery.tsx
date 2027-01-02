import { diffStyles } from "./display";
import { signal, View } from "nsh";
import { DiffView, type DiffViewRef } from "nsh/base";
import { Button, Label, Segments } from "../Controls";
import { LayoutButton } from "./LayoutButton";
import { WrapButton } from "./WrapButton";
import type { Preferences } from "./preferences";

export const patch = `diff --git a/theme.ts b/theme.ts
index 1111111..2222222 100644
--- a/theme.ts
+++ b/theme.ts
@@ -18,3 +18,4 @@
 export const theme = {
-  title: "Git",
+  title: "仓库",
+  compact: true,
 };
@@ -72,3 +73,3 @@
 export function size() {
-  return 16;
+  return 14;
 }
`;

export function DiffGallery() {
  let view: DiffViewRef | undefined;
  const layout = signal<Preferences["mode"]>("Split");
  const wrap = signal(false);
  const inline = signal("Word");
  const source = signal("Patch");
  const note = signal("Select line numbers or inspect the changes");
  const rows = Array.from({ length: 80 }, (_, i) => "const item" + i + " = " + i + ";").join("\n");
  async function inspect() {
    if (!view) return;
    try {
      const stats = await view.stats();
      const first = (await view.hunks())[0];
      if (!first) return note.set("No changes");
      const line = await view.lineInfo("new", first.newStart);
      view.setSelectedLines({ side: "new", start: first.newStart, end: first.newStart });
      const selected = await view.selectedLines();
      const text = await view.selectedText();
      const bounds = await view.hunkBounds();
      note.set(
        "+" +
          stats.added +
          " −" +
          stats.deleted +
          " · " +
          bounds.length +
          " changes · L" +
          line?.number +
          (selected ? " · " + text.trim() : ""),
      );
    } catch (e) {
      note.set(String(e));
    }
  }
  async function scroll() {
    const v = view;
    if (!v) return;
    v.expandAll();
    // 原生宿主展开全部文本后需重新布局，等第二个修改块实际滚动再验证恢复。
    let offset = await v.scrollOffset();
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (view !== v) return;
      v.goToHunk(1);
      await new Promise((resolve) => setTimeout(resolve, 80));
      offset = await v.scrollOffset();
      if (offset.y > 0) break;
    }
    v.setScrollOffset({ x: 0, y: 0 });
    const top = await v.scrollOffset();
    v.setScrollOffset(offset);
    const restored = await v.scrollOffset();
    note.set(
      offset.y > 0 && top.y === 0 && restored.y === offset.y
        ? "Scroll restored"
        : "Scroll range unavailable",
    );
  }
  return (
    <View class="flex-1 gap-3 p-4">
      <Label text="Diff Viewer" size="heading" bold />
      <View class="flex-row items-center gap-2">
        <View style={{ width: 144 }}>
          <Segments
            label="Source"
            options={["Patch", "Texts"]}
            value={source()}
            change={(s) => {
              source.set(s);
              note.set("Ready");
            }}
          />
        </View>
        <LayoutButton mode={layout()} change={layout.set} />
        <WrapButton wrap={wrap()} toggle={() => wrap.set(!wrap())} />
        <Button label="Inspect" action={() => void inspect()} />
      </View>
      <View style={{ width: 235 }}>
        <Segments
          label="Inline differences"
          options={["Word", "Character", "None"]}
          value={inline()}
          change={(v) => inline.set(v)}
        />
      </View>
      <If when={source() === "Texts"}>
        <View class="flex-row gap-2">
          <Button
            label="Expand and navigate"
            action={() => void scroll().catch((e) => note.set(String(e)))}
          />
          <Button label="Collapse" action={() => view?.collapseAll()} />
          <Button label="Accept first" action={() => view?.acceptHunk(0)} />
          <Button label="Revert first" action={() => view?.revertHunk(0)} />
        </View>
      </If>
      <Label text={note()} size="meta" tone="accent" />
      <DiffView
        ref={(node) => {
          view = node;
        }}
        class="flex-1"
        layout={layout() === "Split" ? "split" : "unified"}
        patch={source() === "Patch" ? patch : undefined}
        language="theme.ts"
        oldValue={source() === "Texts" ? rows : undefined}
        newValue={
          source() === "Texts" ? rows.replace("= 1;", "= 10;").replace("= 72;", "= 14;") : undefined
        }
        selectLineOnPress
        lineNumbers
        softWrap={wrap()}
        styles={diffStyles()}
        inline={inline() === "Word" ? "word" : inline() === "Character" ? "char" : "none"}
        contextLines={3}
        onChange={(e) =>
          note.set(
            e.change.oldValue.includes("item1 = 10;")
              ? "Accepted in memory"
              : e.change.newValue.includes("item1 = 1;")
                ? "Reverted in memory"
                : "Unexpected result",
          )
        }
        onLineNumberPress={(e) => note.set(e.line.side + " · L" + e.line.number)}
        renderHunkActions={(h) => (
          <Button label={"Change " + (h.index + 1)} action={() => view?.goToHunk(h.index)} />
        )}
      />
    </View>
  );
}
