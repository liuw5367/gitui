import { NumberInput } from "nsh-ui";
import { diffStyles } from "../../ui/diff/display";
import { Scroll, View, signal, effect } from "nsh";
import { Editor, DiffView } from "nsh/base";
import { Label, Segments } from "../../ui/Controls";
import { sizes, spacings, type Preferences } from "../../ui/diff/preferences";
import { chinese as zh, t } from "../i18n";
import { FontSelect } from "./FontSelect";
import { card } from "../card";
import { SettingsCard, SettingsField } from "../SettingsCard";

type Props = { value: Preferences; change: (v: Partial<Preferences>) => void };
const example = [
  "// 代码预览",
  'import { branch, type Repository } from "./repository";',
  "",
  "export function describe(repo: Repository, includeRemotes = false): string {",
  '  const name = branch(repo.name || "main");',
  '  const summary = `branch ${name}: ${repo.commits.length} commits on ${repo.head} (${repo.dirty ? "changes pending" : "clean working tree"})`;',
  "  if (!includeRemotes) return summary;",
  '  return summary + " · " + repo.remotes.map((remote) => remote.url).join(", ");',
  "}",
].join("\n");
function Toggle(p: { label: string; value: boolean; change: (v: boolean) => void }) {
  return (
    <SettingsField label={t(p.label)}>
      <View style={{ width: 120 }}>
        <Segments
          label={p.label}
          options={["Off", "On"]}
          value={p.value ? "On" : "Off"}
          change={(v) => p.change(v === "On")}
        />
      </View>
    </SettingsField>
  );
}

export function EditorPage(p: Props) {
  // 编辑中允许暂时留空，只将合法整数写入偏好。失焦时还原无效输入。
  const size = signal<number | null>(p.value.size);
  const spacing = signal<number | null>(p.value.spacing);
  // 恢复默认值时同步外部偏好，避免输入框仍显示原来的字号或行距。
  effect(restore);
  function restore() {
    size.set(p.value.size);
    spacing.set(p.value.spacing);
  }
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
    <Scroll testID="editor-settings-scroll" class="flex-1" style={{ marginRight: -20 }}>
      <View class="gap-3" style={{ paddingRight: 20 }}>
        <SettingsCard rows>
          <SettingsField label={t("Font family")}>
            <FontSelect
              label="Font family"
              code
              value={p.value.family}
              width={180}
              choose={(family) => p.change({ family })}
            />
          </SettingsField>
          <SettingsField label={t("Font size")}>
            <View style={{ width: 120 }}>
              <NumberInput
                size="sm"
                accessibilityLabel="Font size"
                min={sizes[0]}
                max={sizes[sizes.length - 1]}
                step={1}
                value={size()}
                suffix={<Label size="meta" text="pt" />}
                onChange={({ value }) => {
                  size.set(value);
                  if (value !== null && sizes.includes(value)) p.change({ size: value });
                }}
                onBlur={restore}
                onSubmit={restore}
              />
            </View>
          </SettingsField>
          <SettingsField label={t("Line spacing")}>
            <View style={{ width: 120 }}>
              <NumberInput
                size="sm"
                accessibilityLabel="Line spacing"
                min={spacings[0]}
                max={spacings[spacings.length - 1]}
                step={1}
                value={spacing()}
                suffix={<Label size="meta" text="pt" />}
                onChange={({ value }) => {
                  spacing.set(value);
                  if (value !== null && spacings.includes(value)) p.change({ spacing: value });
                }}
                onBlur={restore}
                onSubmit={restore}
              />
            </View>
          </SettingsField>
        </SettingsCard>
        <SettingsCard rows>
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
          <Toggle label="Soft Wrap" value={p.value.wrap} change={(wrap) => p.change({ wrap })} />
        </SettingsCard>
        <Label
          size="meta"
          tone="muted"
          text={
            zh()
              ? "差异查看器也会使用这些显示设置。"
              : "These settings also apply to the diff viewer."
          }
        />
        <SettingsCard rows>
          <Toggle
            label="Use preview tab in Files"
            value={p.value.previewTabs}
            change={(previewTabs) => p.change({ previewTabs })}
          />
        </SettingsCard>
        <Label
          size="meta"
          tone="muted"
          wrap
          text={
            zh()
              ? "单击文件树中的文件会打开临时标签，继续单击可替换它。双击文件或开始编辑会固定标签。"
              : "Click a file in the tree to open a temporary tab. Clicking another file replaces it. Double-click or edit to keep the tab open."
          }
        />
        <View
          class="overflow-hidden"
          style={{
            ...card(),
            height: Math.max(190, (p.value.size + p.value.spacing) * 9 + 20),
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
      </View>
    </Scroll>
  );
}

const before = [
  'import { branch } from "./repository";',
  "",
  "export function summary(name: string) {",
  '  const repo = branch(name || "main");',
  "  return `${repo.name}: ${repo.commits} commits`;",
  "}",
  "",
].join("\n");
const after = [
  'import { branch, type Repository } from "./repository";',
  "",
  "export function summary(name: string, repo: Repository) {",
  '  const target = repo.branch || name || "main";',
  '  const label = `${target}: ${repo.commits} commits (${repo.dirty ? "changes pending" : "clean working tree"})`;',
  '  return repo.remotes.length ? label + " · " + repo.remotes.join(", ") : label;',
  "}",
  "",
].join("\n");
const highlights = ["Word", "Character", "None"];
const inline = ["word", "char", "none"] as const;

export function DiffPage(p: Props) {
  return (
    <Scroll class="flex-1" style={{ marginRight: -20 }}>
      <View class="gap-3" style={{ paddingRight: 20 }}>
        <SettingsCard rows>
          <SettingsField label={zh() ? "默认显示位置" : "Default position"}>
            <View style={{ width: 275 }}>
              <Segments
                label="Default diff position"
                options={["Below History", "Replace History"]}
                value={p.value.diffOverHistory ? "Replace History" : "Below History"}
                change={(v) => p.change({ diffOverHistory: v === "Replace History" })}
              />
            </View>
          </SettingsField>
          <SettingsField label={zh() ? "默认布局" : "Layout"}>
            <View style={{ width: 275 }}>
              <Segments
                label="Diff layout"
                options={["Unified", "Split"]}
                value={p.value.mode}
                change={(v) => p.change({ mode: v === "Split" ? "Split" : "Unified" })}
              />
            </View>
          </SettingsField>
          <SettingsField label={zh() ? "上下文行数" : "Context lines"}>
            <View style={{ width: 275 }}>
              <Segments
                label="Context lines"
                options={["3", "10", "30"]}
                value={String(p.value.context)}
                change={(v) => p.change({ context: Number(v) })}
              />
            </View>
          </SettingsField>
          <SettingsField label={t("Inline differences")}>
            <View style={{ width: 275 }}>
              <Segments
                label="Inline differences"
                options={highlights}
                value={highlights[inline.indexOf(p.value.inline)]}
                change={(v) => p.change({ inline: inline[highlights.indexOf(v)] })}
              />
            </View>
          </SettingsField>
          <Toggle
            label="Ignore whitespace"
            value={p.value.ignore}
            change={(ignore) => p.change({ ignore })}
          />
        </SettingsCard>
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
        <View class="overflow-hidden" style={{ ...card(), height: 280 }}>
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
