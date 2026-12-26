import { test, expect } from "nsh/test";
import { signal } from "nsh";
import { listNavigation } from "../src/ui/listNavigation";

test("picker follows identity, clamps navigation and drops stale results", () => {
  const rows = signal(["a", "b", "c"]);
  const nav = listNavigation(
    rows,
    (x) => x,
    () => "b",
  );
  expect(nav.active()).toBe("b");
  nav.move("ArrowDown");
  nav.move("ArrowDown");
  expect(nav.active()).toBe("c");
  rows.set(["c", "a"]);
  nav.move("ArrowUp");
  expect(nav.active()).toBe("c");
  rows.set(["d"]);
  expect(nav.active()).toBe("d");
  rows.set([]);
  nav.move("ArrowUp");
  expect(nav.active()).toBe(undefined);
  rows.set(["a", "b"]);
  nav.reset();
  expect(nav.active()).toBe("b");
});
