import { test, expect } from "nsh/test";
import { Workbench, pendingWrite } from "../src/repository/workbench";
import { Session } from "../src/repository/session";

test("stale reads cannot update another session", async () => {
  const s = new Session({ root: "/tmp", name: "test", version: "" });
  const result: string[] = [];
  let finish!: (s: string) => void;
  const old = s.read(
    "history",
    () =>
      new Promise<string>((r) => {
        finish = r;
      }),
    (value) => result.push(value),
  );
  await s.read(
    "history",
    async () => "new",
    (value) => result.push(value),
  );
  finish("old");
  await old;
  s.dispose();
  await s.read(
    "history",
    async () => "closed",
    (value) => result.push(value),
  );
  expect(result.join()).toBe("new");
  expect(s.busy().length).toBe(0);
});

test("closing drops page data but lets an in-flight write finish once", async () => {
  const w = new Workbench({ root: "/tmp/isolated", name: "test", version: "" });
  w.files.set([{ path: "example", source: "work", status: "M" }]);
  w.preview.set({ patch: "large preview" });
  w.mergeDrafts.set("f", { stages: "index", text: "conflict", picks: [], index: 0 });
  w.fileDrafts.set("g", {
    original: { path: "g", text: "source", pathHeader: "b/g", mode: "100644" },
    text: "unsaved",
  });
  w.recoveryStash.set({ oid: "stash", title: "saved" });
  let release!: () => void;
  const writing = w.write(
    "Save",
    async () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  w.dispose();
  expect(w.files().length).toBe(0);
  expect(w.preview().patch).toBe(undefined);
  expect(w.mergeDrafts.size).toBe(0);
  expect(w.fileDrafts.size).toBe(0);
  expect(w.recoveryStash()).toBe(null);
  const lock = pendingWrite(w.repo.root);
  expect(!!lock).toBe(true);
  release();
  await Promise.all([writing, lock]);
  expect(!!pendingWrite(w.repo.root)).toBe(false);
});

test("late diff cannot restore a disposed workspace after switching repositories", async () => {
  const previous = new Workbench({ root: "/tmp/previous", name: "previous", version: "" });
  const current = new Workbench({ root: "/tmp/current", name: "current", version: "" });
  let finish!: (patch: string) => void;
  const loading = previous.read(
    "Diff",
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
    (patch) => previous.preview.set({ patch }),
  );
  previous.dispose();
  current.preview.set({ patch: "current" });
  finish("previous");
  await loading;
  expect(previous.preview().patch).toBe(undefined);
  expect(current.preview().patch).toBe("current");
  expect(previous.busy().length).toBe(0);
  current.dispose();
});
