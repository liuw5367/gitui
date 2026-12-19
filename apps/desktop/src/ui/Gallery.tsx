import { FileTree } from "./files/FileTree";
import { Feedback, FeedbackExamples } from "./Feedback";
import { Selectable } from "./Copy";
import { colorScheme, signal, Scroll, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { colors, transition, type, type Tone } from "../design/theme";
import { Button, Label, Segments } from "./Controls";
import { Icon, type IconName } from "./Icon";

const pages = [
  { name: "Controls", icon: "Box", hint: "Actions, navigation and interaction states" },
  { name: "Typography", icon: "FileText", hint: "System text and selectable code" },
  { name: "Colors", icon: "Palette", hint: "Semantic roles in the current system appearance" },
  { name: "Icons", icon: "Layers", hint: "Lucide · 16 pt" },
  { name: "File Tree", icon: "ListTree", hint: "Sidebar width · ⌘ / Shift to select multiple files" },
] as const;
const glyphs: IconName[][] = [
  ["GitBranch", "GitCommitHorizontal", "GitMerge", "FolderGit2"],
  ["ArrowDown", "ArrowUp", "RefreshCw", "Check"],
  ["PanelLeft", "Maximize2", "Minimize2", "Columns2"],
  ["Folder", "FileCode", "FileText", "Copy"],
];
const tones: Tone[] = ["canvas", "sidebar", "ink", "muted", "accent", "selected", "positive", "negative", "modified"];

function Section(p: { name: string; children?: import("nsh/types").JSX.Element }) {
  return <View class="gap-3 pt-4 pb-5" style={{ borderTopWidth: 1, borderColor: colors().line }}>
    <Label text={p.name} bold />
    {p.children}
  </View>;
}

function Examples() {
  const tab = signal("Changes");
  const feedback = signal("Ready");
  return <View>
    <Section name="Buttons">
      <View class="flex-row items-center gap-3">
        <Button label="Commit" primary icon="Check" action={() => feedback.set("Commit pressed")} />
        <Button label="Fetch" icon="RefreshCw" action={() => feedback.set("Fetch pressed")} />
        <Button label="Push" icon="ArrowUp" disabled action={() => {}} />
      </View>
      <Label text={feedback()} tone="muted" size="meta" />
    </Section>
    <Section name="Sidebar navigation">
      <View style={{ maxWidth: 310 }}>
        <Segments label="Sidebar" options={["Changes", "Branches", "Commit"]} value={tab()}
          change={value => { transition(); tab.set(value); }} />
      </View>
      <Label text={"Selected · " + tab()} size="meta" tone="muted" />
    </Section>
    <Section name="Feedback"><FeedbackExamples /></Section>
    <Section name="File status">
      <Each of={["Modified", "Added", "Deleted"]}>{(name, index) =>
        <View class="flex-row items-center gap-3">
          <Icon name="FileCode" color={colors().muted} />
          <Label text={["App.tsx", "Toolbar.tsx", "legacy.ts"][index()]} grow />
          <Label text={name()} tone={index() === 0 ? "modified" : index() === 1 ? "positive" : "negative"} />
        </View>
      }</Each>
    </Section>
  </View>;
}

export function Gallery() {
  const checked = signal(new Set(["work:src/shell/App.tsx"]));
  const page = signal(0);
  return <View class="flex-1 flex-row" style={{ backgroundColor: colors().canvas }}>
    <View class="px-3 py-5 gap-1" style={{ width: 174, backgroundColor: colors().sidebar,
      borderRightWidth: 1, borderColor: colors().line }}>
      <View class="px-2 pb-3"><Label text="UI Gallery" bold size="title" /></View>
      <Each of={pages}>{(item, index) =>
        <View role="button" onPress={() => page.set(index())} class="flex-row items-center gap-2 px-2 h-8 rounded-md hover:bg-black/5"
          style={{ backgroundColor: page() === index() ? colors().selected : undefined }}>
          <Icon name={item().icon} color={colors().accent} />
          <Label text={item().name} bold={page() === index()} />
        </View>
      }</Each>
      <View class="flex-1" />
      <Label text={"System · " + colorScheme()} size="meta" tone="muted" />
    </View>
    <Scroll class="flex-1">
      <View class="p-6" style={{ maxWidth: 760 }}>
        <Label text={pages[page()].name} size="heading" bold />
        <View class="pt-1 pb-5"><Label text={pages[page()].hint} tone="muted" /></View>
        <If when={page() === 0}><Examples /></If>
        <If when={page() === 1}>
          <Selectable>
            <Each of={Object.keys(type) as (keyof typeof type)[]}>{size =>
              <Section name={size() + " · " + type[size()] + " pt"}>
                <Label text="GitUI · 仓库与变更" size={size()} />
              </Section>
            }</Each>
            <Text style={{ fontFamily: "Menlo", color: colors().ink }}>d00b036</Text>
          </Selectable>
        </If>
        <If when={page() === 2}>
          <Each of={tones}>{tone =>
            <View class="flex-row items-center gap-3 py-2">
              <View class="w-7 h-7 rounded-md" style={{ backgroundColor: colors()[tone()], borderWidth: 1, borderColor: colors().line }} />
              <Label text={tone()} grow /><Label text={colors()[tone()]} mono size="meta" tone="muted" />
            </View>
          }</Each>
        </If>
        <If when={page() === 4}>
          <View class="p-3 rounded-lg" style={{width:278,height:430,backgroundColor:colors().sidebar}}>
            <FileTree checked={checked()} check={ids => checked.set(ids)} select={() => {}} groups={[{ title:"Default Changelist", files:[
              {path:"src/shell/App.tsx",source:"work",status:"M",added:12,deleted:3},
              {path:"src/shell/Sidebar.tsx",source:"work",status:"M",added:36,deleted:8},
              {path:"src/git/parsers/status.ts",source:"index",status:"A",added:84},
              {path:"src/git/parsers/legacy.ts",source:"index",status:"D",deleted:42},
              {path:"package.json",source:"work",status:"M",added:2,deleted:1},
              {path:"README.md",source:"index",status:"A",added:15},
              {path:"assets/头像.png",source:"work",status:"M",binary:true},
            ]}]} />
          </View>
        </If>
        <If when={page() === 3}>
          <Each of={glyphs}>{(group, i) =>
            <Section name={["Repository", "Actions", "Layout", "Files"][i()]}>
              <View class="flex-row">
                <Each of={group()}>{name =>
                  <View class="flex-1 items-center gap-2">
                    <Icon name={name()} color={colors().ink} /><Label text={name()} size="small" tone="muted" />
                  </View>
                }</Each>
              </View>
            </Section>
          }</Each>
        </If>
      </View>
    </Scroll>
  </View>;
}

export function openGallery() {
  const gallery = Window.get("gallery");
  if (gallery) gallery.focus();
  else Window.open(() => <Feedback render={Gallery} />, { id: "gallery", title: "GitUI · Gallery",
    defaultSize: { width: 850, height: 620 }, minSize: { width: 650, height: 440 } });
}
