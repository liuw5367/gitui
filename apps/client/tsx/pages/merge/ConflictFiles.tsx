import { signal, View } from "nsh";
import { Tree as NativeTree, type TreeEntry, type TreeItem } from "nsh/base";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

interface ConflictFile {
  path: string;
  unresolved: boolean;
  selected: boolean;
}

function makeTree(files: ConflictFile[]): TreeItem[] {
  const root: TreeItem[] = [];
  for (const file of files) {
    const parts = file.path.split("/");
    let items = root;
    let prefix = "";
    for (const part of parts.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      let folder = items.find((item) => item.id === `directory:${prefix}`);
      if (!folder) {
        folder = { id: `directory:${prefix}`, label: part, children: [] };
        items.push(folder);
      }
      items = folder.children ?? (folder.children = []);
    }
    items.push({ id: `file:${file.path}`, label: parts.at(-1) ?? file.path });
  }
  return root;
}

function directoryIds(items: TreeItem[]): string[] {
  return items.flatMap((item) => item.id.startsWith("directory:")
    ? [item.id, ...directoryIds(item.children ?? [])]
    : []);
}

/** Tree/list picker for unresolved and already resolved paths in the current operation. */
export function ConflictFiles(props: {
  files: ConflictFile[];
  selectedPath: string | null;
  mode: "tree" | "list";
  labels: Record<string, string>;
  onSelect: (path: string) => void;
  onMode: (mode: "tree" | "list") => void;
  onClose: () => void;
}) {
  const expanded = signal<string[]>([]);
  let initialized = false;
  const label = (key: string) => props.labels[key] ?? key;
  const items = props.mode === "tree"
    ? makeTree(props.files)
    : props.files.map((file) => ({ id: `file:${file.path}`, label: file.path }));
  if (!initialized) {
    initialized = true;
    expanded.set(directoryIds(items));
  }
  const renderItem = (entry: TreeEntry) => {
    const directory = entry.folder;
    const path = entry.id.replace(/^(file|directory):/, "");
    const file = directory ? undefined : props.files.find((candidate) => candidate.path === path);
    return (
      <View class="w-full h-7 flex-row items-center gap-1.5 pr-1" style={{ paddingLeft: 5 + entry.depth * 12 }}>
        {directory ? <View class="group-aria-expanded:rotate-90"><AppIcon name="chev-right" size={metrics.toolbarIconSize} tone="muted" /></View> : <View class="w-3 shrink-0" />}
        <AppIcon name={directory ? "folder" : "file"} size={metrics.toolbarIconSize} tone="muted" />
        <AppButton small tone="ghost" class="min-w-0 flex-1 justify-start overflow-hidden px-1" selected={file?.selected} tooltip={path} onPress={file ? () => props.onSelect(file.path) : undefined}>
          <AppText size="secondary" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis-start" style={{ color: file?.unresolved ? color("text") : color("text3") }}>{entry.label}</AppText>
        </AppButton>
        {file?.unresolved ? <View class="mr-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color("danger") }} /> : null}
      </View>
    );
  };

  return (
    <View class="absolute inset-0 z-20 flex-col items-end pt-20 pr-3" style={{ backgroundColor: color("overlay") }} onPress={props.onClose}>
      <View class="w-80 max-h-96 flex-col overflow-hidden rounded-lg border shadow-lg" style={{ backgroundColor: color("panel"), borderColor: color("line") }} onPress={(event) => event.stopPropagation()}>
        <View class="w-full h-9 flex-row items-center gap-2 border-b px-3" style={{ borderColor: color("line") }}>
          <AppText size="secondary" class="min-w-0 flex-1 font-semibold">{label("conflicts.files")}</AppText>
          <AppButton small tone="ghost" accessibilityLabel={label(props.mode === "tree" ? "conflicts.list" : "conflicts.tree")} onPress={() => props.onMode(props.mode === "tree" ? "list" : "tree")}><AppIcon name={props.mode === "tree" ? "list" : "tree"} size={12} tone="muted" /></AppButton>
          <AppButton small tone="ghost" accessibilityLabel={label("common.close")} onPress={props.onClose}><AppIcon name="x" size={12} tone="muted" /></AppButton>
        </View>
        {props.files.length === 0
          ? <View class="w-full h-20 items-center justify-center"><AppText size="secondary" tone="muted">{label("conflicts.noFiles")}</AppText></View>
          : <NativeTree
            items={items}
            expanded={expanded()}
            selected={props.selectedPath ? `file:${props.selectedPath}` : null}
            onExpandedChange={({ expanded: next }) => expanded.set(next)}
            onSelectedChange={({ selected }) => {
              if (selected?.startsWith("file:")) props.onSelect(selected.slice(5));
            }}
            accessibilityLabel={label("conflicts.files")}
            class="w-full min-h-0 flex-1 px-1 py-1"
            itemClass="group h-7 flex-row items-center rounded-sm px-1 hover:bg-accent selected:bg-accent focus-visible:outline focus-visible:outline-ring"
            itemStyle={{ color: color("text"), fontSize: metrics.secondaryFont }}
            listClass="flex-col"
            renderItem={renderItem}
          />}
      </View>
    </View>
  );
}
