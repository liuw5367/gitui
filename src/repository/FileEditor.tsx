import { Image } from "nsh";
import { imagePath, imagePreview } from "../git/media";
import { blameLines } from "../git/blame";
import { editorMarks } from "../ui/diff/editorMarks";
import { QuickFile } from "./QuickFile";
import { splitPreference } from "../ui/split";
import { ExternalFileActions } from "../ui/files/ExternalFileActions";
import { fileIcon } from "../ui/files/appearance";
import { Icon } from "../ui/Icon";
import { editorSearch } from "../ui/EditorSearch";
import { diffStyles } from "../ui/diff/display";
import { shortcut, shortcutLabel } from "../settings/shortcuts";
import { t } from "../settings/i18n";
import { cleanup, effect, keymap, signal, Scroll, View } from "nsh";
import { Menu } from "nsh/desktop";
import { Editor, DiffView } from "nsh/base";
import type { ContextMenuEvent, ViewRef } from "nsh/types";
import {
  UnsupportedDocument,
  openDocument,
  saveDocument,
  workFiles,
  type Document,
} from "../git/editor";
import type { Change } from "../git/parse";
import { colors, layout } from "../design/theme";
import { Button, Label, Hint } from "../ui/Controls";
import { FileTree } from "../ui/files/FileTree";
import type { Workbench } from "./workbench";

export function FileEditor(p: {
  w: Workbench;
  close: () => void;
  guard: (paths: string[], message: string, proceed: () => void) => void;
}) {
  const w = p.w;
  const picture = signal("");
  const unsupported = signal("");
  const files = signal<Change[]>([]),
    current = signal<Change | null>(null);
  const original = signal<Document | null>(null),
    text = signal("");
  const preview = signal(false);
  const annotate = signal(false),
    cursor = signal(1),
    attribution = signal("");
  effect(() => {
    attribution.set("");
    const doc = original();
    if (!annotate() || !doc || preview()) return;
    const line = cursor(),
      input = text();
    if (!input) return;
    const timer = setTimeout(
      () =>
        void w.read(
          "Editor blame",
          async (git) => {
            try {
              // 末尾空行没有可追溯的内容。停稳后再检查，不在每次移动光标时拆分全文。
              if (input.endsWith("\n")) {
                let start = 0;
                for (let n = 1; n < line; n++) {
                  start = input.indexOf("\n", start) + 1;
                  if (!start || start === input.length) return "";
                }
              }
              const raw = await git.run(
                [
                  "blame",
                  "--line-porcelain",
                  "--no-textconv",
                  "--contents",
                  "-",
                  "-L",
                  line + "," + line,
                  "--",
                  doc.path,
                ],
                { input },
              );
              const row = blameLines(raw)[0];
              return row && row.sha !== "0".repeat(row.sha.length)
                ? row.sha.slice(0, 8) + " · " + row.author + " · " + row.title
                : t("Uncommitted line");
            } catch {
              return t("Line blame unavailable");
            }
          },
          (value) => attribution.set(value),
        ),
      350,
    );
    cleanup(() => {
      clearTimeout(timer);
      w.cancel("Editor blame");
    });
  });
  const marks = signal<ReturnType<typeof editorMarks>>([]);
  effect(() => {
    const doc = original(),
      value = text();
    if (!doc || doc.text === value || preview()) return marks.set([]);
    const timer = setTimeout(() => marks.set(editorMarks(doc.text, value)), 140);
    cleanup(() => clearTimeout(timer));
  });
  const reload = signal(false),
    note = signal("");
  const dirty = () => !!original() && original()!.text !== text();
  const blocked = () => !!w.writing() || w.busy().includes("Changes");
  const prefs = w.diffOptions;
  const quick = signal(false);
  const openQuick = () => {
    if (!w.writing() && !reload()) quick.set(true);
  };
  cleanup(keymap.bind("mod+p", openQuick));
  const tree = splitPreference("editor.sidebar", 246, 202, 520);
  const width = signal(760),
    sidebar = signal(true);
  const treeWidth = () => Math.min(tree.value(), Math.max(202, width() - 475));
  let origin = 0;
  const tabs = signal<Change[]>([]);
  const tabRefs = new Map<string, ViewRef>();
  // 当前标签或标签集合变化后确保活动标签完整可见，例如新开文件、切换或批量关闭。
  let revealedTabs = "";
  effect(() => {
    const path = current()?.path ?? "";
    const list = tabs();
    if (!path || !list.length) {
      revealedTabs = "";
      return;
    }
    const key = path + "\u0000" + list.length;
    if (key === revealedTabs) return;
    revealedTabs = key;
    const reveal = () => tabRefs.get(path)?.reveal({ horizontal: "nearest", animated: false });
    if (tabRefs.has(path)) reveal();
    else {
      // 新标签在本轮提交后挂载，待布局完成再定位。
      const timer = setTimeout(reveal, 0);
      cleanup(() => clearTimeout(timer));
    }
  });
  function resetDocument() {
    w.cancel("Document");
    current.set(null);
    original.set(null);
    text.set("");
    note.set("");
    unsupported.set("");
    picture.set("");
    w.cancel("Editor picture");
    preview.set(false);
    reload.set(false);
    find.visible.set(false);
  }
  // 只拦截本次关闭操作会移除的未保存文件，其余标签页草稿保持不变。
  const closingMessage = "Save changes before closing?";
  function changedPaths(list: Change[]) {
    return list
      .filter((file) => w.fileDrafts.has(file.path) || (current()?.path === file.path && dirty()))
      .map((file) => file.path);
  }
  function removeTab(file: Change) {
    const i = tabs().findIndex((t) => t.path === file.path);
    if (i === -1) return;
    const next = tabs().filter((t) => t.path !== file.path);
    tabs.set(next);
    if (current()?.path !== file.path) return;
    if (next.length) return show(next[Math.min(i, next.length - 1)]);
    resetDocument();
  }
  function closeTab(file: Change) {
    if (w.writing()) return;
    p.guard(changedPaths([file]), closingMessage, () => removeTab(file));
  }
  // 批量关闭后若活动标签被移除，优先选中触发菜单的标签；否则保留当前文档。
  function applyTabs(next: Change[], selected: Change) {
    tabs.set(next);
    if (next.some((t) => t.path === current()?.path)) return;
    show(next.find((t) => t.path === selected.path) ?? next[0]);
  }
  function closeLeft(file: Change) {
    if (w.writing()) return;
    const list = tabs();
    const i = list.findIndex((t) => t.path === file.path);
    if (i <= 0) return;
    const removed = list.slice(0, i);
    p.guard(changedPaths(removed), closingMessage, () => applyTabs(list.slice(i), file));
  }
  function closeRight(file: Change) {
    if (w.writing()) return;
    const list = tabs();
    const i = list.findIndex((t) => t.path === file.path);
    if (i === -1 || i === list.length - 1) return;
    const removed = list.slice(i + 1);
    p.guard(changedPaths(removed), closingMessage, () => applyTabs(list.slice(0, i + 1), file));
  }
  function closeOthers(file: Change) {
    if (w.writing()) return;
    const list = tabs();
    const i = list.findIndex((t) => t.path === file.path);
    if (i === -1 || list.length === 1) return;
    const removed = list.filter((t) => t.path !== file.path);
    p.guard(changedPaths(removed), closingMessage, () => applyTabs([list[i]], file));
  }
  function closeAll() {
    if (w.writing() || !tabs().length) return;
    const removed = tabs();
    p.guard(changedPaths(removed), closingMessage, () => {
      tabs.set([]);
      resetDocument();
    });
  }
  function tabMenu(file: Change, e: ContextMenuEvent) {
    const list = tabs();
    const i = list.findIndex((t) => t.path === file.path);
    if (i === -1) return;
    const busy = !!w.writing();
    void Menu.popup(
      [
        { label: t("Close"), disabled: busy, onSelect: () => closeTab(file) },
        { type: "separator" },
        { label: t("Close left"), disabled: busy || i === 0, onSelect: () => closeLeft(file) },
        {
          label: t("Close right"),
          disabled: busy || i === list.length - 1,
          onSelect: () => closeRight(file),
        },
        {
          label: t("Close others"),
          disabled: busy || list.length === 1,
          onSelect: () => closeOthers(file),
        },
        { type: "separator" },
        { label: t("Close all"), disabled: busy, onSelect: closeAll },
      ],
      e.pagePosition,
    ).catch((err) => w.errors.update((old) => ({ ...old, Menu: String(err) })));
  }
  function modified(file: Change) {
    return current()?.path === file.path ? dirty() : w.fileDrafts.has(file.path);
  }

  const find = editorSearch(() => blocked() || reload() || preview());
  const FindBar = find.Bar;
  effect(() => {
    if (!original() || preview()) find.detach();
  });
  function openSearch() {
    if (!original() || reload()) return;
    preview.set(false);
    find.visible.set(true);
  }
  cleanup(keymap.bind("mod+f", openSearch));
  effect(() => {
    if (find.visible() || preview())
      return keymap.bind("escape", () => {
        if (preview()) preview.set(false);
        else find.close();
      });
  });
  function show(file: Change) {
    if (w.writing()) return;
    preview.set(false);
    find.visible.set(false);
    unsupported.set("");
    picture.set("");
    w.cancel("Editor picture");
    if (!tabs().some((t) => t.path === file.path)) tabs.set([...tabs(), file]);
    current.set(file);
    cursor.set(1);
    original.set(null);
    text.set("");
    reload.set(false);
    note.set("");
    void w.read(
      "Document",
      (git) =>
        openDocument(git, file.path).catch((error) => {
          if (error instanceof UnsupportedDocument) return error;
          throw error;
        }),
      (disk) => {
        if (disk instanceof UnsupportedDocument) {
          unsupported.set(disk.message);
          if (imagePath(file.path))
            void w.read(
              "Editor picture",
              async (git) => {
                const result = await imagePreview(git, { ...file, status: "A" }, null).catch(
                  () => undefined,
                );
                return result?.media?.[0]?.src ?? "";
              },
              (src) => picture.set(src),
            );
          return;
        }
        const draft = w.fileDrafts.get(file.path);
        text.set(draft?.text ?? disk.text);
        original.set(draft?.original ?? disk);
        if (draft && draft.original.text !== disk.text)
          note.set("Disk changed · copy your edits before reloading");
      },
    );
  }
  function edit(value: string) {
    const doc = original();
    if (!doc || w.writing()) return;
    text.set(value);
    if (value === doc.text) w.fileDrafts.delete(doc.path);
    else w.fileDrafts.set(doc.path, { original: doc, text: value });
  }
  function save() {
    const doc = original(),
      value = text();
    if (!doc || !dirty() || blocked() || reload()) return;
    note.set("");
    void w.write(
      "Save file",
      async (git) => {
        try {
          await saveDocument(git, doc, value);
          w.fileDrafts.delete(doc.path);
          original.set({ ...doc, text: value });
          preview.set(false);
          note.set("Saved to working tree");
        } catch (e) {
          note.set(String(e));
          throw e;
        }
      },
      true,
    );
  }
  shortcut("save", save, undefined, () => !!original() && dirty() && !blocked() && !reload());
  const start = w.editorPath();
  let startLine = w.editorLine();
  w.editorLine.set(null);
  if (start) show({ path: start, status: "", source: "work" });
  void w.read("Working files", workFiles, (rows) => files.set(rows));
  cleanup(() => {
    w.cancel("Document");
    w.cancel("Working files");
    w.cancel("Editor picture");
  });
  return (
    <View
      testID="editor-surface"
      onLayout={(e) => width.set(e.bounds.size.width)}
      class="absolute inset-0"
      style={{ backgroundColor: colors().canvas }}
    >
      <View
        desktop={{ windowDrag: true }}
        class="flex-row items-center gap-2 pr-2"
        style={{
          height: layout.toolbar,
          paddingLeft: layout.repositoryLeft,
          backgroundColor: colors().toolbar,
          borderBottomWidth: 1,
          borderColor: colors().line,
        }}
      >
        <View testID="editor-title" class="flex-row flex-1 items-center gap-2">
          <View desktop={{ windowDrag: false }}>
            <Button
              compact
              icon="PanelLeft"
              label="Toggle file tree"
              action={() => sidebar.set(!sidebar())}
            />
          </View>
          <If when={width() > 880 || !current()}>
            <Label text={t("Working tree")} bold />
          </If>
          <Label text={(dirty() ? "● " : "") + (current()?.path ?? "")} grow mono />
        </View>
        <View desktop={{ windowDrag: false }} class="flex-row gap-1 items-center">
          <Button compact icon="FolderOpen" label="Quick open" shortcut="⌘P" action={openQuick} />
          <Button
            compact
            icon="Search"
            label="Find text"
            disabled={!original() || reload()}
            action={openSearch}
          />
          <Button
            compact
            icon={preview() ? "FileCode" : "Columns2"}
            label={preview() ? "Back to editor" : "Preview edits"}
            disabled={!dirty() || reload()}
            action={() => {
              find.visible.set(false);
              preview.set(!preview());
            }}
          />
          <Button
            compact
            icon="GitCommitHorizontal"
            label="Line blame"
            selected={annotate()}
            disabled={!original() || preview()}
            action={() => annotate.set(!annotate())}
          />
          <If
            when={reload()}
            else={
              <>
                <Button
                  compact
                  icon="RefreshCw"
                  label="Reload"
                  disabled={!current() || !!w.writing()}
                  action={() => (dirty() ? reload.set(true) : show(current()!))}
                />
                <Button
                  compact
                  icon="Save"
                  label="Save"
                  disabled={blocked() || !dirty()}
                  action={save}
                />
              </>
            }
          >
            <Button label="Cancel" action={() => reload.set(false)} />
            <Button
              label="Discard draft"
              action={() => {
                w.fileDrafts.delete(current()!.path);
                show(current()!);
              }}
            />
          </If>
          <Button compact label="Close editor" icon="X" action={p.close} />
        </View>
      </View>
      <View class="flex-1 flex-row">
        <If when={sidebar()}>
          <View class="p-2" style={{ width: treeWidth(), backgroundColor: colors().sidebar }}>
            <FileTree
              rootOnly
              revealCurrent
              gutter={8}
              groups={[{ title: "Files", files: files() }]}
              select={show}
              current={current()}
              empty={w.errors()["Working files"] || "No files"}
            />
          </View>
          <View
            testID="file-editor-divider"
            accessibilityLabel="Resize file tree"
            style={{ width: 1, backgroundColor: colors().line, cursor: "col-resize" }}
            hitSlop={{ left: 4, right: 4 }}
            onTouchStart={(e) => {
              tree.begin();
              origin = treeWidth() - e.pageX;
            }}
            onTouchMove={(e) => tree.move(Math.round(Math.min(width() - 475, origin + e.pageX)))}
            onTouchEnd={() => tree.save()}
          />
        </If>
        <View testID="editor-content" class="flex-1 min-w-0">
          <If when={tabs().length > 0}>
            <View
              testID="editor-tabs"
              style={{
                height: 30,
                flexShrink: 0,
                borderBottomWidth: 1,
                borderColor: colors().line,
                backgroundColor: colors().sidebar,
              }}
            >
              <Scroll horizontal scrollbar={false}>
                <View class="flex-row">
                  <Each of={tabs()}>
                    {(tab) => (
                      <View
                        testID={"editor-tab:" + tab().path}
                        ref={(node) => {
                          tabRefs.set(tab().path, node);
                        }}
                        class="flex-row items-center pl-2 pr-1"
                        style={{
                          height: 29,
                          borderRightWidth: 1,
                          borderColor: colors().line,
                          backgroundColor:
                            current()?.path === tab().path ? colors().selected : colors().sidebar,
                        }}
                        onAuxClick={(e) => {
                          if (e.button === "middle") closeTab(tab());
                        }}
                        onContextMenu={(e) => tabMenu(tab(), e)}
                      >
                        <View
                          role="button"
                          class="flex-row items-center gap-1"
                          accessibilityLabel={"Tab " + tab().path}
                          tooltip={<Hint label={tab().path} />}
                          style={{ maxWidth: 190, height: 29 }}
                          onPress={() => {
                            if (current()?.path !== tab().path) show(tab());
                          }}
                        >
                          <Icon name={fileIcon(tab())} size={13} color={colors().muted} />
                          <Label
                            size="meta"
                            text={(modified(tab()) ? "● " : "") + tab().path.split("/").pop()!}
                          />
                        </View>
                        <View
                          role="button"
                          accessibilityLabel={"Close tab " + tab().path}
                          tooltip={<Hint label={"Close tab " + tab().path} />}
                          class="items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10 active:opacity-60"
                          style={{ width: 18, height: 18, marginLeft: 2 }}
                          onPress={() => closeTab(tab())}
                        >
                          <Icon name="X" size={11} color={colors().ink} />
                        </View>
                      </View>
                    )}
                  </Each>
                </View>
              </Scroll>
            </View>
          </If>
          <If
            when={original()}
            else={
              <View testID="editor-placeholder" class="flex-1 items-center justify-center gap-2">
                <If
                  when={unsupported() ? current() : null}
                  else={
                    <Label
                      text={w.errors().Document || t(current() ? "Loading…" : "Choose a file")}
                      tone="muted"
                    />
                  }
                >
                  {(file) => (
                    <View
                      testID="editor-unsupported"
                      class="items-center gap-2 px-3"
                      style={{ maxWidth: "100%" }}
                    >
                      <If
                        when={picture()}
                        else={
                          <Icon
                            name={fileIcon({ ...file(), binary: true })}
                            size={38}
                            color={colors().muted}
                          />
                        }
                      >
                        <Image
                          testID="editor-picture"
                          src={picture()}
                          style={{
                            width: Math.min(480, width() - treeWidth() - 60),
                            height: 190,
                            objectFit: "contain",
                          }}
                        />
                      </If>
                      <Label bold text={file().path.split("/").pop()!} />
                      <If when={!picture()}>
                        <Label text={t(unsupported())} tone="muted" />
                      </If>
                      <ExternalFileActions root={w.repo.root} path={file().path} />
                    </View>
                  )}
                </If>
              </View>
            }
          >
            <FindBar />
            <If
              when={preview()}
              else={
                <Editor
                  ref={(node) => {
                    find.attach(node);
                    if (startLine === null || current()?.path !== start) return;
                    let offset = 0,
                      line = 0;
                    while (line < startLine - 1) {
                      const end = text().indexOf("\n", offset);
                      if (end < 0) break;
                      offset = end + 1;
                      line++;
                    }
                    startLine = null;
                    const point = { line, column: 0 };
                    node.setSelections([{ anchor: point, head: point }]);
                    node.scrollToLine(line);
                    cursor.set(line + 1);
                    node.focus();
                  }}
                  search={find.search()}
                  onSearchChange={(e) => find.report(e.result)}
                  class="flex-1"
                  testID="editor-body"
                  accessibilityLabel="File contents"
                  gutterDecorationsWidth={4}
                  decorations={marks().map(({ line, kind }) => ({
                    range: { start: { line, column: 0 }, end: { line, column: 0 } },
                    gutter: { style: { backgroundColor: colors()[kind] } },
                    overviewRuler: { style: { backgroundColor: colors()[kind] } },
                  }))}
                  value={text()}
                  readOnly={!!w.writing()}
                  language={current()?.path}
                  onSelectionChange={(e) => cursor.set((e.selections.at(-1)?.head.line ?? 0) + 1)}
                  onChange={(e) => edit(e.value)}
                  fontFamily={prefs().family}
                  fontSize={prefs().size}
                  lineHeight={prefs().size + prefs().spacing}
                  lineNumbers={prefs().numbers}
                  softWrap={prefs().wrap}
                  highlighting={prefs().syntax}
                />
              }
            >
              <View class="flex-row items-center gap-2 px-2">
                <Label grow text={t("Opened version")} size="meta" tone="muted" />
                <Label grow text={t("Unsaved draft")} size="meta" tone="accent" />
              </View>
              <DiffView
                class="flex-1"
                accessibilityLabel="Draft diff"
                styles={diffStyles()}
                layout="split"
                language={current()?.path}
                oldValue={original()?.text}
                newValue={text()}
                fontFamily={prefs().family}
                fontSize={prefs().size}
                lineHeight={prefs().size + prefs().spacing}
                lineNumbers={prefs().numbers}
                softWrap={prefs().wrap}
                inline={prefs().inline}
                highlighting={prefs().syntax}
              />
            </If>
          </If>
          <If when={original()}>
            <View class="px-2 py-1" style={{ borderTopWidth: 1, borderColor: colors().line }}>
              <Label
                text={
                  note() ||
                  attribution() ||
                  (dirty()
                    ? "Draft · kept in this repository session until closed"
                    : [shortcutLabel("save"), "Save without staging"].filter(Boolean).join(" · "))
                }
                tone="muted"
                size="meta"
              />
            </View>
          </If>
        </View>
      </View>
      <If when={quick()}>
        <QuickFile
          files={files()}
          open={(file) => {
            quick.set(false);
            show(file);
          }}
          close={() => quick.set(false)}
        />
      </If>
    </View>
  );
}
