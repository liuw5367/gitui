import { command } from "../settings/commands";
import { fileActions } from "../ui/menu";
import { DocumentModes, type DocumentMode } from "../ui/files/DocumentModes";
import { splitPreference } from "../ui/split";
import { mergeScroll } from "../ui/diff/mergeScroll";
import { SvgPreview, svgPath } from "../ui/diff/SvgPreview";
import { WrapButton } from "../ui/diff/WrapButton";
import { tabTitles, languageName, binaryMeta } from "../ui/files/editorStatus";
import { StatusBar, StatusIcon } from "../ui/files/StatusBar";
import { computed } from "nsh";
import { fileMenu } from "./WorkingFileActions";
import { Markdown, markdownPath } from "../ui/files/Markdown";
import {
  ImagePreview,
  ImageViewBar,
  mediaDescription,
  type ImageView,
} from "../ui/diff/ImagePreview";
import { saveCodeStyle } from "../settings/code";
import { windows } from "../platform";
import { sizes, type Preview, imagePath, imagePreview } from "../git/media";
import { blameLines } from "../git/blame";
import { editorMarks } from "../ui/diff/editorMarks";
import { ExternalFileActions, openExternalFile } from "../ui/files/ExternalFileActions";
import { fileIcon } from "../ui/files/appearance";
import { Icon } from "../ui/Icon";
import { editorSearch } from "../ui/EditorSearch";
import { diffStyles } from "../ui/diff/display";
import { shortcut, shortcutLabel, settingsOpen } from "../settings/shortcuts";
import { t } from "../settings/i18n";
import { cleanup, effect, untracked, keymap, signal, Scroll, View } from "nsh";
import { exists, writeFile } from "fs/promises";
import { FeedbackContext } from "../ui/Feedback";
import { CopyButton } from "../ui/Copy";
import { Menu, FileDialog } from "nsh/desktop";
import { Editor, DiffView, type EditorRef } from "nsh/base";
import type { ContextMenuEvent, ViewRef } from "nsh/types";
import { UnsupportedDocument, openDocument, saveDocument, type Document } from "../git/editor";
import type { Change } from "../git/parse";
import { colors, focusRing, layout } from "../design/theme";
import { Button, Label, Hint, iconButtonClass } from "../ui/Controls";
import type { Workbench } from "./workbench";

export type EditorTools = ReturnType<typeof signal<null | (() => import("nsh/types").JSX.Element)>>;
export function FileEditor(p: {
  w: Workbench;
  tools: EditorTools;
  close: () => void;
  guard: (paths: string[], message: string, proceed: () => void) => void;
}) {
  const w = p.w;
  const picture = signal<Preview | null>(null);
  const pictureView = signal<ImageView | null>(null);
  const pictureChecked = signal(false);
  const svgView = signal<ImageView | null>(null);
  const unsupported = signal("");
  const metadata = signal("");
  const current = signal<Change | null>(null);
  const original = signal<Document | null>(null),
    text = signal("");
  const preview = signal(false);
  let sourceEditor: EditorRef | undefined;
  const sourceFocused = signal(false);
  // 仅代码编辑器覆盖输入控件的快捷键保护，搜索框、提交框等继续沿用系统行为。
  for (const next of [false, true])
    shortcut(
      next ? "historyForward" : "historyBack",
      () => w.travel(next),
      { when: "always", overFocused: true },
      () =>
        sourceFocused() &&
        w.canNavigate() &&
        !w.busy().includes("History") &&
        (next ? w.trail.forward() : w.trail.back()),
    );
  const restoreEditor = () => sourceEditor?.focus();
  cleanup(() => {
    w.releaseFocus(restoreEditor);
    sourceEditor = undefined;
  });
  const mode = signal<DocumentMode>("Code");
  const ratio = splitPreference("layout.markdown", 0.5, 0.25, 0.75);
  let origin = 0;
  const split = () => rendered() && mode() === "Split";
  const linked = mergeScroll(
    () => [],
    () => 1,
    () => true,
    undefined,
    split,
  );
  cleanup(linked.clear);
  const editorWidth = () => Math.min(width() - 220, Math.max(220, width() * ratio.value()));

  const wide = () => width() >= 630;
  const markdown = () =>
    !!original() &&
    (markdownPath(current()?.path ?? "") || svgPath(current()?.path ?? "")) &&
    text().length <= 524288;
  const rendered = () => markdown() && (mode() === "Preview" || (mode() === "Split" && wide()));
  function chooseMode(next: DocumentMode) {
    find.visible.set(false);
    linked.suspend();
    const saved = location();
    if (saved) saved.mode = next;
    mode.set(next);
    if (next === "Preview") sourceEditor?.blur();
    else {
      linked.claim(0);
      sourceEditor?.focus();
    }
  }

  const annotate = w.editorBlame,
    cursor = signal(1),
    attribution = signal<{ label: string; sha?: string; path?: string }>({ label: "" });
  effect(() => {
    attribution.set({ label: "" });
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
                  if (!start || start === input.length) return { label: "" };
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
                ? {
                    label: row.sha.slice(0, 8) + " · " + row.author + " · " + row.title,
                    sha: row.sha,
                    path: row.path ?? doc.path,
                  }
                : { label: t("Uncommitted line") };
            } catch {
              return { label: t("Line blame unavailable") };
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
  const trackedFile = () => {
    const file = current();
    if (!file || w.editorPath() !== file.path || !w.canNavigate() || !w.headSha() || blocked())
      return;
    const local = w.files().find((f) => f.path === file.path);
    if (
      local?.source === "untracked" ||
      local?.source === "conflict" ||
      local?.status === "A" ||
      local?.status === "D" ||
      local?.submodule
    )
      return;
    return local ?? file;
  };
  command(
    "fileHistory",
    () => w.follow(trackedFile()!),
    () => !!trackedFile(),
  );
  command(
    "blame",
    () => {
      const file = trackedFile();
      if (file) {
        w.switchPanel("Changes");
        w.compareLocal(file, "Annotate with Git Blame", true);
      }
    },
    () => !!original() && !!trackedFile(),
  );
  const prefs = w.diffOptions;
  const width = signal(760),
    tabs = w.editorTabs;
  const titles = computed(() => tabTitles(tabs().map((f) => f.path)));
  const column = signal(1);
  const lineEnding = computed(() => (text().includes("\r\n") ? "CRLF" : "LF"));
  const external = signal<Document | null>(null);
  const unavailable = signal(false);
  function reconcileDisk(disk: Document) {
    const doc = original();
    if (!doc || doc.path !== disk.path) return;
    unavailable.set(false);
    if (doc.text === disk.text && doc.mode === disk.mode) {
      // 空文件首次保存后 Git 会生成真实的补丁头。仅校正头部，避免覆盖保存成功反馈。
      if (doc.pathHeader !== disk.pathHeader) {
        original.set(disk);
        const draft = w.fileDrafts.get(doc.path);
        if (draft) draft.original = disk;
      }
      external.set(null);
      return;
    }
    if (dirty() && text() !== disk.text) {
      external.set(disk);
      return;
    }
    external.set(null);
    original.set(disk);
    text.set(disk.text);
    w.fileDrafts.delete(doc.path);
    preview.set(false);
    note.set(t("Reloaded from disk"));
  }
  function keepDraft() {
    const disk = external();
    if (!disk) return;
    original.set(disk);
    w.fileDrafts.set(disk.path, { original: disk, text: text() });
    external.set(null);
    preview.set(false);
    note.set("");
  }
  const notify = FeedbackContext();
  const exporting = signal(false);
  async function exportDraft() {
    const file = current();
    if (!file || exporting()) return;
    const snapshot = text();
    exporting.set(true);
    try {
      const path = await FileDialog.saveFile({
        fileName: file.path.split("/").pop(),
        title: t("Save As…"),
      });
      if (!path) return;
      // 导出独立副本，保留原标签的保存基准和草稿，避免误覆盖外部恢复的文件。
      if (await exists(path)) throw Error(t("Choose a new file name"));
      await writeFile(path, snapshot);
      notify(t("File exported"));
      w.loadWorkingFiles();
    } catch (error) {
      notify(String(error), true);
    } finally {
      exporting.set(false);
    }
  }
  function checkDisk() {
    const file = current();
    if (!file || w.writing()) return;
    if (!original()) {
      if (unsupported() && imagePath(file.path)) loadPicture(file, -1);
      return;
    }
    void w.read(
      "Disk version",
      (git) => openDocument(git, file.path).catch(() => null),
      (disk) => {
        if (file.path !== current()?.path) return;
        if (disk) reconcileDisk(disk);
        else {
          external.set(null);
          unavailable.set(true);
        }
      },
    );
  }
  effect(() => {
    w.workingFiles();
    untracked(checkDisk);
  });
  const tabRefs = new Map<string, ViewRef>();
  const tabViewport = signal(0);
  cleanup(() => tabRefs.clear());
  // 标签预览替换、重命名和批量关闭都可能移除节点，避免路径表一直持有旧原生视图。
  effect(() => {
    const open = new Set(tabs().map((file) => file.path));
    for (const path of tabRefs.keys()) if (!open.has(path)) tabRefs.delete(path);
  });
  // 当前标签或标签集合变化后确保活动标签完整可见，例如新开文件、切换或批量关闭。
  let revealedTabs = "";
  effect(() => {
    const path = current()?.path ?? "";
    const list = tabs();
    if (!path || !list.length) {
      revealedTabs = "";
      return;
    }
    const key = path + "\u0000" + list.length + "\u0000" + tabViewport();
    if (key === revealedTabs) return;
    revealedTabs = key;
    const reveal = () => tabRefs.get(path)?.reveal({ horizontal: "nearest", animated: false });
    // 等待标签和右侧工具按钮完成布局，再按实际可滚动宽度定位。
    const timer = setTimeout(reveal, 0);
    cleanup(() => clearTimeout(timer));
  });
  function resetDocument() {
    w.cancel("Disk version");
    w.cancel("Document");
    current.set(null);
    w.editorPath.set(null);
    original.set(null);
    text.set("");
    note.set("");
    unsupported.set("");
    metadata.set("");
    picture.set(null);
    pictureView.set(null);
    pictureChecked.set(false);
    svgView.set(null);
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
    w.rememberClosed([file]);
    const next = tabs().filter((t) => t.path !== file.path);
    w.editorLocations.delete(file.path);
    tabs.set(next);
    if (current()?.path !== file.path) return;
    if (next.length) return show(next[Math.min(i, next.length - 1)]);
    resetDocument();
  }
  w.closeActiveTab = () => {
    const file = current();
    if (file && w.canNavigate()) closeTab(file);
  };
  cleanup(() => {
    w.closeActiveTab = undefined;
  });
  function closeTab(file: Change) {
    if (w.writing()) return;
    p.guard(changedPaths([file]), closingMessage, () => removeTab(file));
  }
  // 批量关闭后若活动标签被移除，优先选中触发菜单的标签；否则保留当前文档。
  function applyTabs(next: Change[], selected: Change) {
    const kept = new Set(next.map((file) => file.path));
    w.rememberClosed(tabs().filter((f) => !kept.has(f.path)));
    for (const path of w.editorLocations.keys())
      if (!kept.has(path)) w.editorLocations.delete(path);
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
      w.rememberClosed(removed);
      w.editorLocations.clear();
      tabs.set([]);
      resetDocument();
    });
  }
  const menu = fileMenu(w);
  function tabMenu(file: Change, e: ContextMenuEvent) {
    const list = tabs();
    const i = list.findIndex((t) => t.path === file.path);
    if (i === -1) return;
    const busy = !!w.writing();
    void Menu.popup(
      fileActions(menu(file.path, false, true), [
        {
          label: t("Close"),
          shortcut: current()?.path === file.path ? "mod+w" : undefined,
          disabled: busy,
          onSelect: () => closeTab(file),
        },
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
      ]),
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
    if (rendered() && mode() === "Preview") mode.set("Code");
    find.open();
  }
  effect(() => {
    if (!settingsOpen() && w.canNavigate() && w.editorPath())
      return keymap.bind("mod+f", openSearch);
  });
  effect(() => {
    if (!settingsOpen() && w.canNavigate() && !find.composing() && (find.visible() || preview()))
      return keymap.bind(
        "escape",
        () => {
          if (preview()) preview.set(false);
          else find.close();
        },
        { when: "always", overFocused: true },
      );
  });
  function loadPicture(file: Change, zoom: number) {
    picture.set(null);
    pictureChecked.set(false);
    void w.read(
      "Editor picture",
      (git) => imagePreview(git, { source: "work", path: file.path, status: "A" }, null, zoom),
      (data) => {
        if (current()?.path !== file.path) return;
        picture.set(data?.media?.length ? data : null);
        pictureChecked.set(true);
      },
    );
  }
  function revealInFinder() {
    const file = current();
    if (file)
      void openExternalFile(w.repo.root, file.path, true).catch((error) =>
        notify(String(error), true),
      );
  }
  function openWithDefault() {
    const file = current();
    if (file)
      void openExternalFile(w.repo.root, file.path, false).catch((error) =>
        notify(String(error), true),
      );
  }
  function show(file: Change) {
    if (w.writing()) return;
    preview.set(false);
    find.visible.set(false);
    unsupported.set("");
    metadata.set("");
    picture.set(null);
    pictureView.set(null);
    pictureChecked.set(false);
    svgView.set(null);
    w.cancel("Editor picture");
    if (!tabs().some((t) => t.path === file.path)) tabs.set([...tabs(), file]);
    w.cancel("Disk version");
    external.set(null);
    unavailable.set(false);
    column.set(1);
    current.set(file);
    linked.clear();
    mode.set(
      file.path === start && startLine !== null
        ? "Code"
        : (w.editorLocations.get(file.path)?.mode ?? "Code"),
    );
    w.visitEditor(file.path);
    w.editorPath.set(file.path);
    if (!w.editorLocations.has(file.path)) w.editorLocations.set(file.path, {});
    cursor.set(1);
    original.set(null);
    text.set("");
    reload.set(false);
    note.set("");
    void w.readPreview(
      "Document",
      (git) =>
        openDocument(git, file.path).catch((error) => {
          if (w.fileDrafts.has(file.path)) return null;
          if (error instanceof UnsupportedDocument) return error;
          throw error;
        }),
      (disk) => {
        if (!disk) {
          const draft = w.fileDrafts.get(file.path);
          if (draft) {
            text.set(draft.text);
            original.set(draft.original);
            unavailable.set(true);
          }
          return;
        }
        if (disk instanceof UnsupportedDocument) {
          unsupported.set(disk.message);
          if (imagePath(file.path)) loadPicture(file, -1);
          else
            void w.read(
              "Editor picture",
              (git) => sizes(git, [{ label: "Working Tree", path: file.path }]),
              (data) => {
                metadata.set(binaryMeta(data.binary?.[0]));
              },
            );
          return;
        }
        const draft = w.fileDrafts.get(file.path);
        text.set(draft?.text ?? disk.text);
        original.set(draft?.original ?? disk);
        if (draft) reconcileDisk(disk);
      },
    );
  }
  function edit(value: string) {
    const doc = original();
    if (!doc || w.writing()) return;
    if (w.temporaryTab() === doc.path) w.temporaryTab.set("");
    text.set(value);
    if (value === doc.text) w.fileDrafts.delete(doc.path);
    else w.fileDrafts.set(doc.path, { original: doc, text: value });
  }
  function save() {
    const doc = original(),
      value = text();
    if (!doc || !dirty() || blocked() || reload() || external() || unavailable()) return;
    note.set("");
    w.cancel("Disk version");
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
      "changes",
    );
  }
  shortcut(
    "save",
    save,
    undefined,
    () =>
      w.canNavigate() &&
      !!original() &&
      dirty() &&
      !blocked() &&
      !reload() &&
      !external() &&
      !unavailable(),
  );
  const start = w.editorPath();
  let startLine = w.editorLine();
  w.editorLine.set(null);
  if (start) show({ path: start, status: "", source: "work" });
  effect(() => {
    const path = w.editorPath();
    untracked(() => {
      if (path && current()?.path !== path) show({ path, status: "", source: "work" });
    });
  });
  const location = () => w.editorLocations.get(current()?.path ?? "");
  cleanup(() => {
    w.cancel("Disk version");
    w.cancel("Document");
    p.tools.set(null);
    w.cancel("Editor picture");
  });
  p.tools.set(() => (
    <View desktop={{ windowDrag: false }} class="flex-row gap-1 items-center">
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
        label={preview() ? "Back to editor" : "Compare with Saved"}
        disabled={!dirty() || reload()}
        action={() => {
          find.visible.set(false);
          preview.set(!preview());
        }}
      />
      <WrapButton
        wrap={prefs().wrap}
        disabled={!original()}
        toggle={() => {
          void saveCodeStyle({ ...prefs(), wrap: !prefs().wrap }).catch((error) =>
            notify(String(error), true),
          );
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
              disabled={!current() || !!w.writing() || unavailable()}
              action={() => (dirty() ? reload.set(true) : show(current()!))}
            />
            <Button
              compact
              icon="Save"
              label="Save"
              disabled={blocked() || !dirty() || !!external() || unavailable()}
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
  ));
  const svgRendered = () => rendered() && svgPath(current()?.path ?? "");
  const statusMeta = () => {
    if (original()) return "";
    if (pictureView()) return pictureView()!.meta();
    if (picture()) return mediaDescription(picture()!.media ?? []);
    const file = current();
    if (!file) return "";
    if (imagePath(file.path) && !pictureChecked() && !w.errors()["Editor picture"])
      return t("Loading…");
    return [unsupported() ? t(unsupported()) : "", metadata()].filter(Boolean).join(" · ");
  };
  return (
    <View
      testID="editor-surface"
      onLayout={(e) => width.set(e.bounds.size.width)}
      class="flex-1 min-w-0"
      style={{ backgroundColor: colors().canvas }}
    >
      <View class="flex-1 flex-row">
        <View testID="editor-content" class="flex-1 min-w-0">
          <If when={tabs().length > 0}>
            <View
              testID="editor-tabs"
              class="flex-row"
              style={{
                height: 30,
                flexShrink: 0,
                borderBottomWidth: 1,
                borderColor: colors().line,
                backgroundColor: colors().sidebar,
              }}
            >
              <View
                testID="editor-tab-viewport"
                class="flex-1 min-w-0 overflow-hidden"
                onLayout={(e) => tabViewport.set(e.bounds.size.width)}
              >
                <Scroll class="flex-1 min-w-0" horizontal scrollbar={false}>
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
                            tooltip={<Hint literal label={tab().path} />}
                            style={{ maxWidth: 190, height: 29 }}
                            onPress={(e) => {
                              if (e.clickCount === 2 && w.temporaryTab() === tab().path)
                                w.temporaryTab.set("");
                              if (current()?.path !== tab().path) show(tab());
                            }}
                          >
                            <Icon name={fileIcon(tab())} size={13} color={colors().muted} />
                            <Label
                              size="meta"
                              text={
                                (current()?.path === tab().path && (external() || unavailable())
                                  ? "! "
                                  : "") +
                                (modified(tab())
                                  ? "● "
                                  : w.temporaryTab() === tab().path
                                    ? "◇ "
                                    : "") +
                                (titles().get(tab().path) ?? tab().path)
                              }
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
              <If when={markdown() && !preview()}>
                <DocumentModes mode={mode()} wide={wide()} change={chooseMode} />
              </If>
            </View>
          </If>
          <If when={external() || unavailable()}>
            <View
              class="flex-row flex-wrap gap-1 items-center px-2 py-1"
              style={{ backgroundColor: colors().sidebar }}
            >
              <Label
                text={t(unavailable() ? "File unavailable on disk" : "File changed on disk")}
                tone="modified"
                grow
              />
              <If when={unavailable()}>
                <CopyButton label="Copy draft" text={text()} />
                <Button
                  small
                  label="Retry"
                  disabled={blocked() || w.busy().includes("Disk version")}
                  action={checkDisk}
                />
              </If>
              <Button
                small
                label="Save As…"
                disabled={exporting()}
                action={() => void exportDraft()}
              />
              <If when={external()}>
                <Button
                  small
                  label={preview() ? "Back to editor" : "Compare with Disk"}
                  action={() => preview.set(!preview())}
                />
                <Button small label="Keep Editor Changes" action={keepDraft} />
                <Button
                  small
                  label="Reload from Disk"
                  action={() => (dirty() ? reload.set(true) : show(current()!))}
                />
              </If>
            </View>
          </If>
          <If
            when={original()}
            else={
              <View
                testID="editor-placeholder"
                class="flex-1 min-h-0 items-center justify-center gap-2"
              >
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
                    <If
                      when={picture()}
                      else={
                        <If
                          when={
                            imagePath(file().path) &&
                            !pictureChecked() &&
                            !w.errors()["Editor picture"]
                          }
                          else={
                            <View
                              testID="editor-unsupported"
                              class="items-center gap-2 px-3 justify-center flex-1"
                              style={{ width: "100%" }}
                            >
                              <Icon
                                name={fileIcon({ ...file(), binary: true })}
                                size={38}
                                color={colors().muted}
                              />
                              <Label bold text={file().path.split("/").pop()!} />
                              <Label text={t(unsupported())} tone="muted" />
                              <If when={metadata()}>
                                <Label text={metadata()} size="meta" tone="muted" />
                              </If>
                              <ExternalFileActions root={w.repo.root} path={file().path} />
                            </View>
                          }
                        >
                          <View
                            class="flex-1 items-center justify-center"
                            style={{ width: "100%" }}
                          >
                            <Label text={t("Loading…")} tone="muted" />
                          </View>
                        </If>
                      }
                    >
                      {(item) => (
                        <View
                          testID="editor-picture"
                          class="flex-1 min-h-0 min-w-0"
                          style={{ width: "100%" }}
                        >
                          <ImagePreview
                            files={item().media!}
                            initial={item().zoom ?? -1}
                            reload={(zoom) => loadPicture(file(), zoom)}
                            chrome={false}
                            onView={(view) => pictureView.set(view)}
                          />
                        </View>
                      )}
                    </If>
                  )}
                </If>
              </View>
            }
          >
            <FindBar />
            <If
              when={preview()}
              else={
                <View class="flex-1 flex-row">
                  <View
                    style={{
                      display: rendered() && !split() ? "none" : "flex",
                      width: split() ? editorWidth() : "100%",
                    }}
                    onWheel={() => linked.claim(0)}
                    onMouseMove={(e) => {
                      if (e.pressedButton) linked.claim(0);
                    }}
                    onFocusIn={() => {
                      linked.claim(0);
                      sourceFocused.set(true);
                      w.focusedControl = restoreEditor;
                    }}
                    onFocusOut={() => {
                      sourceFocused.set(false);
                      if (w.focusedControl === restoreEditor) w.focusedControl = undefined;
                    }}
                    onKeyDown={() => linked.claim(0)}
                  >
                    <Editor
                      ref={(node) => {
                        sourceEditor = node;
                        find.attach(node);
                        linked.attach(0, node);
                        if (startLine === null || current()?.path !== start) {
                          const saved = location();
                          if (saved?.selections) {
                            node.setSelections(saved.selections);
                            column.set((saved.selections.at(-1)?.head.column ?? 0) + 1);
                            cursor.set((saved.selections.at(-1)?.head.line ?? 0) + 1);
                          }
                          if (saved?.offset) node.setScrollOffset(saved.offset);
                          return;
                        }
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
                      onScroll={(e) => {
                        const l = location();
                        if (l) l.offset = e.offset;
                        linked.scroll(0, e);
                      }}
                      onSelectionChange={(e) => {
                        const l = location();
                        if (l) l.selections = e.selections;
                        column.set((e.selections.at(-1)?.head.column ?? 0) + 1);
                        cursor.set((e.selections.at(-1)?.head.line ?? 0) + 1);
                      }}
                      onChange={(e) => edit(e.value)}
                      fontFamily={prefs().family}
                      fontSize={prefs().size}
                      lineHeight={prefs().size + prefs().spacing}
                      lineNumbers={prefs().numbers}
                      softWrap={prefs().wrap}
                      highlighting={prefs().syntax}
                    />
                  </View>
                  <If when={split()}>
                    <View
                      accessibilityLabel="Resize document preview"
                      hitSlop={{ left: 3, right: 3 }}
                      style={{ width: 1, cursor: "col-resize", backgroundColor: colors().line }}
                      onTouchStart={(e) => {
                        ratio.begin();
                        linked.suspend();
                        origin = editorWidth() - e.pageX;
                      }}
                      onTouchMove={(e) => ratio.move((origin + e.pageX) / width())}
                      onTouchEnd={() => ratio.save()}
                    />
                  </If>
                  <If when={rendered()}>
                    <If
                      when={svgPath(current()?.path ?? "")}
                      else={
                        <Markdown
                          root={w.repo.root}
                          position={location()}
                          linked={linked}
                          source={{ path: current()!.path, label: "Working Tree" }}
                          text={text()}
                          open={(path) => {
                            const file = w.workingFiles().find((item) => item.path === path);
                            if (!file) {
                              note.set(t("File not found"));
                              return;
                            }
                            if (
                              w
                                .files()
                                .some((item) => item.path === path && item.source === "conflict")
                            )
                              w.showInChanges(path);
                            else w.openEditor(path);
                          }}
                        />
                      }
                    >
                      <SvgPreview
                        chrome={false}
                        text={text()}
                        label="Working Tree"
                        onView={(view) => svgView.set(view)}
                      />
                    </If>
                  </If>
                </View>
              }
            >
              <View class="flex-row items-center gap-2 px-2">
                <Label
                  grow
                  text={t(external() ? "Disk version" : "Opened version")}
                  size="meta"
                  tone="muted"
                />
                <Label grow text={t("Unsaved draft")} size="meta" tone="accent" />
              </View>
              <DiffView
                class="flex-1"
                accessibilityLabel="Draft diff"
                styles={diffStyles()}
                layout="split"
                language={current()?.path}
                oldValue={external()?.text ?? original()?.text}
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
          <If when={current()}>
            <StatusBar>
              <If
                when={original()}
                else={
                  <>
                    <Label grow text={statusMeta()} size="meta" tone="muted" />
                    <If when={pictureView()}>{(view) => <ImageViewBar view={view()} />}</If>
                    <If when={!windows}>
                      <View class="flex-row items-center gap-1">
                        <StatusIcon
                          icon="FolderSearch"
                          label="Reveal in Finder"
                          onPress={revealInFinder}
                        />
                        <StatusIcon
                          icon="ExternalLink"
                          label="Open with default app"
                          onPress={openWithDefault}
                        />
                      </View>
                    </If>
                  </>
                }
              >
                <>
                  <If when={attribution().sha}>
                    <View
                      role="button"
                      focusable
                      accessibilityLabel="Show line commit"
                      class="flex-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                      tooltip={<Hint label={attribution().label} />}
                      onPress={() => {
                        const row = attribution();
                        if (row.sha && !w.writing()) w.jump(row.sha, row.path);
                      }}
                    >
                      <Label text={attribution().label} tone="accent" size="meta" />
                    </View>
                  </If>
                  <If when={!attribution().sha || !!note()}>
                    <Label
                      grow
                      text={
                        note() ||
                        attribution().label ||
                        (dirty()
                          ? "Draft · kept in this repository session until closed"
                          : [shortcutLabel("save"), "Save without staging"]
                              .filter(Boolean)
                              .join(" · "))
                      }
                      tone="muted"
                      size="meta"
                    />
                  </If>
                  <If when={!preview() && (!rendered() || mode() === "Split")}>
                    <Label
                      size="meta"
                      mono
                      tone="muted"
                      text={"Ln " + cursor() + ", Col " + column()}
                    />
                  </If>
                  <If when={width() > 540 && !svgRendered()}>
                    <Label
                      text={"UTF-8 · " + lineEnding() + " · " + languageName(current()?.path ?? "")}
                      size="meta"
                      tone="muted"
                    />
                  </If>
                  <If when={width() > 760}>
                    <If when={svgView()}>
                      {(view) => <Label text={view().meta()} size="meta" tone="muted" />}
                    </If>
                  </If>
                  <If when={svgView()}>{(view) => <ImageViewBar view={view()} />}</If>
                  <If when={!svgRendered()}>
                    <View
                      role="button"
                      focusable
                      accessibilityLabel="Reveal in Files"
                      tooltip={<Hint literal label={current()?.path ?? ""} />}
                      onPress={() => {
                        w.sidebar.set(true);
                        w.revealSequence.update((n) => n + 1);
                      }}
                      class={iconButtonClass + " gap-1"}
                      focusVisibleStyle={focusRing()}
                      style={{ height: 22, borderRadius: layout.radius }}
                    >
                      <Icon name="FolderOpen" size={13} color={colors().muted} />
                      <If when={width() > 900}>
                        <View style={{ maxWidth: 180 }}>
                          <Label
                            size="meta"
                            text={(current()?.path ?? "").split("/").join(" › ")}
                            tone="muted"
                          />
                        </View>
                      </If>
                    </View>
                  </If>
                  <View class="flex-row items-center gap-1">
                    <If when={w.trail.forward()}>
                      <StatusIcon
                        icon="ArrowRight"
                        label="History forward"
                        disabled={w.busy().includes("History") || !!w.writing()}
                        onPress={() => w.travel(true)}
                      />
                    </If>
                    <If when={!windows}>
                      <StatusIcon
                        icon="FolderSearch"
                        label="Reveal in Finder"
                        onPress={revealInFinder}
                      />
                      <StatusIcon
                        icon="ExternalLink"
                        label="Open with default app"
                        onPress={openWithDefault}
                      />
                    </If>
                  </View>
                </>
              </If>
            </StatusBar>
          </If>
        </View>
      </View>
    </View>
  );
}
