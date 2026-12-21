import { shade, surface } from "../ui/Dialog";
import { shortcut, shortcutLabel } from "../settings/shortcuts";
import { t } from "../settings/i18n";
import { EditorOptions } from "./EditorOptions";
import { cleanup, signal, View } from "nsh";
import { Editor } from "nsh/base";
import { openDocument, saveDocument, workFiles, type Document } from "../git/editor";
import type { Change } from "../git/parse";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { FileTree } from "../ui/files/FileTree";
import type { Workbench } from "./workbench";

export function FileEditor(p: { w: Workbench }) {
  const w = p.w;
  const files = signal<Change[]>([]),
    current = signal<Change | null>(null);
  const original = signal<Document | null>(null),
    text = signal("");
  const reload = signal(false),
    note = signal("");
  const dirty = () => !!original() && original()!.text !== text();
  const blocked = () => !!w.writing() || w.busy().includes("Changes");
  const prefs = w.diffOptions;
  function show(file: Change) {
    if (w.writing()) return;
    current.set(file);
    original.set(null);
    reload.set(false);
    note.set("");
    void w.read(
      "Document",
      (git) => openDocument(git, file.path),
      (disk) => {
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
    <View class="absolute inset-0 p-3" style={shade()}>
      <View class="flex-1 gap-2 p-3 shadow-lg" style={{ ...surface("panel") }}>
        <View class="flex-row items-center gap-2">
          <Label text={t("Working tree")} bold />
          <Label text={(dirty() ? "● " : "") + (current()?.path ?? "")} grow mono />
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
        <View class="flex-1 flex-row gap-2">
          <View style={{ width: 246 }}>
            <FileTree
              rootOnly
              groups={[{ title: "Files", files: files() }]}
              select={show}
              current={current()}
              empty={w.errors()["Working files"] || "No files"}
            />
          </View>
          <View testID="file-editor-divider" style={{ width: 1, backgroundColor: colors().line }} />
          <View class="flex-1 gap-1">
            <If
              when={original()}
              else={
                <Label
                  text={w.errors().Document || (current() ? "Loading…" : "Choose a file")}
                  tone="muted"
                />
              }
            >
              <Editor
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
            </If>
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
          </View>
        </View>
      </View>
    </View>
  );
}
