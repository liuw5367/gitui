import { test, expect } from "nsh/test";
import { mergeSource, assemble, mergePatch } from "../src/git/mergeBlocks";

function source(text: string) {
  const body = text
    .split("\n")
    .map((row) => "+" + row)
    .join("\n");
  return mergeSource(
    "--- /dev/null\n+++ b/test\n@@ -0,0 +1," +
      text.split("\n").length +
      " @@\n" +
      body +
      "\n\\ No newline at end of file\n",
  );
}
const first =
  "<<<<<<< HEAD\r\nours\r\n||||||| base\r\nold\r\n=======\r\ntheirs\r\n>>>>>>> branch\r\n";
const second = "<<<<<<< HEAD\n=======\nadded\n>>>>>>> incoming\n";
test("diff3 and ordinary conflicts preserve untouched edits, CRLF and EOF", () => {
  const data = source("edited\n" + first + "middle\n" + second + "end")!;
  expect(data.blocks.length).toBe(2);
  expect(assemble(data, [])).toBe(data.text);
  expect(assemble(data, ["Both", "Left"])).toBe("edited\nours\r\ntheirs\r\nmiddle\nend");
  expect(assemble(data, ["Right", "Right"])).toBe("edited\ntheirs\r\nmiddle\nadded\nend");
  expect(() => mergePatch(data, ["Left"])).toThrow();
  expect(mergePatch(data, ["Left", "Right"]).endsWith("+end\n\\ No newline at end of file\n")).toBe(
    true,
  );
});
test("malformed, nested and nonstandard markers cannot create a resolution", () => {
  for (const raw of [
    "plain",
    first + "<<<<<<< x",
    first + ">>>>>>> x",
    first + "========",
    first + "<<<<<<< x\n" + second,
    first + "=======\n",
    first + "\0",
  ]) {
    expect(!!source(raw)).toBe(false);
  }
});

test("custom text supports empty choices, full overrides and marker checks", () => {
  const data = source("prefix\n" + first + second + "tail")!;
  expect(assemble(data, [{ text: "" }, { text: "custom\n" }])).toBe("prefix\ncustom\ntail");
  expect(mergePatch(data, ["Left", "Right"], "hand edited").includes("+hand edited")).toBe(true);
  expect(() => mergePatch(data, ["Left", "Right"], "<<<<<<< HEAD")).toThrow();
});

import { autoPick, recoverBase } from "../src/git/mergeBlocks";
test("automatic resolutions preserve line endings, reject overlaps and unmatched base context", () => {
  const raw = "start\n<<<<<<< HEAD\nA\r\nb\r\n=======\na\r\nB\r\n>>>>>>> right\nend";
  const s = source(raw)!;
  const b = s.blocks[0];
  recoverBase(s, "manual\na\r\nb\r\nend");
  expect(autoPick(b)).toBe(undefined);
  recoverBase(s, "start\na\r\nb\r\nend");
  expect(assemble(s, [autoPick(b)])).toBe("start\nA\r\nB\r\nend");
  expect(autoPick({ ...b, right: "other\r\nB\r\n" })).toBe(undefined);
  expect(autoPick({ ...b, right: "insert\n" + b.right })).toBe(undefined);
  expect(autoPick({ ...b, base: b.left, right: "" })).toEqual({ text: "", automatic: true });
  expect(autoPick(source(first)!.blocks[0])).toBe(undefined);
  expect(source(first)!.blocks[0].base).toBe("old\r\n");
});

import { resultRanges, sideSelection, selectionSides, chooseSide } from "../src/git/mergeBlocks";
test("side picks keep accept and ignore independent without overwriting manual edits", () => {
  const undecided = selectionSides(undefined);
  expect(sideSelection(undecided)).toBe(undefined);
  const leftIgnored = chooseSide(undecided, "left", "ignore");
  expect(sideSelection(leftIgnored)).toBe(undefined);
  const takeRight = chooseSide(leftIgnored, "right", "accept");
  expect(sideSelection(takeRight)).toBe("Right");
  expect(chooseSide(takeRight, "left", "accept")).toEqual(selectionSides("Both"));
  expect(sideSelection(chooseSide(selectionSides("Both"), "right", "ignore"))).toBe("Left");
  expect(selectionSides("Left").left).toBe("accept");
  expect(selectionSides("Left").right).toBe("ignore");
  expect(sideSelection(chooseSide(selectionSides("Left"), "left", "ignore"))).toEqual({
    text: "",
  });
  const manual = selectionSides({ text: "hand edited" });
  expect(sideSelection(manual)).toEqual({ text: "hand edited" });
  expect(chooseSide(manual, "left", "accept")).toEqual(manual);
});
test("result highlights follow deleted and manually expanded blocks", () => {
  const s = source("edited\n" + first + "middle\n" + second + "end")!;
  const rows = resultRanges(s, [{ text: "one\ntwo\nthree\n" }, "Right"]);
  expect(rows[1].start.line).toBe(5);
  expect(rows[1].end.line).toBe(6);
  const empty = resultRanges(s, [{ text: "" }, "Left"]);
  expect(empty[0].empty).toBe(true);
  expect(empty[1].start.line).toBe(2);
});

import { mapLine, mergeScroll } from "../src/ui/diff/mergeScroll";
test("uneven merge panes use conflict anchors and preserve horizontal scroll", () => {
  const left = [10, 12, 40, 42],
    center = [10, 16, 44, 45],
    right = [10, 14, 42, 44];
  expect(mapLine(11, left, center)).toBe(13);
  expect(mapLine(39, left, center)).toBe(43);
  expect(mapLine(44, center, right)).toBe(42);
  const targets = [0, 0, 0];
  const linked = mergeScroll(
    () => [left, center, right],
    () => 20,
    () => false,
  );
  const move = (i: number, y: number) =>
    linked.scroll(i, {
      offset: { x: 7, y },
      size: { width: 400, height: 200 },
      contentSize: { width: 900, height: 1800 },
    });
  for (let i = 0; i < 3; i++) {
    linked.attach(i, {
      setScrollOffset: ({ x, y }) => {
        expect(x).toBe(7);
        targets[i] = y;
      },
    });
    move(i, 0);
  }
  move(2, 840);
  expect(targets.join()).toBe("800,880,0");
  move(0, 800);
  expect(targets[2]).toBe(0);
  linked.jump(1);
  expect(targets.join()).toBe("760,840,800");
});
