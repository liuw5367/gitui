import { monoFamily } from "../../platform";
import { cleanup, signal, View } from "nsh";
import { mergeScroll } from "./mergeScroll";
import { diffStyles } from "./display";
import { WrapButton } from "./WrapButton";
import { DiffView, type DiffViewRef, Editor, type EditorRef } from "nsh/base";
import { Button, Label } from "../Controls";
import { colors } from "../../design/theme";

// 只用固定且等高的样本测量原生编辑器行为。不会读取或写入仓库。
export function MergeGallery() {
  const sample = (value: string) =>
    Array.from({ length: 90 }, (_, i) =>
      i === 3 || i === 72
        ? "const title" + i + " = '" + value + "';"
        : "const n" + i + " = " + i + ";",
    ).join("\n");
  const values = [sample("current"), sample("base"), sample("incoming")];
  const common = values[1]
    .split("\n")
    .filter((_, i) => i !== 3 && i !== 72)
    .join("\n");
  const refs: (DiffViewRef | EditorRef)[] = [];
  let middle: EditorRef;
  const linked = mergeScroll(
    () => [
      [3, 4, 72, 73],
      [3, 4, 72, 73],
      [3, 4, 72, 73],
    ],
    () => 18,
    () => wrap(),
  );
  cleanup(linked.clear);
  const wrap = signal(false);
  const editors = signal(false);
  const status = signal("Two sample changes · in memory");
  const current = signal(0);
  const result = signal(values[1]);
  async function inspect() {
    const offsets = await Promise.all(refs.map((editor) => editor.scrollOffset()));
    const text = await middle.value();
    const aligned =
      offsets.length === 3 && offsets.every((offset) => Math.abs(offset.y - offsets[0].y) < 1);
    status.set(
      (aligned && offsets[0].y > 0 ? "Linked" : "Offsets " + offsets.map((o) => o.y).join("/")) +
        " · " +
        (text.includes("'incoming'")
          ? "incoming"
          : text.includes("'current'")
            ? "current"
            : "edited"),
    );
  }
  // 三个原生控件依次主动连续滚动。稳定后再次取样，检查迟到回调是否拉回旧位置。
  async function verifyScroll() {
    const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
    status.set("Checking scroll");
    for (const i of [0, 2, 1]) {
      linked.claim(i);
      const target = 180 * (i + 1);
      refs[i].setScrollOffset({ x: 0, y: target + 90 });
      refs[i].setScrollOffset({ x: 0, y: target });
      for (const delay of [200, 250]) {
        await wait(delay);
        const points = await Promise.all(refs.map((ref) => ref.scrollOffset()));
        if (points.some((p) => Math.abs(p.y - target) > 1)) {
          status.set("Drift " + target + " · " + points.map((p) => p.y).join("/"));
          return;
        }
      }
    }
    status.set("Three panes stable");
  }
  function jump(i: number) {
    current.set(i);
    linked.claim(1);
    middle.scrollToLine(i ? 72 : 3);
  }
  function take(i: number) {
    const rows = result().split("\n");
    const line = current() ? 72 : 3;
    if (rows.length !== 90) return status.set("Reset after changing line count");
    rows[line] = values[i].split("\n")[line];
    result.set(rows.join("\n"));
    status.set("Updated sample " + (current() + 1));
  }
  return (
    <View class="flex-1 p-3 gap-2">
      <Label text="Merge Preview" size="heading" bold />
      <View class="flex-row items-center gap-2">
        <Button label="First" action={() => jump(0)} />
        <Label text={current() + 1 + " / 2"} mono />
        <Button label="Last" action={() => jump(1)} />
        <Button compact icon="ArrowRight" label="Accept left block" action={() => take(0)} />
        <Button compact icon="ArrowLeft" label="Accept right block" action={() => take(2)} />
        <Button
          label="Reset sample"
          action={() => {
            result.set(values[1]);
            jump(0);
            status.set("Reset");
          }}
        />
        <Button
          compact
          label={editors() ? "Diff sides" : "Editor sides"}
          action={() => {
            linked.detach(0);
            linked.detach(2);
            editors.set(!editors());
          }}
        />
        <WrapButton wrap={wrap()} toggle={() => wrap.set(!wrap())} />
        <Button
          label="Inspect scroll"
          action={() => void inspect().catch((e) => status.set(String(e)))}
        />
      </View>
      <View class="flex-row items-center gap-2">
        <Button
          small
          label="Test scroll sync"
          action={() => void verifyScroll().catch((e) => status.set(String(e)))}
        />
        <Label text={status()} tone="accent" size="meta" />
      </View>
      <View class="flex-row flex-1 gap-1">
        <Each of={["Yours", "Result", "Theirs"]}>
          {(title, index) => (
            <View
              class="flex-1 gap-1"
              onWheel={() => linked.claim(index())}
              style={{ backgroundColor: colors().sidebar }}
            >
              <View class="flex-row items-center px-2 h-8">
                <Label text={title()} grow bold />
                <If when={index() === 1}>
                  <Label text="Editable" size="meta" tone="muted" />
                </If>
              </View>
              <If
                when={index() === 1}
                else={
                  <If
                    when={editors()}
                    else={
                      <DiffView
                        class="flex-1"
                        language="sample.ts"
                        layout="unified"
                        expandAll
                        styles={diffStyles()}
                        lineNumbers
                        fontFamily={monoFamily}
                        fontSize={12}
                        lineHeight={18}
                        softWrap={wrap()}
                        oldValue={index() === 0 ? values[0] : common}
                        newValue={index() === 0 ? common : values[2]}
                        ref={(node) => {
                          refs[index()] = node;
                          linked.attach(index(), node);
                        }}
                        onScroll={(e) => linked.scroll(index(), e)}
                      />
                    }
                  >
                    <Editor
                      class="flex-1"
                      readOnly
                      value={values[index()]}
                      language="sample.ts"
                      fontFamily={monoFamily}
                      fontSize={12}
                      lineHeight={18}
                      lineNumbers
                      softWrap={wrap()}
                      scrollBeyondLastLine={false}
                      ref={(node) => {
                        refs[index()] = node;
                        linked.attach(index(), node);
                      }}
                      onScroll={(e) => linked.scroll(index(), e)}
                    />
                  </If>
                }
              >
                <Editor
                  class="flex-1"
                  ref={(node) => {
                    middle = node;
                    refs[1] = node;
                    linked.attach(1, node);
                  }}
                  language="sample.ts"
                  lineNumbers
                  fontFamily={monoFamily}
                  fontSize={12}
                  lineHeight={18}
                  softWrap={wrap()}
                  scrollBeyondLastLine={false}
                  value={result()}
                  onChange={(e) => result.set(e.value)}
                  onScroll={(e) => linked.scroll(1, e)}
                />
              </If>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
