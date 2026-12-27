import { test, expect } from "nsh/test";
import { mergeSource, assemble, mergePatch, unresolvedBlocks } from "../src/git/mergeBlocks";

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
  expect(assemble(data, [])).toBe("edited\nold\r\nmiddle\n" + second + "end");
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
import { initialSpans, trackSpans, replaceBlock, lineColumn } from "../src/git/fullResult";
test("full result spans follow manual edits without resetting user text", () => {
  const data = source("head\n" + first + "gap\n" + second + "tail")!;
  const picks = ["Left", "Right"] as const;
  let text = assemble(data, [...picks]);
  let spans = initialSpans(data, [...picks]);
  expect(text.slice(spans[0].start, spans[0].end)).toBe("ours\r\n");
  const beforeInsert = "NEW " + text;
  spans = trackSpans(text, beforeInsert, spans);
  expect(spans[0].start).toBe(9);
  expect(spans[0].manual).toBe(false);
  text = beforeInsert;

  // 在第一个块内插入内容：只标记第一个块为手工修改，第二个块按增量平移。
  const insertAt = spans[0].start + 2,
    inserted = text.slice(0, insertAt) + "X" + text.slice(insertAt);
  const secondStartBefore = spans[1].start;
  spans = trackSpans(text, inserted, spans);
  expect(spans[0].manual).toBe(true);
  expect(spans[1].manual).toBe(false);
  expect(spans[1].start).toBe(secondStartBefore + 1);
  text = inserted;

  // 显式块替换：覆盖手工修改块并平移后续块。
  const replaced = replaceBlock(text, 0, "chosen\n", spans);
  text = replaced.text;
  spans = replaced.spans;
  expect(spans[0].manual).toBe(false);
  expect(text.slice(spans[0].start, spans[0].end)).toBe("chosen\n");
  expect(text.startsWith("NEW head\n")).toBe(true);
  expect(text.endsWith("tail")).toBe(true);

  // 删除跨越两个块时保留全文并给出不重叠或停用标记。
  const start = spans[0].start + 1,
    end = spans[1].end - 1,
    cut = text.slice(0, start) + text.slice(end);
  spans = trackSpans(text, cut, spans);
  expect(spans[0].manual).toBe(true);
  for (const span of spans) {
    expect(span.start).toBeGreaterThanOrEqual(0);
    expect(span.end).toBeGreaterThanOrEqual(span.start);
    expect(span.end).toBeLessThanOrEqual(cut.length);
  }
  expect(lineColumn(cut, spans[1].start).line).toBeGreaterThanOrEqual(
    lineColumn(cut, spans[0].start).line,
  );
});
test("marker-free results still require all decisions", () => {
  const data = source(first)!;
  expect(() => mergePatch(data, [], "resolved\n")).toThrow();
  expect(() => mergePatch(data, ["Left"], "<<<<<<< HEAD")).toThrow();
});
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
  expect(sideSelection(chooseSide(selectionSides("Left"), "left", "ignore"))).toBe(undefined);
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

test("unreliable and manually edited spans need explicit review", () => {
  const data = source("head\n" + first + "gap\n" + second + "tail")!;
  const picks = [
    { left: "undecided", right: "undecided" },
    { left: "undecided", right: "undecided" },
  ] as const;
  const spans = initialSpans(data, []).map((span, i) =>
    i === 0 ? { ...span, reliable: false } : span,
  );
  expect(unresolvedBlocks(data, [...picks], spans, assemble(data, []))).toBe(2);
  expect(unresolvedBlocks(data, [...picks], spans, "resolved\n")).toBe(2);
  expect(
    unresolvedBlocks(data, [...picks], spans, "<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> b\n"),
  ).toBe(2);
  const manual = spans.map((s) => ({ ...s, manual: true }));
  expect(unresolvedBlocks(data, [...picks], manual, "")).toBe(2);
  expect(
    unresolvedBlocks(
      data,
      [...picks],
      manual.map((s) => ({ ...s, reviewed: true })),
      "",
    ),
  ).toBe(0);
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
  expect(targets.join()).toBe("740,820,780");
});

test("programmatic scroll echoes do not bounce between merge panes", () => {
  let calls = 0;
  const pending: { i: number; y: number }[] = [];
  const linked = mergeScroll(
    () => [],
    () => 20,
    () => false,
  );
  for (let i = 0; i < 3; i++)
    linked.attach(i, {
      setScrollOffset: ({ y }) => {
        calls++;
        pending.push({ i, y });
      },
    });
  const fire = (i: number, y: number) =>
    linked.scroll(i, {
      offset: { x: 0, y },
      size: { width: 400, height: 200 },
      contentSize: { width: 900, height: 1800 },
    });
  for (let i = 0; i < 3; i++) fire(i, 0);
  fire(1, 400);
  expect(calls).toBe(2);
  fire(1, 500);
  expect(calls).toBe(4);
  const echoes = pending.splice(0);
  for (const echo of echoes) fire(echo.i, echo.y - 1.4);
  expect(calls).toBe(4);
  expect(pending).toEqual([]);
});

test("late and out-of-order follower events never take control, explicit input switches sides", () => {
  const writes: number[][] = [];
  const link = mergeScroll(
    () => [],
    () => 20,
    () => false,
  );
  function fire(i: number, y: number) {
    link.scroll(i, {
      offset: { x: 0, y },
      size: { width: 400, height: 200 },
      contentSize: { width: 400, height: 1800 },
    });
  }
  for (let i = 0; i < 3; i++) {
    link.attach(i, { setScrollOffset: ({ y }) => writes.push([i, y]) });
    fire(i, 0);
  }
  link.claim(1);
  fire(1, 400);
  fire(1, 500);
  fire(0, 500);
  fire(0, 400);
  fire(2, 450);
  expect(writes.length).toBe(4);
  link.claim(0);
  fire(0, 600);
  expect(writes.slice(-2)).toEqual([
    [1, 600],
    [2, 600],
  ]);
  link.suspend();
  fire(1, 900);
  fire(0, 900);
  expect(writes.length).toBe(6);
});

import { mergeIndependent, simpleCandidate } from "../src/git/mergeEdits";
test("edits use base coordinates and refuse ambiguous repeated lines, moves and overlaps", () => {
  expect(mergeIndependent("a\nb\nc\n", "log\na\nb\nc\n", "a\nb\nC\n")).toBe("log\na\nb\nC\n");
  expect(mergeIndependent("a\nb\nc", "b\nc", "a\nb\nC")).toBe("b\nC");
  expect(mergeIndependent("a\nb\n", "b\n", "A\nb\n")).toBe(undefined);
  expect(mergeIndependent("a\nb\n", "a\nx\nb\n", "a\ny\nb\n")).toBe(undefined);
  expect(mergeIndependent("a\na\n", "a\n", "A\na\n")).toBe(undefined);
  expect(mergeIndependent("a\nb\n", "b\na\n", "a\nB\n")).toBe(undefined);
  const data = source("start\n" + second + "end")!;
  recoverBase(data, "start\nold\ntext\nend");
  expect(data.blocks[0].base).toBe("old\ntext\n");
});
test("single-line independent edits produce suggestions only", () => {
  const b = {
    base: "😀 timeout=1000, retry=2\r\n",
    left: "😀 timeout=3000, retry=2\r\n",
    right: "😀 timeout=1000, retry=5\r\n",
  };
  expect(simpleCandidate(b)).toBe("😀 timeout=3000, retry=5\r\n");
  expect(simpleCandidate({ ...b, right: "😀 timeout=5000, retry=2\r\n" })).toBe(undefined);
  expect(simpleCandidate({ ...b, base: undefined })).toBe(undefined);
});

test("stage anchors preserve manual context outside the conflict", () => {
  const data = source("manual\n<<<<<<< HEAD\nleft\n=======\nright\n>>>>>>> other\ntail")!;
  recoverBase(data, "original\nbase\ntail", "original\nleft\ntail", "original\nright\ntail");
  expect(data.blocks[0].base).toBe("base\n");
  expect(assemble(data, [])).toBe("manual\nbase\ntail");
});

test("layout changes invalidate an in-flight native merge scroll measurement", async () => {
  const writes: number[] = [];
  let resolve!: (point: { x: number; y: number }) => void;
  const pending = new Promise<{ x: number; y: number }>((done) => {
    resolve = done;
  });
  let started!: () => void;
  const reading = new Promise<void>((done) => {
    started = done;
  });
  const linked = mergeScroll(
    () => [],
    () => 20,
    () => true,
  );
  const fire = (i: number, y: number, height = 1200) =>
    linked.scroll(i, {
      offset: { x: 0, y },
      size: { width: 300, height: 200 },
      contentSize: { width: 300, height },
    });
  for (let i = 0; i < 3; i++) {
    linked.attach(i, {
      scrollOffset: () => {
        started();
        return pending;
      },
      setScrollOffset: ({ y }) => writes.push(y),
    });
    fire(i, 0);
  }
  linked.claim(0);
  fire(0, 500);
  await reading;
  // 等待原生读数时编辑中栏改变了高度，旧的百分比不能再写进新布局。
  fire(1, 100, 1800);
  resolve({ x: 0, y: 500 });
  await new Promise<void>((done) => setTimeout(done, 30));
  linked.clear();
  expect(writes).toEqual([]);
});

test("automatic conflict decisions preserve Unicode, CRLF and ambiguous insertion boundaries", () => {
  const block = source(first)!.blocks[0];
  expect(autoPick({ ...block, left: "😄\r\n", right: "😄\r\n" })).toEqual({
    text: "😄\r\n",
    automatic: true,
  });
  expect(autoPick({ ...block, base: "a\nb\n", left: "a\nx\nb\n", right: "a\ny\nb\n" })).toBe(
    undefined,
  );
  expect(autoPick({ ...block, base: undefined, left: "", right: "b\n" })).toBe(undefined);
});

test("slow native measurements coalesce a burst and never move a replacement pane", async () => {
  const writes: number[] = [];
  const reads: ((point: { x: number; y: number }) => void)[] = [];
  const linked = mergeScroll(
    () => [],
    () => 20,
    () => true,
  );
  const fire = (i: number, y: number) =>
    linked.scroll(i, {
      offset: { x: 0, y },
      size: { width: 320, height: 200 },
      contentSize: { width: 320, height: 2200 },
    });
  const follower = () => ({ setScrollOffset: ({ y }: { y: number }) => writes.push(y) });
  linked.attach(0, {
    ...follower(),
    scrollOffset: () => new Promise((resolve) => reads.push(resolve)),
  });
  linked.attach(1, follower());
  fire(0, 0);
  fire(1, 0);
  linked.claim(0);
  const frame = () => new Promise<void>((resolve) => setTimeout(resolve, 35));
  fire(0, 100);
  await frame();
  for (let n = 1; n <= 100; n++) fire(0, 100 + n);
  await frame();
  expect(reads.length).toBe(1);
  reads[0]({ x: 0, y: 100 });
  await frame();
  expect(writes).toEqual([200]);
  expect(reads.length).toBe(2);
  linked.attach(1, follower());
  fire(1, 0);
  reads[1]({ x: 0, y: 225 });
  await frame();
  expect(writes).toEqual([200]);
  linked.clear();
});
