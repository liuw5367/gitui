import { test, expect } from "nsh/test";
import { reflogPage } from "../src/git/reflog";
import type { Git } from "../src/git/executor";

const sha = "a".repeat(40);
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
