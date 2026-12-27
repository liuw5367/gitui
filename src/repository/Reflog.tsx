import { cleanup, signal } from "nsh";
import { redactArgument } from "../git/commandLog";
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
    (git) =>
      git.run([
        "log",
        "-g",
        "-200",
        "--no-show-signature",
        "--date=iso-local",
        "--format=%H%x00%gD%x00%gs",
        "-z",
        "HEAD",
        "--",
      ]),
    (raw) => {
      const fields = raw.split("\0");
      const entries: Choice[] = [];
      for (let i = 0; i + 2 < fields.length; i += 3) {
        const sha = fields[i],
          selector = fields[i + 1],
          message = redactArgument(fields[i + 2]);
        if (!sha) continue;
        // %gD 中是引用移动的本地时间，提交的作者时间可能早很多。
        const date = selector.slice(selector.indexOf("{") + 1, selector.lastIndexOf("}"));
        const id = "HEAD@{" + entries.length + "}";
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
      hint={t("Last 200 HEAD entries · Enter to preview and create a branch")}
      status={
        w.busy().includes("Reflog")
          ? t("Loading…")
          : w.errors()["Reflog"] || (!rows().length ? t("No reflog entries") : "")
      }
    />
  );
}
