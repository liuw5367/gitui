import { cleanup, effect, signal, View } from "nsh";
import { Editor, type EditorRef } from "nsh/base";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { Split, SplitPane } from "../../ui/Split";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";
import { ConflictBlocks } from "./ConflictBlocks";
import { ConflictFiles } from "./ConflictFiles";

interface ConflictFile { path: string; unresolved: boolean; selected: boolean }

interface MergeSnapshot {
  labels: Record<string, string>;
  filesMode: "tree" | "list";
  filesOpen: boolean;
  data: {
    tabId: number;
    open: boolean;
    branch: string;
    operation: string;
    hasOperation: boolean;
    paths: ConflictFile[];
    selectedPath: string | null;
    selectedIndex: number;
    total: number;
    unresolved: number;
    result: string;
    resultKind: "text" | "binary" | "delete";
    isUnresolved: boolean;
    hasMarkers: boolean;
    canContinue: boolean;
    canAcceptBoth: boolean;
    externalMerge: boolean;
    ours: string | null;
    theirs: string | null;
    base: string | null;
    oursPresent: boolean;
    theirsPresent: boolean;
    binary: boolean;
    binarySelected: boolean;
    error: string | null;
  } | null;
}

function format(label: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`%{${key}}`, String(value)), label);
}

function CodePane(props: {
  title: string;
  text: string | null;
  present: boolean;
  path: string;
  labels: Record<string, string>;
  editorRef: (ref: EditorRef) => void;
  onScroll: (offset: { x: number; y: number }) => void;
}) {
  const label = (key: string) => props.labels[key] ?? key;
  let body;
  if (!props.present) {
    body = <View class="w-full min-h-0 flex-1 items-center justify-center"><AppText size="secondary" tone="muted">{label("conflicts.sideDeleted")}</AppText></View>;
  } else if (props.text === null) {
    body = <View class="w-full min-h-0 flex-1 items-center justify-center"><AppText size="secondary" tone="muted">{label("conflicts.binaryPane")}</AppText></View>;
  } else {
    body = <Editor
      ref={props.editorRef}
      class="w-full min-h-0 flex-1"
      value={props.text}
      language={props.path}
      readOnly
      lineNumbers
      fontSize={metrics.codeFont}
      lineHeight={metrics.codeLine}
      accessibilityLabel={props.title}
      onScroll={(event) => props.onScroll(event.offset)}
    />;
  }
  return (
    <View class="w-full h-full min-w-0 flex-col" style={{ backgroundColor: color("content") }}>
      <View class="w-full shrink-0 flex-row items-center border-b px-2.5" style={{ height: 30, backgroundColor: color("panel"), borderColor: color("line-soft") }}>
        <AppText size="secondary" tone="secondary">{props.title}</AppText>
      </View>
      {body}
    </View>
  );
}

/** TSX conflict sheet. Rust still validates the operation and writes selected results to Git. */
export function MergePage(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<MergeSnapshot | undefined>(undefined);
  const oursEditor = signal<EditorRef | undefined>(undefined);
  const resultEditor = signal<EditorRef | undefined>(undefined);
  const theirsEditor = signal<EditorRef | undefined>(undefined);
  const activeBlock = signal(0);
  let active = true;
  let loading = false;
  let lastSnapshot = "";
  let lastPath: string | null = null;
  let syncingScroll = false;

  effect(() => {
    active = true;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.mergePageSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        const next = JSON.parse(serialized) as MergeSnapshot;
        snapshot.set(next);
        if (next.data?.selectedPath !== lastPath) {
          lastPath = next.data?.selectedPath ?? null;
          activeBlock.set(0);
        }
      } catch {
        // The tab can close while conflict state is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 250);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const send = (action: string, value = "", index = 0) => props.api()?.mergePageAction(action, value, index);
  const syncScroll = (source: "ours" | "result" | "theirs", offset: { x: number; y: number }) => {
    if (syncingScroll) return;
    syncingScroll = true;
    const targetRefs = source === "ours"
      ? [resultEditor(), theirsEditor()]
      : source === "theirs"
        ? [oursEditor(), resultEditor()]
        : [oursEditor(), theirsEditor()];
    for (const target of targetRefs) target?.setScrollOffset({ x: offset.x, y: offset.y });
    setTimeout(() => { syncingScroll = false; }, 0);
  };

  return <Each of={[snapshot()]}>{() => {
    const current = snapshot();
    const data = current?.data;
    if (!current || !data?.open) return <View />;
    const labels = current.labels;
    const label = (key: string) => labels[key] ?? key;
    const selectedPath = data.selectedPath;
    const resultIsText = data.resultKind === "text";
    const unresolved = data.isUnresolved;
    const summary = format(label("conflicts.operationSummary"), { operation: data.operation, branch: data.branch });
    const fileCount = format(label("conflicts.fileCounts"), { files: data.total, unresolved: data.unresolved });
    const status = format(label("conflicts.unresolved"), { count: data.unresolved });
    const selectPath = (path: string) => send("select-file", path);
    const applyBlock = (index: number, side: "ours" | "theirs" | "both") => send("apply-block", side, index);

    return (
      <View testID="merge-tsx" class="absolute inset-0 z-[130] flex-col items-center justify-center" style={{ backgroundColor: color("overlay"), paddingTop: metrics.mergeLayerPadTop, paddingHorizontal: metrics.mergeLayerPadHorizontal }}>
        <View class="relative w-full min-w-0 flex-col overflow-hidden rounded-xl border shadow-lg" style={{ maxWidth: metrics.mergeSheetMaxWidth, height: metrics.mergeSheetHeight, backgroundColor: color("content"), borderColor: color("line") }}>
          <View class="w-full shrink-0 flex-row items-center gap-2.5 border-b px-3.5" style={{ height: metrics.mergeHeaderHeight, backgroundColor: color("panel"), borderColor: color("line") }}>
            <View class="rounded border px-2 py-0.5" style={{ backgroundColor: color("accent-soft"), borderColor: color("line") }}><AppText size="meta" tone="secondary">{data.operation}</AppText></View>
            <AppText class="min-w-0 font-semibold">{label("conflicts.resolveTitle")}</AppText>
            <AppText size="secondary" tone="muted" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{summary}</AppText>
            <AppText size="secondary" tone="muted" class="shrink-0">{fileCount}</AppText>
            <AppButton small tone="ghost" accessibilityLabel={label("conflicts.closeEditor")} tooltip={label("conflicts.closeEditor")} onPress={() => send("close")}><AppIcon name="x" size={13} tone="muted" /></AppButton>
          </View>

          <View class="w-full shrink-0 flex-row items-center gap-1.5 border-b px-3" style={{ height: metrics.mergeToolbarHeight, borderColor: color("line") }}>
            <AppButton small disabled={!unresolved || !data.oursPresent} onPress={() => send("accept-ours")}><AppText size="secondary">{label("conflicts.acceptOurs")}</AppText></AppButton>
            <AppButton small disabled={!unresolved || !data.theirsPresent} onPress={() => send("accept-theirs")}><AppText size="secondary">{label("conflicts.acceptTheirs")}</AppText></AppButton>
            <AppButton small disabled={!unresolved || !data.canAcceptBoth} onPress={() => send("accept-both")}><AppText size="secondary">{label("conflicts.acceptBoth")}</AppText></AppButton>
            <View class="mx-1 h-4 w-px" style={{ backgroundColor: color("line") }} />
            <AppButton small disabled={!unresolved || data.hasMarkers || (data.binary && !data.binarySelected)} onPress={() => send("mark-resolved")}><AppText size="secondary">{label("conflicts.markResolved")}</AppText></AppButton>
            {data.externalMerge && unresolved && !data.binary && data.oursPresent && data.theirsPresent
              ? <AppButton small onPress={() => send("open-external")}><AppText size="secondary">{label("conflicts.openExternal")}</AppText></AppButton>
              : null}
            <View class="min-w-0 flex-1" />
            <AppButton small tone="ghost" disabled={data.total === 0 || data.selectedIndex === 0} accessibilityLabel={label("conflicts.previousFile")} tooltip={label("conflicts.previousFile")} onPress={() => send("previous-file")}><AppIcon name="chev-left" size={12} tone="muted" /></AppButton>
            <AppText size="meta" tone="muted">{data.total === 0 ? "0 / 0" : `${data.selectedIndex + 1} / ${data.total}`}</AppText>
            <AppButton small tone="ghost" disabled={data.total === 0 || data.selectedIndex + 1 >= data.total} accessibilityLabel={label("conflicts.nextFile")} tooltip={label("conflicts.nextFile")} onPress={() => send("next-file")}><AppIcon name="chev-right" size={12} tone="muted" /></AppButton>
            <AppButton small selected={current.filesOpen} accessibilityLabel={label("conflicts.files")} onPress={() => send("toggle-files")}><AppIcon name="folder" size={12} tone="muted" /></AppButton>
          </View>

          {data.error ? <View class="w-full shrink-0 border-b px-3 py-1.5" style={{ backgroundColor: color("del-bg"), borderColor: color("line") }}><AppText size="secondary" tone="danger">{data.error}</AppText></View> : null}

          {data.isUnresolved && resultIsText ? <ConflictBlocks
            text={data.result}
            labels={labels}
            active={activeBlock()}
            onActive={(index, line) => {
              activeBlock.set(index);
              resultEditor()?.goToLine(line);
            }}
            onApply={applyBlock}
          /> : null}

          <View class="w-full min-h-0 flex-1">
            {selectedPath ? <Split axis="horizontal" class="w-full h-full">
              <SplitPane minSize={120}><CodePane title={label("conflicts.ours")} text={data.ours} present={data.oursPresent} path={selectedPath} labels={labels} editorRef={(ref) => oursEditor.set(ref)} onScroll={(offset) => syncScroll("ours", offset)} /></SplitPane>
              <SplitPane minSize={180}>
                <View class="w-full h-full min-w-0 flex-col" style={{ backgroundColor: color("field") }}>
                  <View class="w-full shrink-0 flex-row items-center border-b px-2.5" style={{ height: 30, borderColor: color("line-soft") }}>
                    <AppText size="secondary" tone="secondary">{label("conflicts.result")}</AppText>
                    <View class="min-w-0 flex-1" />
                    <AppText size="meta" tone={unresolved ? "muted" : "success"}>{label(unresolved ? "conflicts.resultEditable" : "conflicts.fileResolved")}</AppText>
                  </View>
                  {data.resultKind === "binary"
                    ? <View class="w-full min-h-0 flex-1 items-center justify-center px-4"><AppText size="secondary" tone="muted" class="text-center">{label(data.isUnresolved ? "conflicts.binaryChooseSide" : "conflicts.binarySelected")}</AppText></View>
                    : <Editor
                      ref={(ref) => resultEditor.set(ref)}
                      class="w-full min-h-0 flex-1"
                      value={data.result}
                      language={selectedPath}
                      readOnly={!unresolved || data.resultKind === "delete"}
                      lineNumbers
                      softWrap={false}
                      fontSize={metrics.codeFont}
                      lineHeight={metrics.codeLine}
                      placeholder={label(data.resultKind === "delete" ? "conflicts.resultWillDelete" : "conflicts.resultPlaceholder")}
                      accessibilityLabel={label("conflicts.result")}
                      onChange={(event) => send("update-result", event.value)}
                      onScroll={(event) => syncScroll("result", event.offset)}
                    />}
                </View>
              </SplitPane>
              <SplitPane minSize={120}><CodePane title={label("conflicts.theirs")} text={data.theirs} present={data.theirsPresent} path={selectedPath} labels={labels} editorRef={(ref) => theirsEditor.set(ref)} onScroll={(offset) => syncScroll("theirs", offset)} /></SplitPane>
            </Split> : <View class="w-full h-full items-center justify-center"><AppText size="body" tone="secondary">{label("conflicts.allResolved")}</AppText></View>}
          </View>

          <View class="w-full shrink-0 flex-row items-center gap-2 border-t px-3.5" style={{ height: metrics.mergeFooterHeight, backgroundColor: color("panel"), borderColor: color("line") }}>
            <View class="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: data.unresolved === 0 ? color("ok") : color("danger") }} />
            <AppText size="secondary" tone="secondary">{status}</AppText>
            <AppText size="secondary" tone="muted" class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{label("conflicts.resultHint")}</AppText>
            <AppButton small disabled={!data.hasOperation} onPress={() => send("abort")}><AppText size="secondary">{format(label("conflicts.abort"), { operation: data.operation })}</AppText></AppButton>
            <AppButton small tone="primary" disabled={!data.canContinue} onPress={() => send("continue")}><AppText size="secondary">{format(label("conflicts.applyContinue"), { operation: data.operation })}</AppText></AppButton>
          </View>

          {current.filesOpen ? <ConflictFiles
            files={data.paths}
            selectedPath={selectedPath}
            mode={current.filesMode}
            labels={labels}
            onSelect={(path) => { selectPath(path); send("toggle-files"); }}
            onMode={(mode) => send("files-mode", mode)}
            onClose={() => send("toggle-files")}
          /> : null}
        </View>
      </View>
    );
  }}</Each>;
}
