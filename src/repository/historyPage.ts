import type { Git } from "../git/executor";
import { HistoryTargetMoved, history, historyOffset, type HistoryQuery } from "../git/history";
import type { Visit } from "./trail";

export interface HistoryRequest {
  direction?: "older" | "newer";
  /** 文件版本跨页时用于确认选择仍在原行。 */
  stepFrom?: string;
  locateSha?: string;
  focusRevision?: string;
  restore?: Visit;
  /** 刷新前首个可见提交及其在全部结果中的序号。 */
  visible?: { sha: string; position: number };
}

// 翻页、历史前进后退和刷新共用 Git 查询，不读写工作区状态。
export async function readHistoryPage(
  git: Git,
  query: HistoryQuery,
  pageSize: number,
  start: number,
  request: HistoryRequest,
) {
  const { visible, focusRevision, restore } = request;
  const load = (offset: number) => history(git, query, offset, pageSize);
  async function topPage(sha: string) {
    try {
      return await historyOffset(git, sha, pageSize, query);
    } catch (error) {
      if (error instanceof HistoryTargetMoved) return 0;
      throw error;
    }
  }
  if (visible) {
    // 优先读取原来的页。只有跨页移动才流式查找提交，引用消失时回到首页。
    const offset = visible.position - (visible.position % pageSize);
    const page = await load(offset);
    if (page.rows.some((row) => row.sha === visible.sha))
      return { page, offset, target: undefined };
    const moved = await topPage(visible.sha);
    return { offset: moved, page: moved === offset ? page : await load(moved), target: undefined };
  }
  const sha = focusRevision
    ? (await git.run(["rev-parse", "--verify", focusRevision])).trim()
    : (restore?.sha ?? request.locateSha);
  // 深页往返先读取上次所在页。外部提交或页长改变时必须重新按 SHA 定位。
  if (sha && restore?.offset && restore.offset % pageSize === 0) {
    const page = await load(restore.offset);
    const target = page.rows.find((row) => row.sha === sha);
    if (target) return { page, target, offset: restore.offset };
  }
  const first = focusRevision || restore?.sha ? await load(0) : undefined;
  const offset =
    restore?.top && !sha && !restore.top.startsWith("stash")
      ? await topPage(restore.top)
      : sha && !first?.rows.some((c) => c.sha === sha)
        ? await historyOffset(git, sha, pageSize, query)
        : start;
  const page = first && !offset ? first : await load(offset);
  const target = sha ? page.rows.find((c) => c.sha === sha) : undefined;
  if (sha && !target) throw new HistoryTargetMoved();
  return { offset, page, target };
}
