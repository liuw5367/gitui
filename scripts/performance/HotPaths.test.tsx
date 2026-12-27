import { test, expect } from "nsh/test";
import { rows, toggleScope } from "../../src/ui/files/tree";
import { graph, emptyBoundary } from "../../src/git/graph";

// 固定数据与工作量，用 NSH 测试报告的耗时比较同机多次运行。正确性不依赖机器速度。
const files = Array.from({ length: 50000 }, (_, i) => ({
  source: "work" as const,
  status: "M",
  path: "src/g" + Math.floor(i / 100) + "/nested/sample" + i + ".ts",
}));
const groups = [{ title: "Changes", files }];
test("50k tree, filter and select", () => {
  const list = rows(groups, "Tree", "", new Set());
  expect(list.filter((r) => !!r.file).length).toBe(files.length);
  const chosen = toggleScope(list[0], list, new Set(), new Set());
  expect(chosen.next.size).toBe(files.length);
  expect(toggleScope(list[0], list, new Set(), chosen.next).next.size).toBe(0);
  expect(rows(groups, "Tree", "sample49999.ts", new Set()).at(-1)?.file?.path).toBe(
    files.at(-1)?.path,
  );
});
const commits = Array.from({ length: 2500 }, (_, i) => ({
  sha: String(i),
  parents: i % 10 === 0 ? [String(i + 1), String(i + 6)] : [String(i + 1)],
}));
test("50 history page boundaries", () => {
  let seed = emptyBoundary();
  for (let i = 0; i < 50; i++) {
    const next = emptyBoundary();
    graph(commits.slice(0, 500), 0, seed, next);
    expect(next.ids[0]).toBe("500");
    seed = emptyBoundary();
  }
});
test("five visible history pages", () => {
  const lanes = graph(commits);
  expect(lanes.size).toBe(2500);
  expect(lanes.get("2499")?.outgoingIds[0]).toBe("2500");
});
test("50k review order", () => {
  const order = rows(groups, "Tree", "", new Set(), false).flatMap((row) =>
    row.file && row.file.source !== "conflict" && !row.file.path.endsWith("/") ? [row.file] : [],
  );
  expect(order.length).toBe(files.length);
  expect(order[0].path).toBe("src/g0/nested/sample0.ts");
});
