import { diffStyles } from "../../ui/diff/display";
import { Scroll, signal, View } from "nsh";
import { Editor, DiffView } from "nsh/base";
import { Button, Label, Segments } from "../../ui/Controls";
import { sizes, spacings, type Preferences } from "../../ui/diff/preferences";
import { chinese as zh, t } from "../i18n";
import { FontPicker } from "./FontPicker";
import { card } from "../card";

type Props = { value: Preferences; change: (v: Partial<Preferences>) => void };
const example =
  '// GitUI · 代码预览\nexport function branch(name: string) {\n  return name || "main";\n}';
function Toggle(p: { label: string; value: boolean; change: (v: boolean) => void }) {
  return (
    <View class="flex-row items-center">
      <Label grow text={t(p.label)} />
      <View style={{ width: 120 }}>
        <Segments
          label={p.label}
          options={["Off", "On"]}
          value={p.value ? "On" : "Off"}
          change={(v) => p.change(v === "On")}
        />
      </View>
    </View>
  );
}

export function EditorPage(p: Props) {
  const choosing = signal(false);
  // 原生编辑器修改字号等排版属性后会丢失语法着色，按样式组合重建只读预览。
  const previewKey = () =>
    [
      p.value.family,
      p.value.size,
      p.value.spacing,
      p.value.numbers,
      p.value.syntax,
      p.value.wrap,
    ].join("|");
  return (
    <If
      when={choosing()}
      else={
        <Scroll class="flex-1">
          <View class="gap-3">
            <View class="p-3 gap-2" style={card()}>
              <View class="flex-row items-center gap-3">
                <Label text={t("Font family")} />
                <Label grow text={p.value.family} tone="muted" />
                <Button label="Choose font" action={() => choosing.set(true)} />
              </View>
              <Label text={t("Font size") + " · " + p.value.size + " pt"} />
              <Segments
                label="Code size"
                options={sizes.map(String)}
                value={String(p.value.size)}
                change={(v) => p.change({ size: Number(v) })}
              />
              <View class="flex-row items-center">
                <Label grow text={t("Line spacing") + " · +" + p.value.spacing + " pt"} />
                <View style={{ width: 232 }}>
                  <Segments
                    label="Code spacing"
                    options={spacings.map(String)}
                    value={String(p.value.spacing)}
                    change={(v) => p.change({ spacing: Number(v) })}
                  />
                </View>
              </View>
            </View>
            <View
              class="overflow-hidden"
              style={{
                ...card(),
                height: Math.max(115, (p.value.size + p.value.spacing) * 4 + 20),
              }}
            >
              <Each of={[previewKey()]}>
                {() => (
                  <Editor
                    class="flex-1"
                    readOnly
                    value={example}
                    language="sample.ts"
                    fontFamily={p.value.family}
                    fontSize={p.value.size}
                    lineHeight={p.value.size + p.value.spacing}
                    lineNumbers={p.value.numbers}
                    highlighting={p.value.syntax}
                    softWrap={p.value.wrap}
                  />
                )}
              </Each>
            </View>
            <View class="p-3 gap-2" style={card()}>
              <Toggle
                label="Line numbers"
                value={p.value.numbers}
                change={(numbers) => p.change({ numbers })}
              />
              <Toggle
                label="Syntax highlighting"
                value={p.value.syntax}
                change={(syntax) => p.change({ syntax })}
              />
              <Toggle
                label="Soft wrap"
                value={p.value.wrap}
                change={(wrap) => p.change({ wrap })}
              />
            </View>
            <Label
              size="meta"
              tone="muted"
              text={
                zh()
                  ? "差异查看器也会使用这些显示设置。"
                  : "These settings also apply to the diff viewer."
              }
            />
          </View>
        </Scroll>
      }
    >
      <FontPicker
        code
        value={p.value.family}
        choose={(family) => {
          p.change({ family });
          choosing.set(false);
        }}
        close={() => choosing.set(false)}
      />
    </If>
  );
}

const before = 'export const repo = {\n  name: "Git",\n  enabled: true,\n};\n';
const after = 'export const repo = {\n  name: "GitUI",\n  enabled: true,\n  depth: 3,\n};\n';
const highlights = ["Word", "Character", "None"];
const inline = ["word", "char", "none"] as const;

export function DiffPage(p: Props) {
  return (
    <Scroll class="flex-1">
      <View class="gap-3">
        <View class="p-3 gap-2" style={card()}>
          <View class="flex-row items-center">
            <Label grow text={zh() ? "默认布局" : "Layout"} />
            <View style={{ width: 275 }}>
              <Segments
                label="Diff layout"
                options={["Unified", "Split"]}
                value={p.value.mode}
                change={(v) => p.change({ mode: v === "Split" ? "Split" : "Unified" })}
              />
            </View>
          </View>
          <View class="flex-row items-center">
            <Label grow text={zh() ? "上下文行数" : "Context lines"} />
            <View style={{ width: 275 }}>
              <Segments
                label="Context lines"
                options={["3", "10", "30"]}
                value={String(p.value.context)}
                change={(v) => p.change({ context: Number(v) })}
              />
            </View>
          </View>
          <View class="flex-row items-center">
            <Label grow text={t("Inline differences")} />
            <View style={{ width: 275 }}>
              <Segments
                label="Inline differences"
                options={highlights}
                value={highlights[inline.indexOf(p.value.inline)]}
                change={(v) => p.change({ inline: inline[highlights.indexOf(v)] })}
              />
            </View>
          </View>
          <Toggle
            label="Ignore whitespace"
            value={p.value.ignore}
            change={(ignore) => p.change({ ignore })}
          />
        </View>
        <Label
          size="meta"
          tone="muted"
          text={
            (zh() ? "编辑器字体 · " : "Editor font · ") +
            p.value.family +
            " " +
            p.value.size +
            " pt"
          }
        />
        <View class="overflow-hidden" style={{ ...card(), height: 195 }}>
          <DiffView
            class="flex-1"
            language="sample.ts"
            oldValue={before}
            newValue={after}
            styles={diffStyles()}
            layout={p.value.mode === "Split" ? "split" : "unified"}
            contextLines={p.value.context}
            inline={p.value.inline}
            fontFamily={p.value.family}
            fontSize={p.value.size}
            lineHeight={p.value.size + p.value.spacing}
            lineNumbers={p.value.numbers}
            highlighting={p.value.syntax}
            softWrap={p.value.wrap}
          />
        </View>
      </View>
    </Scroll>
  );
}
