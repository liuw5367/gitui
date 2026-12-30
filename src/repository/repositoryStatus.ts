import { cleanup, signal } from "nsh";
import { Git } from "../git/executor";
import { pending } from "../git/operation";
import { t } from "../settings/i18n";

export function statusSummary(raw: string) {
  const rows = raw.split("\0");
  let branch = "",
    changed = 0,
    conflicts = 0,
    ahead = 0,
    behind = 0;
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i];
    if (line.startsWith("# branch.head ")) branch = line.slice(14);
    if (line.startsWith("# branch.ab ")) {
      const parts = line.split(" ");
      ahead = Number(parts[2]);
      behind = -Number(parts[3]);
    }
    if (["1 ", "2 ", "? ", "u "].includes(line.slice(0, 2))) changed++;
    if (line.startsWith("u ")) conflicts++;
    // 重命名后紧跟一个独立的原始路径，不能把路径内容当状态记录。
    if (line.startsWith("2 ")) i++;
  }
  return { branch, changed, conflicts, ahead, behind };
}

async function inspect(git: Git) {
  const info = statusSummary(
    await git.run(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"], {
      timeout: 8000,
    }),
  );
  const op = await pending(git);
  return { ...info, operation: op?.kind };
}
type Summary = Awaited<ReturnType<typeof inspect>>;
export function badges(s: Summary): { text: string; tone: "positive" | "negative" | "modified" }[] {
  const result: ReturnType<typeof badges> = [];
  const changeTone = s.conflicts ? "negative" : "modified";
  if (s.changed) result.push({ text: "±" + s.changed, tone: changeTone });
  if (s.ahead) result.push({ text: "↑" + s.ahead, tone: "positive" });
  if (s.behind) result.push({ text: "↓" + s.behind, tone: "negative" });
  if (s.conflicts) result.push({ text: "⚠ " + s.conflicts, tone: "negative" });
  if (s.operation) result.push({ text: t(s.operation), tone: changeTone });
  return result;
}

export function repositoryStatus() {
  const cache = signal(new Map<string, Summary | null>());
  const running = new Map<string, Git>();
  const seen = new Set<string>();
  let queue: string[] = [];
  function drain() {
    while (queue.length && running.size < 2) {
      const path = queue.shift()!;
      const git = new Git(path);
      running.set(path, git);
      void inspect(git)
        .catch(() => null)
        .then((value) => {
          if (running.get(path) !== git) return;
          running.delete(path);
          seen.add(path);
          cache.update((old) => new Map(old).set(path, value));
          drain();
        });
    }
  }
  function visible(paths: string[]) {
    for (const [path, git] of running)
      if (!paths.includes(path)) {
        running.delete(path);
        git.cancel();
      }
    queue = paths.filter((path) => !seen.has(path) && !running.has(path));
    drain();
  }
  function close() {
    visible([]);
    seen.clear();
  }
  cleanup(close);
  return { cache, visible, close };
}
