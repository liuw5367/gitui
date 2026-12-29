import { macTools, windows, revealLabel } from "../../platform";
import { signal } from "nsh";
import { FileDialog } from "nsh/desktop";
import { run } from "process";
import { Git } from "../../git/executor";
import { canOpenMedia, type MediaSide } from "../../git/media";
import { t } from "../../settings/i18n";
import { MenuTrigger } from "../MenuTrigger";
import { FeedbackContext } from "../Feedback";
import { openExternalFile } from "./ExternalFileActions";

export function VersionActions(p: { root: string; files: MediaSide[]; status?: boolean }) {
  const notify = FeedbackContext();
  const busy = signal(false);
  function items() {
    return p.files.flatMap((file, i) => {
      const target = file.target;
      if (!target || (windows && target.oid)) return [];
      const label = t(target.label) + " · ";
      const actions = target.oid ? ["Save As…"] : [revealLabel];
      if (canOpenMedia(target.path)) actions.unshift("Open with default app");
      return actions.map((action) => ({ id: i + "-" + action, label: label + t(action) }));
    });
  }
  async function choose(id: string) {
    const index = id.indexOf("-");
    const target = p.files[Number(id.slice(0, index))]?.target;
    if (!target || busy()) return;
    const action = id.slice(index + 1);
    busy.set(true);
    try {
      if (!target.oid) return await openExternalFile(p.root, target.path, action === revealLabel);
      const fileName = target.path.split("/").pop()!;
      const dest =
        action === "Save As…" ? await FileDialog.saveFile({ fileName, title: t(action) }) : "";
      if (dest === null) return;
      const path = await new Git(p.root).exportBlob(target.oid, fileName, dest);
      if (dest) notify(t("File exported"));
      else {
        const result = await run(macTools.open, [path], { timeoutMs: 10000 });
        if (result.code) throw Error(result.stderr || t("Could not open file"));
      }
    } catch (error) {
      notify(String(error), "error");
    } finally {
      busy.set(false);
    }
  }
  return (
    <If when={items().length}>
      <MenuTrigger
        small
        icon="Ellipsis"
        tone={p.status ? "muted" : undefined}
        accessibilityLabel="Version file actions"
        items={items()}
        disabled={busy()}
        onSelect={(e) => void choose(e.id)}
      />
    </If>
  );
}
