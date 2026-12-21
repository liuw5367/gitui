import { run } from "process";
import { fileIcon } from "../ui/files/appearance";
import { Icon } from "../ui/Icon";
import { FeedbackContext } from "../ui/Feedback";
import { editorSearch } from "../ui/EditorSearch";
import { diffStyles } from "../ui/diff/display";
import { shortcut, shortcutLabel } from "../settings/shortcuts";
import { t } from "../settings/i18n";
import { EditorOptions } from "./EditorOptions";
import { cleanup, effect, keymap, signal, View } from "nsh";
import { Editor, DiffView } from "nsh/base";
import {
  UnsupportedDocument,
  openDocument,
  saveDocument,
  workFiles,
  type Document,
} from "../git/editor";
import type { Change } from "../git/parse";
import { colors, layout } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { FileTree, reveal } from "../ui/files/FileTree";
import type { Workbench } from "./workbench";

export function FileEditor(p: { w: Workbench }) {
  const w = p.w;
  const notify = FeedbackContext();
  const unsupported = signal("");
  async function external(finder: boolean) {
    const file = current();
    if (!file || !unsupported()) return;
    const path = w.repo.root + "/" + file.path;
    try {
      if (finder) return await reveal([path]);
      const result = await run("/usr/bin/open", [path], { timeoutMs: 10000 });
      if (result.code !== 0) throw Error(result.stderr || t("Could not open file"));
    } catch (error) {
      notify(String(error), true);
    }
  }
  const files = signal<Change[]>([]),
    current = signal<Change | null>(null);
  const original = signal<Document | null>(null),
    text = signal("");
  const reload = signal(false),
    note = signal("");
  const dirty = () => !!original() && original()!.text !== text();
  const blocked = () => !!w.writing() || w.busy().includes("Changes");
  const prefs = w.diffOptions;
  const preview = signal(false);
  const find = editorSearch(() => blocked() || reload() || preview());
  const FindBar = find.Bar;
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
    current.set(file);
    original.set(null);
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
        if (disk instanceof UnsupportedDocument) return unsupported.set(disk.message);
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
  if (start) show({ path: start, status: "", source: "work" });
  void w.read("Working files", workFiles, (rows) => files.set(rows));
  cleanup(() => {
    w.cancel("Document");
    w.cancel("Working files");
  });
  return (
    <View
      testID="editor-surface"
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
          <Label text={t("Working tree")} bold />
          <Label text={(dirty() ? "● " : "") + (current()?.path ?? "")} grow mono />
        </View>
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
            label={preview() ? "Back to editor" : "Preview edits"}
            disabled={!dirty() || reload()}
            action={() => {
              find.visible.set(false);
              preview.set(!preview());
            }}
          />
          <EditorOptions w={w} />
          <If
            when={reload()}
            else={
              <>
                <Button
                  label="Reload"
                  disabled={!current() || !!w.writing()}
                  action={() => (dirty() ? reload.set(true) : show(current()!))}
                />
                <Button label="Save" primary disabled={blocked() || !dirty()} action={save} />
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
          <Button compact label="Close editor" icon="X" action={() => w.editorPath.set(null)} />
        </View>
      </View>
      <View class="flex-1 flex-row">
        <View class="p-2" style={{ width: 246, backgroundColor: colors().sidebar }}>
          <FileTree
            rootOnly
            groups={[{ title: "Files", files: files() }]}
            select={show}
            current={current()}
            empty={w.errors()["Working files"] || "No files"}
          />
        </View>
        <View testID="file-editor-divider" style={{ width: 1, backgroundColor: colors().line }} />
        <View class="flex-1 gap-1 p-2">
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
                      <Icon
                        name={fileIcon({ ...file(), binary: true })}
                        size={38}
                        color={colors().muted}
                      />
                      <Label bold text={file().path.split("/").pop()!} />
                      <Label text={t(unsupported())} tone="muted" />
                      <View class="flex-row flex-wrap justify-center items-center gap-2 pt-2">
                        <Button
                          dialog
                          label="Reveal in Finder"
                          icon="FolderOpen"
                          action={() => void external(true)}
                        />
                        <Button
                          dialog
                          primary
                          label="Open with default app"
                          action={() => void external(false)}
                        />
                      </View>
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
                  ref={find.attach}
                  search={find.search()}
                  onSearchChange={(e) => find.report(e.result)}
                  class="flex-1"
                  accessibilityLabel="File contents"
                  value={text()}
                  readOnly={!!w.writing()}
                  language={current()?.path}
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
              <View class="flex-row items-center gap-2">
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
            <Label
              text={
                note() ||
                (dirty()
                  ? "Draft · kept in this repository session until closed"
                  : [shortcutLabel("save"), "Save without staging"].filter(Boolean).join(" · "))
              }
              tone="muted"
              size="meta"
            />
          </If>
        </View>
      </View>
    </View>
  );
}
