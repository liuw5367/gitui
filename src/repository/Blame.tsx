import { cleanup } from "nsh";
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
  const w = p.w;
  cleanup(() => {
    w.cancel("Blame file");
    w.cancel("Blame lines");
    w.clearError("Blame file");
    w.clearError("Blame lines");
  });
  return (
    <BlameView
      changes={(line, done) => {
        void w.read("Blame diff", (g) => lineChange(g, line).catch((e) => String(e)), done);
        return () => w.cancel("Blame diff");
      }}
      shortcuts
      cursor={p.cursor}
      sha={p.sha}
      path={p.path}
      close={p.close}
      prefs={w.diffOptions}
      open={(line) => w.jump(line.sha, line.path ?? p.path)}
      fileError={w.errors()["Blame file"]}
      lineError={w.errors()["Blame lines"]}
      readFile={(done) => {
        void w.read(
          "Blame file",
          (git) =>
            readPreview(git, ["show", "--no-ext-diff", "--no-textconv", p.sha + ":" + p.path]),
          done,
        );
      }}
      cancelLines={() => w.cancel("Blame lines")}
      readLines={(pages, done) =>
        w.read(
          "Blame lines",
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
