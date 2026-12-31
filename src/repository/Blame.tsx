import { cleanup, signal } from "nsh";
import { blame, lineChange } from "../git/blame";
import { readPreview } from "../git/previewLimit";
import { BlameView } from "../ui/BlameView";
import type { Workbench } from "./workbench";

export function Blame(p: {
  w: Workbench;
  cursor?: { line: number; text: string };
  sha: string;
  path: string;
  close: () => void;
}) {
  type Location = { sha: string; path: string; line?: number };
  const current = signal<Location>({ sha: p.sha, path: p.path });
  const trail: Location[] = [];
  return (
    <Each of={[current()]} key={(item) => item.sha + ":" + item.path}>
      {(item) => (
        <Revision
          w={p.w}
          sha={item().sha}
          path={item().path}
          close={p.close}
          cursor={item().line ? undefined : p.cursor}
          initial={item().line}
          back={trail.length ? () => current.set(trail.pop()!) : undefined}
          follow={(from, previous, line) => {
            trail.push({ ...current(), line: from });
            current.set({ ...previous, line });
          }}
        />
      )}
    </Each>
  );
}

function Revision(
  p: Parameters<typeof Blame>[0] & {
    initial?: number;
    back?: () => void;
    follow: (from: number, previous: { sha: string; path: string }, line: number) => void;
  },
) {
  const w = p.w;
  // 新版本可能先挂载，旧视图清理时只取消当前版本的读取。
  const fileKey = "Blame file " + p.sha,
    linesKey = "Blame lines " + p.sha,
    diffKey = "Blame diff " + p.sha;
  cleanup(() => {
    w.cancel(fileKey);
    w.cancel(linesKey);
    w.clearError(fileKey);
    w.clearError(linesKey);
  });
  return (
    <BlameView
      changes={(line, done) => {
        void w.read(diffKey, (g) => lineChange(g, line).catch((e) => String(e)), done);
        return () => w.cancel(diffKey);
      }}
      initial={p.initial}
      back={p.back}
      follow={p.follow}
      shortcuts
      cursor={p.cursor}
      sha={p.sha}
      path={p.path}
      close={p.close}
      prefs={w.diffOptions}
      open={(line) => w.jump(line.sha, line.path ?? p.path)}
      fileError={w.errors()[fileKey]}
      lineError={w.errors()[linesKey]}
      readFile={(done) => {
        void w.read(
          fileKey,
          (git) =>
            readPreview(git, ["show", "--no-ext-diff", "--no-textconv", p.sha + ":" + p.path]),
          done,
        );
      }}
      cancelLines={() => w.cancel(linesKey)}
      readLines={(pages, done) =>
        w.read(
          linesKey,
          async (git) => {
            const result = [];
            for (const start of pages)
              result.push({ start, lines: await blame(git, p.sha, p.path, start) });
            return result;
          },
          done,
        )
      }
    />
  );
}
