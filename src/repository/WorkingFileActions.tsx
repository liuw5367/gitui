import { pickerEscape } from "../ui/listNavigation";
import { menuGroups } from "../ui/menu";
import { macTools, windows } from "../platform";
import { signal, View, cleanup } from "nsh";
import { Input } from "nsh/base";
import { FileDialog as Picker, type MenuItem } from "nsh/desktop";
import { run } from "process";
import { destination, within, type FileRequest, type Operation } from "../git/fileOperation";
import { imagePath } from "../git/media";
import { t } from "../settings/i18n";
import { useCopy } from "../ui/Copy";
import { Button, Label } from "../ui/Controls";
import { dialogField, footer, shade, surface } from "../ui/Dialog";
import { openExternalFile } from "../ui/files/ExternalFileActions";
import type { Workbench } from "./workbench";

export function fileMenu(w: Workbench) {
  const copy = useCopy();
  return (path: string, folder: boolean, tab = false) => {
    const menu: MenuItem[] = [];
    const busy = !!w.writing() || !!w.fileRequest();
    const add = (label: string, onSelect: () => void) =>
      menu.push({
        label: t(label),
        disabled: busy,
        onSelect: () => {
          if (!w.writing() && !w.fileRequest()) onSelect();
        },
      });
    const request = (action: Operation) =>
      !windows &&
      menu.push({
        label: t(action),
        shortcut: tab
          ? undefined
          : action === "Rename…"
            ? "f2"
            : action === "Duplicate…"
              ? "mod+d"
              : action === "Move to Trash…"
                ? "mod+backspace"
                : undefined,
        disabled: busy,
        destructive: action === "Move to Trash…",
        onSelect: () => {
          if (!w.writing() && !w.fileRequest()) w.fileRequest.set({ action, path, folder });
        },
      });
    const report = (error: unknown) => w.errors.update((e) => ({ ...e, Files: String(error) }));
    const absolute = w.repo.root + "/" + path;
    if (folder) {
      request("New File…");
      request("New Folder…");
      if (path)
        add("Filter History by Directory", () => {
          w.switchPanel("Changes");
          w.options.set({ ...w.options(), path });
          w.applyFilters();
        });
    } else {
      const local = w.files().find((f) => f.path === path);
      if (!tab)
        add("Open", () =>
          local?.source === "conflict" ? w.showInChanges(path) : w.openEditor(path),
        );
      if (tab) {
        add("Reveal in Files", () => {
          w.openEditor(path);
          w.revealSequence.update((n) => n + 1);
        });
        if (!windows)
          add(
            "Reveal in Finder",
            () => void openExternalFile(w.repo.root, path, true).catch(report),
          );
        menu.push({ type: "separator" });
        add("Copy names", () => void copy(path.split("/").pop()!));
        add("Copy relative paths", () => void copy(path));
        add("Copy absolute paths", () => void copy(absolute));
      }
      if (!windows) {
        menu.push({ type: "separator" });
        add("Open with default app", () => void openExternalFile(w.repo.root, path).catch(report));
        add(
          "Open With…",
          () =>
            void Picker.openFile({
              title: t("Open With…"),
              directory: "/Applications",
              filters: [{ name: t("Applications"), extensions: ["app"] }],
            })
              .then(async (app) => {
                if (!app) return;
                if (!app.startsWith("/") || !app.endsWith(".app"))
                  throw Error(t("Choose an application"));
                const result = await run(macTools.open, ["-a", app, absolute], {
                  timeoutMs: 10000,
                });
                if (result.code) throw Error(result.stderr || t("Could not open file"));
              })
              .catch(report),
        );
        menu.push({ type: "separator" });
      }
      const file = local ?? { path, status: "", source: "work" as const };
      menu.push({ type: "separator" });
      if (local) add("Show in Changes", () => w.showInChanges(path));
      if (local?.source !== "untracked" && local?.source !== "conflict" && local?.status !== "A") {
        if (w.headSha())
          add("Compare with HEAD", () => {
            w.switchPanel("Changes");
            w.compareLocal(file, "HEAD → Working Tree", true);
          });
        add("Show File History", () => w.follow(file));
        if (!file.binary && !imagePath(path))
          add("Annotate with Git Blame", () => {
            w.switchPanel("Changes");
            w.compareLocal(file, "Annotate with Git Blame", true);
          });
      }
    }
    if (windows) return menuGroups(menu);
    menu.push({ type: "separator" });
    const directory = folder ? absolute : absolute.slice(0, absolute.lastIndexOf("/"));
    add(
      "Open in Terminal",
      () =>
        void run(macTools.open, ["-b", "com.apple.Terminal", directory])
          .then((result) => {
            if (result.code) report(result.stderr);
          })
          .catch(report),
    );
    if (path) {
      menu.push({ type: "separator" });
      request("Rename…");
      request("Duplicate…");
      menu.push({ type: "separator" });
      request("Move to Trash…");
    }
    return menuGroups(menu);
  };
}
export function FileDialog(p: {
  w: Workbench;
  request: FileRequest;
  guard: (paths: string[], message: string, proceed: () => void) => void;
}) {
  const r = p.request;
  const trash = r.action === "Move to Trash…";
  const base = r.path.split("/").pop()!;
  const dot = base.lastIndexOf(".");
  const suggested =
    dot > 0 && !r.folder ? base.slice(0, dot) + " copy" + base.slice(dot) : base + " copy";
  const name = signal(r.action === "Rename…" ? base : r.action === "Duplicate…" ? suggested : "");
  const error = signal("");
  let stamp = "";
  const inspect = p.w.read(
    "File operation",
    (git) =>
      git.fileStamp(r.path, r.folder).catch((e) => {
        error.set(String(e));
        return "";
      }),
    (value) => {
      stamp = value;
    },
  );
  cleanup(() => p.w.cancel("File operation"));
  const close = () => p.w.fileRequest.set(null);
  const composing = pickerEscape(close);
  async function submit() {
    await inspect;
    if (!stamp || p.w.busy().includes("Changes")) return;
    if (p.w.fileRequest() !== r || p.w.writing()) return;
    try {
      destination(r, name());
    } catch (e) {
      error.set(String(e));
      return;
    }
    const value = name();
    close();
    const apply = () => void p.w.applyFile({ ...r, stamp }, value);
    const paths = trash ? [...p.w.fileDrafts.keys()].filter((key) => within(key, r.path)) : [];
    if (paths.length)
      p.guard(paths, "Save changes before closing?", () => p.w.fileRequest.set({ ...r }));
    else apply();
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View
        class="absolute self-center gap-3 shadow-lg"
        style={{ ...surface(), width: 420, maxWidth: "90%" }}
      >
        <Label bold text={t(r.action)} />
        <Label text={r.path || p.w.repo.root} tone="muted" />
        <If
          when={!trash}
          else={
            <Label
              text={t(
                r.folder ? "Move folder and all contents to Trash?" : "Move this file to Trash?",
              )}
            />
          }
        >
          <Input
            autoFocus
            selectTextOnFocus
            onCompositionChange={(e) => composing.set(e.composing)}
            accessibilityLabel="File name"
            style={dialogField()}
            value={name()}
            onChange={(e) => name.set(e.value)}
            onSubmit={() => {
              if (!composing()) void submit();
            }}
          />
        </If>
        <If when={error()}>
          <Label text={error()} tone="negative" />
        </If>
        <View class="flex-row justify-end gap-2" style={footer()}>
          <Button dialog label="Cancel" action={close} />
          <Button
            dialog
            primary
            label={trash ? "Move to Trash" : "Apply"}
            disabled={
              !!p.w.writing() || p.w.busy().includes("Changes") || (!trash && !name().trim())
            }
            action={submit}
          />
        </View>
      </View>
    </>
  );
}
