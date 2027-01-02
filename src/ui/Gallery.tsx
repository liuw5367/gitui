import { DateExample } from "./gallery/DateExample";
import { UpdatesExample } from "./gallery/UpdatesExample";
import { SettingsExample } from "./gallery/SettingsExample";
import { SyncPreviewExample } from "./gallery/SyncPreviewExample";
import { StashExample } from "./gallery/StashExample";
import { ReflogExample } from "./gallery/ReflogExample";
import { GitConsoleExample } from "./gallery/GitConsoleExample";
import { ConflictRecoveryExample } from "./gallery/ConflictRecoveryExample";
import { MergeActionsExample } from "./gallery/MergeActionsExample";
import { SVGPreviewExample } from "./gallery/SVGPreviewExample";
import { MarkdownPreviewExample } from "./gallery/MarkdownPreviewExample";
import { ImagePreviewExample } from "./gallery/ImagePreviewExample";
import { FileEditorExample } from "./gallery/FileEditorExample";
import { RepositorySearchExample } from "./gallery/RepositorySearchExample";
import { QuickFileExample } from "./gallery/QuickFileExample";
import { CommandPaletteExample } from "./gallery/CommandPaletteExample";
import { HistoryFiltersExample } from "./gallery/HistoryFiltersExample";
import { CommitDetailsExample } from "./gallery/CommitDetailsExample";
import { BranchesTagsExample } from "./gallery/BranchesTagsExample";
import { BranchPickerExample } from "./gallery/BranchPickerExample";
import { RepositoryPickerExample } from "./gallery/RepositoryPickerExample";
import { CommitPreviewGallery } from "./CommitPreviewGallery";
import { CommitEditorGallery } from "./CommitEditorGallery";
import { DiffActionsGallery } from "./DiffActionsGallery";
import { ChangesGallery } from "./ChangesGallery";
import { GraphGallery } from "./GraphGallery";
import { FeedbackGallery } from "./FeedbackGallery";
import { ComponentExamples } from "./ComponentExamples";
import { DiscardDialog } from "./DiscardDialog";
import { ResetPaths } from "./ResetPaths";
import { BlameGallery } from "./BlameGallery";
import { monoFamily, windows } from "../platform";
import { settings } from "../settings/store";
import { settingsOpen } from "../settings/shortcuts";
import { DocumentModes, type DocumentMode } from "./files/DocumentModes";
import { ControlStates } from "./ControlStates";
import { SegmentsComparison } from "./gallery/SegmentsComparison";
import { FormFieldsExample } from "./gallery/FormFieldsExample";
import { SelectionMenusExample } from "./gallery/SelectionMenusExample";
import { NavigationExample } from "./gallery/NavigationExample";
import { SurfacesExample } from "./gallery/SurfacesExample";
import { DensityExample } from "./gallery/DensityExample";
import { HintsExample } from "./gallery/HintsExample";
import { AlertsExample } from "./gallery/AlertsExample";
import { ModalHeading, ModalFooter, Modal } from "./Dialog";
import { Input as UiInput, InputGroup, InputGroupAddon } from "nsh-ui";
import { Check, selectionState } from "./Check";
import { graph } from "../git/graph";
import { Graph } from "./Graph";
import { RefBadges } from "./RefBadges";
import { CommitBar } from "./CommitBar";
import { MergeGallery } from "./diff/MergeGallery";
import { DiffGallery } from "./diff/DiffGallery";
import { Input } from "nsh/base";
import { OperationStatus } from "./OperationStatus";
import { Sha, HistorySha } from "./Sha";
import { ChangeStats } from "./files/ChangeStats";
import { fileIcon, statusTone } from "./files/appearance";
import type { Change } from "../git/parse";
import { FileTree } from "./files/FileTree";
import { Feedback, FeedbackExamples } from "./Feedback";
import { Selectable } from "./Copy";
import { cleanup, colorScheme, effect, setColorScheme, signal, Scroll, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { colors, glyph, layout, transition, type, type Tone } from "../design/theme";
import { Button, Hint, Label, ListStatus, FilterField, searchStyle, Segments } from "./Controls";
import { SelectControl } from "./Select";
import { Icon, type IconName } from "./Icon";

const groups = [
  "Foundations",
  "Controls",
  "Feedback",
  "Git",
  "Code",
  "Repositories",
  "History",
  "Files",
  "Operations",
  "Preferences",
] as const;
const pages = [
  {
    id: "controls",
    group: "Controls",
    layout: "scroll",
    name: "Controls",
    icon: "Box",
    hint: "Actions, navigation and interaction states",
  },
  {
    id: "alerts",
    group: "Feedback",
    layout: "scroll",
    name: "Alerts & badges",
    icon: "CircleAlert",
    hint: "Alert, Badge · persistent warnings and status",
  },
  {
    id: "hints",
    group: "Controls",
    layout: "scroll",
    name: "Hints & previews",
    icon: "Layers",
    hint: "Tooltip, HoverCard, Popover · keyboard and selectable commit details",
  },
  {
    id: "surfaces",
    group: "Controls",
    layout: "scroll",
    name: "Cards & overlays",
    icon: "Box",
    hint: "Card, Dialog, Popover · theme spacing and corners",
  },
  {
    id: "form-fields",
    group: "Controls",
    layout: "scroll",
    name: "Inputs & fields",
    icon: "Box",
    hint: "Input, Field, InputGroup, NumberInput and Textarea",
  },
  {
    id: "navigation-tabs",
    group: "Controls",
    layout: "scroll",
    name: "Navigation & tabs",
    icon: "Columns2",
    hint: "Tabs · search modes, settings sidebar, keyboard and disabled states",
  },
  {
    id: "selection-menus",
    group: "Controls",
    layout: "scroll",
    name: "Select & menus",
    icon: "Box",
    hint: "Select, MenuButton · search, empty, disabled, groups and checks",
  },
  {
    id: "segments-comparison",
    group: "Controls",
    layout: "scroll",
    name: "Segments comparison",
    icon: "Box",
    hint: "ToggleGroup · official outline, light outline and neutral track",
  },
  {
    id: "date-picker",
    group: "Controls",
    layout: "scroll",
    name: "DatePicker & Calendar",
    icon: "Box",
    hint: "单日、日期范围和 History 提交日期筛选",
  },
  {
    id: "density",
    group: "Foundations",
    layout: "scroll",
    name: "Control density",
    icon: "SlidersHorizontal",
    hint: "Current theme, compact, default and relaxed controls",
  },
  {
    id: "type",
    group: "Foundations",
    layout: "scroll",
    name: "Typography",
    icon: "FileText",
    hint: "System text and selectable code",
  },
  {
    id: "colors",
    group: "Foundations",
    layout: "scroll",
    name: "Colors",
    icon: "Palette",
    hint: "Semantic roles in the current system appearance",
  },
  {
    id: "icons",
    group: "Foundations",
    layout: "scroll",
    name: "Icons",
    icon: "Layers",
    hint: "Lucide · 16 pt",
  },
  {
    id: "files",
    group: "Git",
    layout: "scroll",
    name: "File Tree",
    icon: "ListTree",
    hint:
      "Virtual List · tree, expansion and selection · " +
      (windows ? "Ctrl / Shift to select multiple files" : "⌘ / Shift to select multiple files"),
  },
  {
    id: "details",
    group: "Git",
    layout: "scroll",
    name: "Git details",
    icon: "GitCommitHorizontal",
    hint: "Versions, file types and line counts",
  },
  {
    id: "blame",
    group: "Git",
    layout: "fill",
    name: "Git Blame",
    icon: "GitCommitHorizontal",
    hint: "Line history and synchronized scrolling",
  },
  {
    id: "diff",
    group: "Code",
    layout: "fill",
    name: "Diff Viewer",
    icon: "Columns2",
    hint: "Compare a patch and complete texts",
  },
  {
    id: "merge",
    group: "Code",
    layout: "fill",
    name: "Merge Preview",
    icon: "GitMerge",
    hint: "Native three-pane editor",
  },
  {
    id: "dialogs",
    group: "Controls",
    layout: "scroll",
    name: "Dialogs",
    icon: "Box",
    hint: "Dialog · batch confirmation, no files are changed",
  },
  {
    id: "feedback",
    group: "Feedback",
    layout: "scroll",
    name: "Feedback",
    icon: "CircleAlert",
    hint: "Toast · notifications, actions and Git error details",
  },
  {
    id: "graph",
    group: "Git",
    layout: "scroll",
    name: "Commit Graph",
    icon: "GitCommitHorizontal",
    hint: "Hover a lane or select a commit to trace its parents",
  },
  {
    id: "changes",
    group: "Git",
    layout: "scroll",
    name: "Changes",
    icon: "ListTree",
    hint: "Toggle selection, switch modes or inspect a conflict",
  },
  {
    id: "diff-actions",
    group: "Code",
    layout: "scroll",
    name: "Diff Actions",
    icon: "Columns2",
    hint: "Select a block or individual lines · local example",
  },
  {
    id: "editor-example",
    group: "Git",
    layout: "scroll",
    name: "Commit Editor",
    icon: "GitCommitHorizontal",
    hint: "Drafts and submission states · no Git writes",
  },
  {
    id: "commit-preview",
    group: "Git",
    layout: "scroll",
    name: "Commit Preview",
    icon: "GitCompare",
    hint: "Included, partial and excluded files",
  },
  {
    id: "g09",
    group: "Repositories",
    layout: "scroll",
    name: "Repository Picker",
    icon: "FolderGit2",
    hint: "筛选仓库、查看状态与收藏",
  },
  {
    id: "g10",
    group: "Repositories",
    layout: "scroll",
    name: "Branch Picker",
    icon: "GitBranch",
    hint: "查找本地与远程分支，预览新分支名",
  },
  {
    id: "g11",
    group: "Repositories",
    layout: "scroll",
    name: "Branches & Tags",
    icon: "GitBranch",
    hint: "切换本地、远程与标签，查看引用和附注",
  },
  {
    id: "g12",
    group: "History",
    layout: "scroll",
    name: "Commit Details",
    icon: "GitCommitHorizontal",
    hint: "查看合并提交、父提交与文件统计",
  },
  {
    id: "g13",
    group: "History",
    layout: "scroll",
    name: "History Filters",
    icon: "GitCommitHorizontal",
    hint: "组合作者和分支筛选条件，清除筛选",
  },
  {
    id: "g14",
    group: "History",
    layout: "scroll",
    name: "Command Palette",
    icon: "Search",
    hint: "按关键词搜索操作，查看快捷键及禁用条件",
  },
  {
    id: "g15",
    group: "Files",
    layout: "scroll",
    name: "Quick File",
    icon: "FileCode",
    hint: "模糊匹配文件或输入文件名和行号",
  },
  {
    id: "g16",
    group: "Files",
    layout: "scroll",
    name: "Repository Search",
    icon: "Search",
    hint: "按文件浏览匹配行，切换大小写与无结果状态",
  },
  {
    id: "g17",
    group: "Files",
    layout: "scroll",
    name: "File Editor",
    icon: "FileCode",
    hint: "编辑本地草稿、查找、换行与还原",
  },
  {
    id: "g18",
    group: "Files",
    layout: "scroll",
    name: "Image Preview",
    icon: "FileText",
    hint: "比较两版图标、联动缩放与切换显示方式",
  },
  {
    id: "g19",
    group: "Files",
    layout: "scroll",
    name: "Markdown Preview",
    icon: "FileText",
    hint: "对照 Markdown 源文、标题、列表与代码",
  },
  {
    id: "g20",
    group: "Files",
    layout: "scroll",
    name: "SVG Preview",
    icon: "FileText",
    hint: "编辑静态图形并检查不支持的内容",
  },
  {
    id: "g21",
    group: "Operations",
    layout: "scroll",
    name: "Merge Actions",
    icon: "GitMerge",
    hint: "逐侧接受或忽略更改，重置冲突块",
  },
  {
    id: "g22",
    group: "Operations",
    layout: "scroll",
    name: "Conflict Recovery",
    icon: "GitMerge",
    hint: "解决冲突后继续，或确认中止与重新开始",
  },
  {
    id: "g23",
    group: "Operations",
    layout: "scroll",
    name: "Git Console",
    icon: "FileText",
    hint: "检索命令、展开失败详情与清空示例日志",
  },
  {
    id: "g24",
    group: "History",
    layout: "scroll",
    name: "Reflog",
    icon: "Search",
    hint: "检索 HEAD 移动记录并选取恢复起点",
  },
  {
    id: "g25",
    group: "Operations",
    layout: "scroll",
    name: "Stash",
    icon: "Folder",
    hint: "查看储藏内容，比较应用、弹出与删除行为",
  },
  {
    id: "g26",
    group: "Operations",
    layout: "scroll",
    name: "Sync Preview",
    icon: "RefreshCw",
    hint: "对照推送、拉取和分叉时的提交范围",
  },
  {
    id: "g27",
    group: "Preferences",
    layout: "scroll",
    name: "Settings",
    icon: "Box",
    hint: "切换 Git 和性能设置，恢复示例默认值",
  },
  {
    id: "g28",
    group: "Preferences",
    layout: "scroll",
    name: "Updates",
    icon: "RefreshCw",
    hint: "模拟检查频率、可用更新和离线重试",
  },
  {
    id: "components",
    group: "Controls",
    layout: "scroll",
    name: "NSH UI",
    icon: "Box",
    hint: "Shared controls · Checkbox, Switch, FilterChip and input states",
  },
  {
    id: "states",
    group: "Controls",
    layout: "scroll",
    name: "Control states",
    icon: "SquareCheck",
    hint: "Compare enabled, selected and disabled controls",
  },
] as const;
const glyphs: IconName[][] = [
  ["GitBranch", "GitCompare", "GitCommitHorizontal", "GitMerge", "FolderGit2"],
  ["ArrowDown", "ArrowUp", "MoveDownLeft", "MoveUpRight", "RefreshCw", "Save", "Check"],
  ["PanelLeft", "Maximize2", "Minimize2", "Columns2"],
  ["Folder", "FileCode", "FileText", "Copy"],
  ["Keyboard", "Rows2"],
];
const tones: Tone[] = [
  "canvas",
  "sidebar",
  "ink",
  "muted",
  "accent",
  "accentHover",
  "selected",
  "selectedHover",
  "inactiveSelected",
  "rowHover",
  "focusRing",
  "contrast",
  "chip",
  "positive",
  "negative",
  "modified",
  "addition",
  "removal",
  "warningSurface",
];

function Section(p: { name: string; children?: import("nsh/types").JSX.Element }) {
  return (
    <View class="gap-3 pt-4 pb-5" style={{ borderTopWidth: 1, borderColor: colors().line }}>
      <Label text={p.name} bold />
      {p.children}
    </View>
  );
}

function Examples() {
  const include = signal(true);
  const showStash = signal(false);
  const closeStash = () => showStash.set(false);
  const selected = signal([true, false]);
  const all = () => selectionState(selected().filter(Boolean).length, 2);
  const wrap = signal(true);
  const documentMode = signal<DocumentMode>("Code");
  const branch = signal("main");
  const tab = signal("Changes");
  const query = signal("");
  const name = signal("");
  const feedback = signal("Ready");
  return (
    <View>
      <Section name="Buttons">
        <View style={{ width: 252 }}>
          <CommitBar amend={false} disabled={false} submit={() => feedback.set("Committed")} />
        </View>
        <View class="flex-row items-center gap-3">
          <Button
            label="Commit"
            primary
            icon="Check"
            action={() => feedback.set("Commit pressed")}
          />
          <Button label="Fetch" icon="RefreshCw" action={() => feedback.set("Fetch pressed")} />
          <Button
            label="Refresh"
            compact
            icon="RefreshCw"
            action={() => feedback.set("Refreshed")}
          />
          <Button
            label="Soft Wrap"
            compact
            icon="WrapText"
            selected={wrap()}
            action={() => wrap.set(!wrap())}
          />
          <Button label="Push" icon="MoveUpRight" disabled action={() => {}} />
        </View>
        <View class="flex-row flex-wrap items-center gap-3">
          <Button small label="Retry" action={() => feedback.set("Retry pressed")} />
          <Button
            compact
            tiny
            label="Clear search"
            icon="X"
            action={() => feedback.set("Cleared")}
          />
          <Button dialog label="Cancel" action={() => feedback.set("Canceled")} />
        </View>
        <Label text={feedback()} tone="muted" size="meta" />
      </Section>
      <Section name="Checkboxes">
        <View class="flex-row flex-wrap items-center gap-3">
          <Check
            label="Select all"
            checked={all()}
            action={() => selected.set([all() !== true, all() !== true])}
          />
          <Each of={["Tracked", "Untracked"]}>
            {(name, index) => (
              <Check
                label={name()}
                checked={selected()[index()]}
                action={() => selected.update((old) => old.map((v, i) => (i === index() ? !v : v)))}
              />
            )}
          </Each>
          <Check label="Disabled" checked={false} disabled action={() => {}} />
        </View>
      </Section>
      <Section name="Dialogs">
        <Button label="Open stash dialog" action={() => showStash.set(true)} />
        <If when={showStash()}>
          <Modal label="Stash changes" width={420} close={closeStash}>
            <ModalHeading icon="Archive" text="Stash changes" />
            <UiInput accessibilityLabel="Example stash message" placeholder="Message" />
            <View class="flex-row">
              <Check
                label="Include untracked"
                checked={include()}
                action={() => include.set(!include())}
              />
            </View>
            <ModalFooter class="flex-row justify-end gap-2">
              <Button
                dialog
                label="Cancel"
                action={() => {
                  closeStash();
                  feedback.set("Cancelled");
                }}
              />
              <Button
                dialog
                primary
                label="Stash"
                dialogKey="enter"
                action={() => {
                  closeStash();
                  feedback.set("Stash pressed");
                }}
              />
            </ModalFooter>
          </Modal>
        </If>
      </Section>
      <Section name="Document toolbar">
        <DocumentModes wide mode={documentMode()} change={(mode) => documentMode.set(mode)} />
      </Section>
      <Section name="Sidebar navigation">
        <View style={{ maxWidth: 310 }}>
          <Segments
            label="Sidebar"
            options={["Changes", "Branches", "Files"]}
            badge={{ item: "Changes", text: "12", warning: false, hint: "12 changed files" }}
            value={tab()}
            change={(value) => {
              transition();
              tab.set(value);
            }}
          />
        </View>
        <Label text={"Selected · " + tab()} size="meta" tone="muted" />
      </Section>
      <Section name="Feedback">
        <FeedbackExamples />
      </Section>
      <Section name="Inputs">
        <View class="flex-row gap-3">
          <Each of={[false, true]}>
            {(searchable) => (
              <View class="flex-1 min-w-0">
                <SelectControl
                  label={searchable() ? "Search branch" : "Choose branch"}
                  items={["main", "develop", "release"].map((value) => ({ value, title: value }))}
                  searchable={searchable()}
                  searchPlaceholder="Search branches…"
                  value={branch()}
                  change={branch.set}
                />
              </View>
            )}
          </Each>
        </View>
        <View class="flex-row items-center gap-3">
          <InputGroup size="sm" class="flex-1 min-w-0">
            <InputGroupAddon>
              <Icon name="Search" size={glyph.small} color={colors().muted} />
            </InputGroupAddon>
            <UiInput
              accessibilityLabel="Gallery search"
              placeholder="Filter files"
              value={query()}
              onChange={(e) => query.set(e.value)}
            />
          </InputGroup>
          <UiInput
            class="flex-1 min-w-0"
            accessibilityLabel="Gallery branch"
            placeholder="New branch name"
            value={name()}
            onChange={(e) => name.set(e.value)}
          />
        </View>
        <ListStatus empty="No files" filtered={!!query().trim()} noMatch="No matching files" />
      </Section>
    </View>
  );
}

const samples: Change[] = [
  { path: "App.tsx", source: "work", status: "M", added: 12, deleted: 3 },
  { path: "package.json", source: "index", status: "A", added: 18 },
  { path: "legacy.md", source: "work", status: "D", deleted: 42 },
  { path: "头像.png", source: "work", status: "R", binary: true },
];

function GitExamples() {
  const merge = graph([{ sha: "tip", parents: ["main", "side"] }]).get("tip")!;
  const sha = "1a527a90123456789abcdef0123456789abcdef0";
  return (
    <View>
      <Section name="Commit">
        <View class="flex-row items-center gap-2" tooltip={<Hint literal label={sha} />}>
          <Graph row={merge} width={28} index={0} head />
          <Label text="History" grow />
          <RefBadges
            head
            wide
            items={[
              { kind: "Local", name: "main", full: "refs/heads/main" },
              { kind: "Tags", name: "v1.0", full: "refs/tags/v1.0" },
              { kind: "Remotes", name: "origin/main", full: "refs/remotes/origin/main" },
            ]}
          />
          <HistorySha value={sha} />
        </View>
        <View class="flex-row items-center gap-2">
          <Label text="main" tone="accent" />
          <Sha value={sha} />
          <View class="flex-1" />
          <ChangeStats summary added={30} deleted={45} />
        </View>
      </Section>
      <Section name="Toolbar status">
        <View
          class="flex-row items-center gap-2 p-2 rounded-md"
          style={{
            backgroundColor: colors().toolbar,
            borderWidth: 1,
            borderColor: colors().line,
          }}
        >
          <OperationStatus label="Fetch" cancel={() => {}} />
          <OperationStatus label="Push" cancel={() => {}} />
          <Button
            label="View errors"
            icon="CircleAlert"
            compact
            tone="negative"
            action={() => {}}
          />
        </View>
      </Section>
      <Section name="File status">
        <Each of={samples}>
          {(file) => (
            <View class="flex-row items-center gap-2" style={{ height: layout.fileRow }}>
              <Icon name={fileIcon(file())} size={glyph.file} color={colors().muted} />
              <Label text={file().path} size="meta" tone={statusTone(file().status)} grow />
              <ChangeStats added={file().added} deleted={file().deleted} />
              <Label text={file().status} size="small" bold tone={statusTone(file().status)} />
            </View>
          )}
        </Each>
      </Section>
    </View>
  );
}

function DialogExamples() {
  const mode = signal("");
  const reset = signal(false);
  const close = () => mode.set("");
  const files: Change[] = Array.from({ length: 24 }, (_, i) => ({
    path: "src/long directory/示例项目/components/Settings/Preferences" + i + ".tsx",
    source: "work",
    status: "M",
  }));
  const mixed: Change[] = [{ ...files[0], source: "index" }, ...files];
  const fresh: Change[] = files.map((f) => ({ ...f, source: "untracked", status: "?" }));
  return (
    <View class="gap-2 pt-3">
      <ResetPaths custom reset={() => reset.set(true)} />
      <If when={reset()}>
        <Label text="Example paths reset" tone="muted" />
      </If>
      <Each of={["Mixed changes", "Untracked files", "Disabled confirmation"]}>
        {(label) => <Button label={label()} action={() => mode.set(label())} />}
      </Each>
      <If when={!!mode()}>
        <DiscardDialog
          files={mode() === "Untracked files" ? fresh : mixed}
          trash={mode() === "Untracked files"}
          staging
          disabled={mode() === "Disabled confirmation"}
          close={close}
          confirm={close}
        />
      </If>
    </View>
  );
}
export function Gallery() {
  const checked = signal(new Set(["work:src/shell/App.tsx"]));
  const page = signal<(typeof pages)[number]>(pages[0]);
  const search = signal("");
  const composing = signal(false);
  let previewScheme:
    | { value: "light" | "dark"; saved: ReturnType<typeof settings>["scheme"] }
    | undefined;
  function toggleScheme() {
    if (settingsOpen()) return;
    const value = colorScheme() === "dark" ? "light" : "dark";
    previewScheme = { value, saved: settings().scheme };
    setColorScheme(value);
  }
  // 设置打开后接管明暗，Gallery 关闭时不再恢复旧预览。
  effect(() => {
    if (settingsOpen()) previewScheme = undefined;
  });
  cleanup(() => {
    if (
      previewScheme &&
      !settingsOpen() &&
      settings().scheme === previewScheme.saved &&
      colorScheme() === previewScheme.value
    )
      setColorScheme(settings().scheme);
  });
  const matches = () =>
    pages.filter((item) => {
      const query = search().trim().toLowerCase();
      return [item.name, item.group, item.hint].some((text) => text.toLowerCase().includes(query));
    });
  const visibleGroups = () =>
    groups.filter((group) => matches().some((item) => item.group === group));

  return (
    <View class="flex-1 flex-row" style={{ backgroundColor: colors().canvas }}>
      <View
        class="py-5 gap-1"
        style={{
          width: 224,
          backgroundColor: colors().sidebar,
          borderRightWidth: 1,
          borderColor: colors().line,
        }}
      >
        <View class="px-3">
          <View class="px-2 pb-3">
            <Label text="UI Gallery" bold size="title" />
          </View>
          <FilterField>
            <Input
              class="flex-1"
              accessibilityLabel="Search components"
              placeholder="Search…"
              value={search()}
              onChange={(e) => search.set(e.value)}
              onCompositionChange={(e) => composing.set(e.composing)}
              onSubmit={() => {
                const first = matches().find((item) => item.group === visibleGroups()[0]);
                if (first && !composing()) page.set(first);
              }}
              style={searchStyle()}
            />
            <If when={!!search()}>
              <Button label="Clear search" compact tiny icon="X" action={() => search.set("")} />
            </If>
          </FilterField>
        </View>
        <Scroll class="flex-1">
          <View class="px-3">
            <If when={!matches().length}>
              <View class="py-3">
                <Label text="No matching pages" tone="muted" wrap />
              </View>
            </If>
            <Each of={visibleGroups()} key={(group) => group}>
              {(group) => (
                <View class="gap-1 py-2">
                  <Label text={group()} size="meta" tone="muted" />
                  <Each
                    of={matches().filter((item) => item.group === group())}
                    key={(item) => item.id}
                  >
                    {(item) => (
                      <View
                        role="button"
                        onPress={() => page.set(item())}
                        class="flex-row items-center gap-2 px-2 h-8 rounded-md hover:bg-black/5"
                        style={{
                          backgroundColor: page().id === item().id ? colors().selected : undefined,
                        }}
                      >
                        <Icon name={item().icon} color={colors().accent} />
                        <Label text={item().name} bold={page().id === item().id} />
                      </View>
                    )}
                  </Each>
                </View>
              )}
            </Each>
          </View>
        </Scroll>
        <View class="px-3 gap-2">
          <Label text={"Appearance · " + colorScheme()} size="meta" tone="muted" />
          <Button
            label={colorScheme() === "dark" ? "Switch to light" : "Switch to dark"}
            icon="Palette"
            disabled={settingsOpen()}
            action={toggleScheme}
          />
        </View>
      </View>
      <If
        when={page().layout === "fill"}
        else={
          <Scroll class="flex-1">
            <View class="p-6" style={{ maxWidth: 760 }}>
              <Label text={page().name} size="heading" bold />
              <View class="pt-1 pb-5">
                <Label text={page().hint} tone="muted" />
              </View>
              <If when={page().id === "dialogs"}>
                <DialogExamples />
              </If>
              <If when={page().id === "feedback"}>
                <FeedbackGallery />
              </If>
              <If when={page().id === "graph"}>
                <GraphGallery />
              </If>
              <If when={page().id === "changes"}>
                <ChangesGallery />
              </If>
              <If when={page().id === "diff-actions"}>
                <DiffActionsGallery />
              </If>
              <If when={page().id === "editor-example"}>
                <CommitEditorGallery />
              </If>
              <If when={page().id === "commit-preview"}>
                <CommitPreviewGallery />
              </If>
              <If when={page().id === "g09"}>
                <RepositoryPickerExample />
              </If>
              <If when={page().id === "g10"}>
                <BranchPickerExample />
              </If>
              <If when={page().id === "g11"}>
                <BranchesTagsExample />
              </If>
              <If when={page().id === "g12"}>
                <CommitDetailsExample />
              </If>
              <If when={page().id === "g13"}>
                <HistoryFiltersExample />
              </If>
              <If when={page().id === "g14"}>
                <CommandPaletteExample />
              </If>
              <If when={page().id === "g15"}>
                <QuickFileExample />
              </If>
              <If when={page().id === "g16"}>
                <RepositorySearchExample />
              </If>
              <If when={page().id === "g17"}>
                <FileEditorExample />
              </If>
              <If when={page().id === "g18"}>
                <ImagePreviewExample />
              </If>
              <If when={page().id === "g19"}>
                <MarkdownPreviewExample />
              </If>
              <If when={page().id === "g20"}>
                <SVGPreviewExample />
              </If>
              <If when={page().id === "g21"}>
                <MergeActionsExample />
              </If>
              <If when={page().id === "g22"}>
                <ConflictRecoveryExample />
              </If>
              <If when={page().id === "g23"}>
                <GitConsoleExample />
              </If>
              <If when={page().id === "g24"}>
                <ReflogExample />
              </If>
              <If when={page().id === "g25"}>
                <StashExample />
              </If>
              <If when={page().id === "g26"}>
                <SyncPreviewExample />
              </If>
              <If when={page().id === "g27"}>
                <SettingsExample />
              </If>
              <If when={page().id === "g28"}>
                <UpdatesExample />
              </If>
              <If when={page().id === "components"}>
                <ComponentExamples />
              </If>
              <If when={page().id === "states"}>
                <ControlStates />
              </If>
              <If when={page().id === "form-fields"}>
                <FormFieldsExample />
              </If>
              <If when={page().id === "selection-menus"}>
                <SelectionMenusExample />
              </If>
              <If when={page().id === "navigation-tabs"}>
                <NavigationExample />
              </If>
              <If when={page().id === "surfaces"}>
                <SurfacesExample />
              </If>
              <If when={page().id === "hints"}>
                <HintsExample />
              </If>
              <If when={page().id === "alerts"}>
                <AlertsExample />
              </If>
              <If when={page().id === "density"}>
                <DensityExample />
              </If>
              <If when={page().id === "segments-comparison"}>
                <SegmentsComparison />
              </If>
              <If when={page().id === "date-picker"}>
                <DateExample />
              </If>
              <If when={page().id === "controls"}>
                <Examples />
              </If>
              <If when={page().id === "type"}>
                <Selectable>
                  <Each of={Object.keys(type) as (keyof typeof type)[]}>
                    {(size) => (
                      <Section name={size() + " · " + type[size()] + " pt"}>
                        <Label text="仓库与变更" size={size()} />
                      </Section>
                    )}
                  </Each>
                  <Text style={{ fontFamily: monoFamily, color: colors().ink }}>d00b0360</Text>
                </Selectable>
              </If>
              <If when={page().id === "colors"}>
                <Each of={tones}>
                  {(tone) => (
                    <View class="flex-row items-center gap-3 py-2">
                      <View
                        class="w-7 h-7 rounded-md"
                        style={{
                          backgroundColor: colors()[tone()],
                          borderWidth: 1,
                          borderColor: colors().line,
                        }}
                      />
                      <Label text={tone()} grow />
                      <Label text={colors()[tone()]} mono size="meta" tone="muted" />
                    </View>
                  )}
                </Each>
              </If>
              <If when={page().id === "details"}>
                <GitExamples />
              </If>
              <If when={page().id === "files"}>
                <View
                  class="p-3 rounded-lg"
                  style={{ width: layout.sidebar, height: 430, backgroundColor: colors().sidebar }}
                >
                  <FileTree
                    gutter={12}
                    checked={checked()}
                    check={(ids) => checked.set(ids)}
                    select={() => {}}
                    groups={[
                      {
                        title: "Changes",
                        files: [
                          {
                            path: "src/shell/App.tsx",
                            source: "work",
                            status: "M",
                            added: 12,
                            deleted: 3,
                          },
                          {
                            path: "src/shell/Sidebar.tsx",
                            source: "work",
                            status: "M",
                            added: 36,
                            deleted: 8,
                          },
                          {
                            path: "src/git/parsers/status.ts",
                            source: "index",
                            status: "A",
                            added: 84,
                          },
                          {
                            path: "src/git/parsers/legacy.ts",
                            source: "index",
                            status: "D",
                            deleted: 42,
                          },
                          {
                            path: "package.json",
                            source: "work",
                            status: "M",
                            added: 2,
                            deleted: 1,
                          },
                          { path: "README.md", source: "index", status: "A", added: 15 },
                          { path: "assets/头像.png", source: "work", status: "M", binary: true },
                        ],
                      },
                    ]}
                  />
                </View>
              </If>
              <If when={page().id === "icons"}>
                <Each of={glyphs}>
                  {(group, i) => (
                    <Section name={["Repository", "Actions", "Layout", "Files"][i()]}>
                      <View class="flex-row">
                        <Each of={group()}>
                          {(name) => (
                            <View class="flex-1 items-center gap-2">
                              <Icon name={name()} color={colors().ink} />
                              <Label text={name()} size="small" tone="muted" />
                            </View>
                          )}
                        </Each>
                      </View>
                    </Section>
                  )}
                </Each>
              </If>
            </View>
          </Scroll>
        }
      >
        <If
          when={page().id === "diff"}
          else={
            <If when={page().id === "blame"} else={<MergeGallery />}>
              <BlameGallery />
            </If>
          }
        >
          <DiffGallery />
        </If>
      </If>
    </View>
  );
}

export function openGallery() {
  const gallery = Window.get("gallery");
  if (gallery) gallery.focus();
  else
    Window.open(() => <Feedback render={Gallery} />, {
      id: "gallery",
      title: "Gallery",
      defaultSize: { width: 850, height: 620 },
      minSize: { width: 650, height: 440 },
    });
}
