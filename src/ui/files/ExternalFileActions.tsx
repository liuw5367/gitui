import { run } from "process";
import { View } from "nsh";
import { t } from "../../settings/i18n";
import { Button } from "../Controls";
import { FeedbackContext } from "../Feedback";
import { reveal } from "./FileTree";

export function ExternalFileActions(p: { root: string; path: string }) {
  const notify = FeedbackContext();
  async function open(finder: boolean) {
    const relative = p.path;
    if (
      !p.root.startsWith("/") ||
      relative.includes("\0") ||
      relative.includes("\uFFFD") ||
      relative.split("/").some((part) => !part || part === "." || part === "..")
    )
      return;
    const path = p.root + "/" + relative;
    try {
      if (finder) return await reveal([path]);
      const result = await run("/usr/bin/open", [path], { timeoutMs: 10000 });
      if (result.code !== 0) throw Error(result.stderr || t("Could not open file"));
    } catch (error) {
      notify(String(error), true);
    }
  }
  return (
    <View class="flex-row flex-wrap justify-center items-center gap-2 pt-2">
      <Button dialog label="Reveal in Finder" icon="FolderOpen" action={() => void open(true)} />
      <Button dialog primary label="Open with default app" action={() => void open(false)} />
    </View>
  );
}
