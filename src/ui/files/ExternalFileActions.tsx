import { macTools, windows, unsupported, absoluteFolder, revealLabel } from "../../platform";
import { run } from "process";
import { View } from "nsh";
import { t } from "../../settings/i18n";
import { Button } from "../Controls";
import { FeedbackContext } from "../Feedback";
import { StatusIcon } from "./StatusBar";
import { reveal } from "./FileTree";

export async function openExternalFile(root: string, relative: string, finder = false) {
  if (windows && !finder) throw Error(unsupported);
  if (
    !absoluteFolder(root) ||
    (windows && (relative.includes("\\") || relative.includes(":"))) ||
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
  const open = (finder: boolean) =>
    openExternalFile(p.root, p.path, finder).catch((error) => notify(String(error), "error"));
  return (
    <View class="flex-row flex-wrap justify-center items-center gap-2 pt-2">
      <Button dialog label={revealLabel} icon="FolderOpen" action={() => void open(true)} />
      <If when={!windows}>
        <Button dialog primary label="Open with default app" action={() => void open(false)} />
      </If>
    </View>
  );
}

// 状态栏中的工作区文件外部操作，和编辑器共用同一套图标与提示。
export function ExternalStatusActions(p: { root: string; path: string }) {
  const notify = FeedbackContext();
  const open = (finder: boolean) =>
    openExternalFile(p.root, p.path, finder).catch((error) => notify(String(error), "error"));
  return (
    <View class="flex-row items-center gap-1">
      <StatusIcon icon="FolderOpen" label={revealLabel} onPress={() => void open(true)} />
      <If when={!windows}>
        <StatusIcon
          icon="ExternalLink"
          label="Open with default app"
          onPress={() => void open(false)}
        />
      </If>
    </View>
  );
}
