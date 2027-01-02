import { openDirectory } from "../reveal";
import { selectedLines, useRemoteLink } from "./remoteLink";
import { workingFileKeys } from "../settings/actions";
import { settings } from "../settings/store";
import { pickerEscape } from "../ui/listNavigation";
import { menuGroups } from "../ui/menu";
import { windowsAction } from "../windows";
import { macTools, windows, revealLabel } from "../platform";
import { signal, View, cleanup } from "nsh";
import { Field, FieldError, FieldLabel, Input } from "nsh-ui";
import { FileDialog as Picker, type MenuItem } from "nsh/desktop";
import { run } from "process";
import { destination, within, type FileRequest, type Operation } from "../git/fileOperation";
import { imagePath } from "../git/media";
import { t } from "../settings/i18n";
import { useCopy } from "../ui/Copy";
import { Button, Label } from "../ui/Controls";
import { footer, shade, surface } from "../ui/Dialog";
import { canOpenExternalFile, openExternalFile } from "../ui/files/ExternalFileActions";
import type { Workbench } from "./workbench";

export function openWithItems(
  w: Workbench,
  path: string,
  item: (label: string, onSelect: () => void) => MenuItem,
): MenuItem[] {
  const busy = !!w.writing() || !!w.fileRequest();
  const report = (error: unknown) => w.errors.update((old) => ({ ...old, Open: String(error) }));
  const absolute = w.repo.root + "/" + path;
  const openWith: MenuItem[] = !canOpenExternalFile(path)
    ? []
    : [
        item("Open with default app", () => void openExternalFile(w.repo.root, path).catch(report)),
        item("Open With…", () => {
          if (windows) {
            void windowsAction("chooseApp", w.repo.root, path).catch(report);
            return;
          }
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
            .catch(report);
        }),
      ];
  return openWith.length ? [{ label: t("Open With"), disabled: busy, submenu: openWith }] : [];
}
export function fileMenu(w: Workbench) {
  const copy = useCopy();
  const link = useRemoteLink(w);
  return (path: string, folder: boolean, tab = false) => {
    const busy = !!w.writing() || !!w.fileRequest();
    const item = (label: string, onSelect: () => void): MenuItem => ({
      label: t(label),
      disabled: busy,
      onSelect: () => {
        if (!w.writing() && !w.fileRequest()) onSelect();
      },
    });
    const request = (action: Operation): MenuItem => ({
      label: t(action),
      shortcut: tab ? undefined : workingFileKeys(settings().keys).get(action),
      disabled: busy,
      destructive: action === "Move to Trash…",
      onSelect: () => {
        if (!w.writing() && !w.fileRequest()) w.fileRequest.set({ action, path, folder });
      },
    });
    const report = (error: unknown) => w.errors.update((e) => ({ ...e, Files: String(error) }));
    const absolute = w.repo.root + "/" + path;
    const local = folder ? undefined : w.files().find((f) => f.path === path);
    const file = local ?? { path, status: "", source: "work" as const };
    const openWithMenu = folder ? [] : openWithItems(w, path, item);
    const history: MenuItem[] = [];
    if (local) history.push(item("Show in Changes", () => w.showInChanges(path)));
    if (local?.source !== "untracked" && local?.source !== "conflict" && local?.status !== "A") {
      if (local && w.headSha())
        history.push(
          item("Compare with HEAD", () => {
            w.switchPanel("Changes");
            w.compareLocal(file, "HEAD → Working Tree", true);
          }),
        );
      history.push(item("Show File History", () => w.follow(file)));
      if (!file.binary && !imagePath(path))
        history.push(
          item("Annotate with Git Blame", () => {
            w.compareLocal(file, "Annotate with Git Blame", true);
          }),
        );
    }
    if (folder) {
      return menuGroups(
        [request("New File…"), request("New Folder…")],
        path
          ? [
              item("Filter Changes by Directory", () => {
                w.switchPanel("Changes");
                w.options.set({ ...w.options(), path });
                w.applyFilters();
              }),
            ]
          : [],
        [
          !path &&
            item("Open repository path", () => void openDirectory(w.repo.root).catch(report)),
          item(
            "Open in Terminal",
            () => void openDirectory(path ? absolute : w.repo.root, true).catch(report),
          ),
        ],
        path ? [request("Rename…"), request("Duplicate…")] : [],
        path ? [request("Move to Trash…")] : [],
      );
    }
    if (tab) {
      return menuGroups(
        [item(revealLabel, () => void openExternalFile(w.repo.root, path, true).catch(report))],
        [
          {
            label: t("Copy"),
            disabled: busy,
            submenu: [
              item("File Name", () => void copy(path.split("/").pop()!)),
              item("Relative Path", () => void copy(path)),
              item("Absolute Path", () => void copy(absolute)),
              ...(w.remotes().length && local?.source !== "untracked" && local?.status !== "A"
                ? [
                    item("Remote Link", () => {
                      link(path, ...selectedLines(w, path));
                    }),
                  ]
                : []),
            ],
          },
        ],
        openWithMenu,
        history,
      );
    }
    return menuGroups(
      openWithMenu,
      history,
      path ? [request("Rename…"), request("Duplicate…")] : [],
      path ? [request("Move to Trash…")] : [],
    );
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
  const readError = signal("");
  const nameError = signal("");
  let stamp = "";
  const inspect = p.w.read(
    "File operation",
    (git) =>
      git.fileStamp(r.path, r.folder).catch((e) => {
        readError.set(String(e));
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
      nameError.set(String(e));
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
          <Field invalid={!!nameError()} class="gap-1">
            <FieldLabel>{t("File name")}</FieldLabel>
            <Input
              autoFocus
              selectTextOnFocus
              onCompositionChange={(e) => composing.set(e.composing)}
              accessibilityLabel={t("File name")}
              value={name()}
              onChange={(e) => name.set(e.value)}
            />
            <If when={nameError()}>
              <FieldError>{nameError()}</FieldError>
            </If>
          </Field>
        </If>
        <If when={readError()}>
          <Label text={readError()} tone="negative" />
        </If>
        <View class="flex-row justify-end gap-2" style={footer()}>
          <Button dialog label="Cancel" action={close} />
          <Button
            dialog
            primary
            dialogKey="enter"
            dialogKeyDisabled={composing()}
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
