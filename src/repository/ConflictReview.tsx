import { cleanup, signal } from "nsh";
import { conflictPreview } from "../git/conflicts";
import { autoPick, assemble, hasConflictMarkers } from "../git/mergeBlocks";
import { t } from "../settings/i18n";
import { ActionPicker, type Choice } from "./ActionPicker";
import type { Workbench } from "./workbench";

export function ConflictReview(p: { w: Workbench }) {
  const w = p.w,
    files = w.files().filter((f) => f.source === "conflict");
  const key = "Analyze conflicts";
  const rows = signal<Choice[]>([]);
  const close = () => w.conflictReview.set(false);
  let disposed = false;
  cleanup(() => {
    disposed = true;
    w.cancel(key);
  });
  // 串行分析，列表仅持有摘要。打开时重新读取索引和磁盘，不沿用可能已过期的合并文本。
  void w.read(
    key,
    async (git) => {
      const choices: Choice[] = [];
      for (const file of files) {
        if (disposed) return;
        let detail = t("Manual review");
        try {
          const { conflict } = await conflictPreview(git, file);
          const source = conflict.merge;
          const draft = w.mergeDrafts.get(file.path);
          if (draft) detail = t("Draft") + " · " + draft.remaining + " " + t("Unresolved");
          else if (source) {
            const picks = source.blocks.map(autoPick);
            const count = picks.filter(Boolean).length;
            if (count !== picks.length || !hasConflictMarkers(assemble(source, picks)))
              detail =
                t("Auto-mergeable") +
                " " +
                count +
                " · " +
                t("Manual review") +
                " " +
                (picks.length - count);
          }
        } catch (error) {
          if (disposed) return;
          detail = t("Could not analyze") + " · " + String(error);
        }
        const path = file.path;
        choices.push({
          id: path,
          title: path,
          keywords: path,
          detail,
          run: () => {
            if (w.writing() || w.busy().includes("Changes")) return;
            const current = w.files().find((f) => f.source === "conflict" && f.path === path);
            close();
            if (!current) return;
            w.sidebar.set(true);
            if (w.tab() !== "Changes") w.showTab("Changes");
            w.revealChange.set(current);
            w.showFile(current);
          },
        });
        if (
          !disposed &&
          (choices.length < 10 || choices.length % 10 === 0 || choices.length === files.length)
        )
          rows.set(choices.slice());
      }
    },
    () => {},
  );
  return (
    <ActionPicker
      label="Analyze conflicts"
      rows={rows()}
      close={close}
      status={rows().length < files.length ? t("Loading…") : undefined}
      hint={rows().length + " / " + files.length + " · " + t("Review before applying")}
    />
  );
}
