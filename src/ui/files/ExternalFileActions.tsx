import { macTools, windows, unsupported } from "../../platform";
import { run } from "process";
import { View } from "nsh";
import { t } from "../../settings/i18n";
import { Button } from "../Controls";
import { FeedbackContext } from "../Feedback";
import { reveal } from "./FileTree";

export async function openExternalFile(root: string, relative: string, finder = false) {
  if (windows) throw Error(unsupported);
  if (
    !root.startsWith("/") ||
    relative.includes("\0") ||
    relative.includes("\uFFFD") ||
    relative.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw Error(t("Could not open file"));
  const path = root + "/" + relative;
  if (finder) return reveal([path]);
  const result = await run(macTools.open, [path], { timeoutMs: 10000 });
  if (result.code !== 0) throw Error(result.stderr || t("Could not open file"));
}

export function ExternalFileActions(p: { root: string; path: string }) {
  const notify = FeedbackContext();
  if (windows) return <View />;
  const open = (finder: boolean) =>
    openExternalFile(p.root, p.path, finder).catch((error) => notify(String(error), true));
  return (
    <View class="flex-row flex-wrap justify-center items-center gap-2 pt-2">
      <Button dialog label="Reveal in Finder" icon="FolderOpen" action={() => void open(true)} />
      <Button dialog primary label="Open with default app" action={() => void open(false)} />
    </View>
  );
}
