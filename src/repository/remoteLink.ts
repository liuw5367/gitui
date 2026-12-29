import { remoteLink } from "../git/remoteLink";
import { useCopy } from "../ui/Copy";
import { FeedbackContext } from "../ui/Feedback";
import { t } from "../settings/i18n";
import type { Workbench } from "./workbench";

export function useRemoteLink(w: Workbench) {
  const copy = useCopy(),
    notify = FeedbackContext();
  return (path: string, start?: number, end?: number, revision?: string) => {
    const names = w.remotes(),
      upstream = w.current()?.remote;
    const remote =
      upstream && names.includes(upstream)
        ? upstream
        : names.includes("origin")
          ? "origin"
          : names.length === 1
            ? names[0]
            : undefined;
    const sha = revision ?? w.headSha();
    if (!remote || !sha) return notify(t("No unique remote or commit"), "warning");
    void w.read(
      "Remote link",
      async (git) => {
        const url = (await git.run(["remote", "get-url", "--", remote])).trimEnd();
        const files = await git.run(["ls-tree", "-z", "--name-only", sha, "--", path]);
        if (!files.split("\0").includes(path)) return;
        return remoteLink(url, sha, path, start, end);
      },
      (link) => {
        if (!link) return notify(t("No supported link for this committed file"), "warning");
        if (!revision && sha !== w.headSha()) return;
        const modified =
          !revision && (w.fileDrafts.has(path) || w.files().some((f) => f.path === path));
        void copy(
          link,
          modified ? t("Link targets HEAD. Local edits and line numbers may differ.") : undefined,
        );
      },
    );
  };
}

// 选区终点在下一行第 0 列时，该行没有入选；同时处理反向拖选。
export function selectedLines(w: Workbench, path: string, fallback?: number): [number?, number?] {
  const selection = w.editorLocations.get(path)?.selections?.at(-1);
  if (!selection || path !== w.editorPath()) return [fallback];
  const { anchor: a, head: b } = selection;
  const last = a.line > b.line ? a : b;
  const first = Math.min(a.line, b.line);
  return [first + 1, last.line + (last.column === 0 && last.line > first ? 0 : 1)];
}
