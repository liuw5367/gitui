import { test, expect, open } from "nsh/test";
import { reflogPage, reflogTime } from "../src/git/reflog";
import type { Git } from "../src/git/executor";

const sha = "a".repeat(40);
test("reflog dates use the reference movement timestamp and its offset", () => {
  expect(reflogTime("2027-01-02 12:30:00 +0800")).toBe(Date.UTC(2027, 0, 2, 4, 30) / 1000);
  expect(reflogTime("2027-01-02 12:30:00 -0530")).toBe(Date.UTC(2027, 0, 2, 18) / 1000);
});
const entries = Array.from({ length: 205 }, (_, i) =>
  [
    sha,
    "",
    "Author",
    "a@example.org",
    "C",
    "1",
    "2",
    "title",
    "HEAD@{2027-01-02 12:30:00 +0800}",
    "reset: " + i,
    "",
  ].join("\0"),
);
const git = {
  async run(args: string[], options: { chunk(data: string): void }) {
    const start = Number(args.find((a) => a.startsWith("--skip="))?.slice(7) ?? 0);
    const raw = entries.slice(start).join("");
    for (let i = 0; i < raw.length; i += 37) options.chunk(raw.slice(i, i + 37));
    return "";
  },
} as unknown as Git;

test("reflog pages retain repeated commits, original selectors and event dates across chunks", async () => {
  const first = await reflogPage(git, 0, 200);
  expect(first.more).toBe(true);
  expect(first.rows.length).toBe(200);
  const last = await reflogPage(git, 200, 200);
  expect(last.more).toBe(false);
  expect(last.rows[4].id).toBe("HEAD@{204}");
  expect(last.rows[4].commit.time).toBe(2);
  expect(last.rows[4].date).toBe("2027-01-02 12:30:00 +0800");
  for (const query of ["head@{204}", "RESET: 204"]) {
    const result = await reflogPage(git, 0, 10, query);
    expect(result.rows[0].id).toBe("HEAD@{204}");
  }
  expect((await reflogPage(git, 201, 2, sha)).rows[0].id).toBe("HEAD@{201}");
});

import { Workbench } from "../src/repository/workbench";
import { reflogMenu } from "../src/repository/BranchMenu";

test("Reflog selection restores History and the menu targets a commit outside loaded history", async () => {
  const w = new Workbench({ root: "/tmp/reflog-state", name: "test", version: "" });
  const [row, other] = (await reflogPage(git, 0, 2)).rows;
  const original = { ...row.commit, sha: "b".repeat(40) };
  w.read = async (key, _load, apply) => {
    if (key === "Details") apply({ body: "message", files: [] } as never);
  };
  w.select(original);
  w.showReflog(true);
  w.selectReflog(row);
  w.selectReflog(other);
  expect(w.reflogEntry()?.id).toBe(other.id);
  expect(w.selected()?.sha).toBe(sha);
  const menu = reflogMenu(w, row, () => {});
  const create = menu[0];
  if ("onSelect" in create) create.onSelect?.();
  const request = w.dialog();
  if (!request || typeof request === "string" || !("action" in request))
    throw Error("Expected branch dialog");
  expect(request.target.name).toBe(row.id);
  expect(request.commits?.[0].sha).toBe(sha);
  w.dialog.set(null);
  w.showReflog(false);
  expect(w.selected()?.sha).toBe(original.sha);
  expect(w.reflogEntry()).toBe(null);
  w.dispose();
});

test("Reflog rows open commit details and support keyboard selection", async () => {
  const app = await open("./ReflogPreview.tsx", { platform: "macos", width: 1250, height: 700 });
  await app.waitFor("id:reflog-list");
  await app.press("HEAD@{0}");
  await app.waitFor("Reflog Info");
  await app.waitFor("Reflog detail body");
  expect(app.count("id:commit-compare")).toBe(0);
  await app.keyboard.press("down");
  await app.waitFor("HEAD@{1} · 2027-01-02 12:30:00");
  await app.press("Back to History");
  await app.waitFor("id:history-list");
  expect(app.count("Reflog Info")).toBe(0);
});
