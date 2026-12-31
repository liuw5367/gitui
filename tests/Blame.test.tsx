import { expect, test } from "nsh/test";
import {
  blameLines,
  blamePosition,
  blamePageStart,
  startsBlameGroup,
  blameLineCount,
} from "../src/git/blame";
import { blameLabel } from "../src/ui/files/blameLabel";
import { formatDate } from "../src/settings/format";

test("blame pages use Git's one-based line numbers", () => {
  expect(blamePageStart(1)).toBe(1);
  expect(blamePageStart(200)).toBe(1);
  expect(blamePageStart(201)).toBe(201);
  expect(blamePageStart(401)).toBe(401);
});

test("only a change of commit starts a new attribution group", () => {
  expect(startsBlameGroup("a", undefined)).toBe(true);
  expect(startsBlameGroup("a", "a")).toBe(false);
  expect(startsBlameGroup("b", "a")).toBe(true);
});

test("a trailing newline does not have a Git blame line", () => {
  expect(blameLineCount("")).toBe(0);
  expect(blameLineCount("a\r\nb\r\n")).toBe(2);
  expect(blameLineCount("a\nb")).toBe(2);
  expect(blameLineCount("\n")).toBe(1);
});

test("blame labels include the commit date and the historical path when different", () => {
  const line = {
    sha: "123456789abcdef",
    author: "Alice",
    time: new Date(2024, 0, 2, 3, 4, 5).getTime() / 1000,
    title: "Update file",
    path: "old.ts",
    number: 1,
    text: "",
  };
  expect(blameLabel(line, "new.ts")).toBe(
    ["12345678", "Alice", formatDate(line.time, true), "Update file", "old.ts"].join(" · "),
  );
  expect(blameLabel(line, "old.ts")).toBe(
    ["12345678", "Alice", formatDate(line.time, true), "Update file"].join(" · "),
  );
});
test("blame follows editor lines across local insertions and deletions", () => {
  expect(blamePosition("a\nb\nc\n", { line: 3, text: "x\na\nb\nc\n" })).toBe(2);
  expect(blamePosition("a\nb\nc\n", { line: 2, text: "a\nc\n" })).toBe(3);
  expect(blamePosition("a\n", { line: 3, text: "a\nx\n" })).toBe(1);
});

test("blame keeps original coordinates and the previous path across renames", () => {
  const [row] = blameLines(
    "abcdef 4 20 1\nprevious 012345 old file.ts\nfilename new file.ts\n\tconst value = 2;\n",
  );
  expect(row.original).toBe(4);
  expect(row.number).toBe(20);
  expect(row.previous?.path).toBe("old file.ts");
  expect(row.previous?.sha).toBe("012345");
});
