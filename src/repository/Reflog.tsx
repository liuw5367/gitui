import { cleanup, signal } from "nsh";
import { reflogPage } from "../git/reflog";
import { settings } from "../settings/store";
import { t } from "../settings/i18n";
import { ActionPicker, type Choice } from "./ActionPicker";
import type { Workbench } from "./workbench";

export function Reflog(p: { w: Workbench }) {
  const w = p.w;
  const rows = signal<Choice[]>([]);
  function close() {
    w.reflog.set(false);
    w.restoreFocus();
  }
  void w.read(
    "Reflog",
    (git) => reflogPage(git, 0, settings().performance.pageSize),
    ({ rows: page }) => {
      const entries: Choice[] = [];
      for (const {
        id,
        message,
        date,
        commit: { sha },
      } of page) {
        entries.push({
          id,
          title: id + "  " + message,
          detail: sha.slice(0, 8) + "  " + date.slice(0, 19),
          keywords: sha,
          run: () => {
            close();
            // 列表打开后 HEAD 仍可能移动，始终使用读取时的完整提交 ID。
            w.request("Create", { kind: "Commit", name: id, sha, current: false }, false);
          },
        });
      }
      rows.set(entries);
    },
  );
  cleanup(() => w.cancel("Reflog"));
  return (
    <ActionPicker
      label="Search HEAD reflog"
      rows={rows()}
      close={close}
      hint={t("Create Branch…")}
      status={
        w.busy().includes("Reflog")
          ? t("Loading…")
          : w.errors()["Reflog"] || (!rows().length ? t("No reflog entries") : "")
      }
    />
  );
}
