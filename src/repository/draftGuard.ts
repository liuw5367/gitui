import { saveDocument } from "../git/editor";
import type { Git } from "../git/executor";
import type { Workbench } from "./workbench";

// 逐文件保存会话草稿。Workbench.write 会吞掉异常并写入错误日志，
// 因此单独捕获失败原因，任一文件原文过期或写入失败即停止并保留剩余草稿。
// paths 限定本次要保存的草稿，默认覆盖当前会话全部文件草稿。
export async function saveDraftFiles(
  w: Pick<Workbench, "fileDrafts" | "write">,
  paths: readonly string[] = [...w.fileDrafts.keys()],
): Promise<void> {
  // 单次写锁覆盖整批。逐个调用 write 会在第一份保存后刷新 Changes，挡住下一份。
  if (!paths.some((path) => w.fileDrafts.has(path))) return;
  let failed = "";
  await w.write(
    "Save file",
    async (git: Git) => {
      try {
        for (const path of paths) {
          const draft = w.fileDrafts.get(path);
          if (!draft) continue;
          await saveDocument(git, draft.original, draft.text);
          if (w.fileDrafts.get(path) !== draft) throw Error("Save was interrupted");
          w.fileDrafts.delete(path);
        }
      } catch (e) {
        failed = String(e);
        throw e;
      }
    },
    true,
    "changes",
  );
  if (failed) throw Error(failed);
  if (paths.some((path) => w.fileDrafts.has(path))) throw Error("Save was interrupted");
}
