import { test, expect } from "nsh/test";
import { Git } from "../src/git/executor";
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

test("acknowledged errors stay hidden until the task clears and fails again", async () => {
  const s = new Session({ root: "/tmp/acknowledged-errors", name: "test", version: "" });
  await s.read(
    "Diff",
    async () => {
      throw Error("bad patch");
    },
    () => {},
  );
  expect(s.pendingErrors()).toEqual([["Diff", "Error: bad patch"]]);
  s.acknowledgeErrors();
  expect(s.pendingErrors().length).toBe(0);
  expect(s.errors().Diff).toBe("Error: bad patch");
  await s.read(
    "Diff",
    async () => "ok",
    () => {},
  );
  expect(s.errors().Diff).toBe("");
  await s.read(
    "Diff",
    async () => {
      throw Error("bad patch");
    },
    () => {},
  );
  expect(s.pendingErrors()).toEqual([["Diff", "Error: bad patch"]]);
  s.dispose();
});

test("replacing reads keeps busy stable and closing ignores late write errors", async () => {
  const w = new Workbench({ root: "/tmp/session-release", name: "test", version: "" });
  const idle = w.busy();
  w.cancel("missing");
  expect(w.busy() === idle).toBe(true);
  let resolve!: () => void;
  const old = w.read(
    "Preview",
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
    () => {},
  );
  const busy = w.busy();
  const newer = w.read(
    "Preview",
    async () => true,
    () => {},
  );
  expect(w.busy() === busy).toBe(true);
  resolve();
  await Promise.all([old, newer]);
  let fail!: (e: Error) => void;
  const writing = w.write(
    "Save",
    () =>
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
  );
  w.dispose();
  fail(Error("late error"));
  await writing;
  expect(w.errors().Write).toBe(undefined);
  expect(w.writing()).toBe("");
  expect(pendingWrite(w.repo.root)).toBe(undefined);
  let ran = false;
  await w.write("stale", async () => {
    ran = true;
  });
  expect(ran).toBe(false);
});

test("one-pass groups keep staged and work paths together, with unassigned files last", () => {
  const w = new Workbench({ root: "/tmp/groups", name: "groups", version: "" });
  w.lists.set({
    ...w.lists(),
    lists: [...w.lists().lists, { id: "topic", title: "Topic" }],
    assignments: [
      ["both", "topic"],
      ["assigned", "topic"],
    ],
  });
  w.files.set([
    { path: "a", status: "M", source: "work" },
    { path: "both", status: "M", source: "index" },
    { path: "both", status: "M", source: "work" },
    { path: "assigned", status: "?", source: "untracked" },
    { path: "other", status: "?", source: "untracked" },
    { path: "conflict", status: "U", source: "conflict" },
  ]);
  expect(w.groups().map((group) => group.files.map((file) => file.path))).toEqual([
    ["conflict"],
    ["a"],
    ["both", "both", "assigned"],
    ["other"],
  ]);
  w.lists.set({ ...w.lists(), staging: true });
  expect(w.groups().map((group) => [group.title, group.files.map((file) => file.path)])).toEqual([
    ["Conflicts", ["conflict"]],
    ["Changes", ["a", "both"]],
    ["Untracked Files", ["assigned", "other"]],
  ]);
  expect(w.groups()[1].files[1].source).toBe("work");
  w.dispose();
});

test("an externally changed patch clears only the obsolete partial inclusion", async () => {
  const w = new Workbench({ root: "/tmp/phase22-partial", name: "test", version: "" });
  const file = { path: "a.txt", source: "work" as const, status: "M" };
  const patch =
    "diff --git a/a.txt b/a.txt\nindex 111..222 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n";
  const ids = new Set([0]);
  const selection = { preview: patch, context: 3, ids, total: 2 };
  w.setPart("work:a.txt", selection);
  w.setPart("work:b.txt", selection);
  const git = new Git(".");
  const calls: string[] = [];
  git.run = async (args) => {
    calls.push(args[0]);
    return patch.replace("+new", "+external");
  };
  w.write = async (_, apply) => {
    await apply(git);
  };
  await expect(w.applyPartial(file, patch, 3, ids, "Stage lines")).rejects.toThrow();
  expect(calls).toEqual(["diff"]);
  expect(w.checked().has("work:a.txt")).toBe(false);
  expect(w.parts().has("work:a.txt")).toBe(false);
  expect(w.parts().get("work:b.txt")).toBe(selection);
  w.dispose();
});

test("file history steps beyond the loaded page and follows renamed paths", async () => {
  const w = new Workbench({ root: "/tmp/file-navigation", name: "test", version: "" });
  const git = new Git(w.repo.root);
  git.run = async (args) => {
    const skip = Number(args.find((arg) => arg.startsWith("--skip="))?.slice(7));
    const size = Number(args.find((arg) => arg.startsWith("--max-count="))?.slice(12));
    return Array.from({ length: skip ? 1 : size }, (_, i) =>
      [
        String(skip + i),
        "",
        "Test",
        "test@example.invalid",
        "Test",
        "1",
        "2",
        "revision",
        "\n" + (skip ? "before" : "after"),
        "",
      ].join("\0"),
    ).join("");
  };
  let done = Promise.resolve();
  w.read = async (key, load, apply) => {
    if (key === "History") await (done = load(git).then(apply));
  };
  w.fileScope.set({ path: "after", revision: "HEAD" });
  w.loadHistory();
  await done;
  const last = w.history().at(-1)!;
  w.selected.set(last);
  w.stepVersion(1);
  await done;
  expect(w.selected()?.historicalPath).toBe("before");
  expect(w.target()?.sha).toBe(String(Number(last.sha) + 1));
  w.stepVersion(-1);
  expect(w.selected()?.sha).toBe(last.sha);
  w.dispose();
});

test("history restores by verified page hint and drops evicted SHA positions", async () => {
  const w = new Workbench({ root: "/tmp/history-offset", name: "test", version: "" });
  const git = new Git(w.repo.root);
  const offsets: number[] = [];
  let moved = false;
  git.run = async (args) => {
    const offset = Number(args.find((arg) => arg.startsWith("--skip="))?.slice(7));
    offsets.push(offset);
    const sha = (moved ? offset === 0 : offset === 1000) ? "wanted" : "unrelated";
    return [sha, "", "Test", "test@example.invalid", "Test", "1", "2", "revision", ""].join("\0");
  };
  let done = Promise.resolve();
  w.read = async (key, load, apply) => {
    if (key === "History") await (done = load(git).then(apply));
  };
  const visit = { query: { text: "" }, sha: "wanted", offset: 1000, tab: "Commit" };
  w.trail.record(visit);
  w.travel(false);
  await done;
  expect(offsets.join()).toBe("1000");
  expect(w.selected()?.sha).toBe("wanted");
  expect(w.start()).toBe(1000);
  moved = true;
  w.trail.record(visit);
  w.travel(false);
  expect(w.historyIndex("wanted")).toBe(-1);
  await done;
  expect(offsets.join()).toBe("1000,1000,0");
  expect(w.start()).toBe(0);
  expect(w.historyIndex("unrelated")).toBe(-1);
  expect(w.historyIndex("wanted")).toBe(0);
  w.dispose();
  expect(w.historyIndex("wanted")).toBe(-1);
});

test("detached editors cannot regain focus and a disposed session drops navigation data", async () => {
  const w = new Workbench({ root: "/tmp/closed", name: "closed", version: "" });
  let restored = false;
  const focus = () => {
    restored = true;
  };
  w.focusedControl = focus;
  w.rememberFocus();
  w.releaseFocus(focus);
  w.restoreFocus();
  expect(restored).toBe(false);
  w.temporaryTab.set("file");
  w.recentFiles.set(["file"]);
  w.favorites.set(["main"]);
  w.recentBranches.set(["main"]);
  w.workViews.set("work", { selected: new Set(["file"]) });
  w.filesTree = { closed: new Set(["folder"]) };
  w.closedGroups.set(new Set(["Tags"]));
  w.expandedFolders.set(new Set(["Local/feature"]));
  w.openLinked = () => {};
  w.closeActiveTab = () => {};
  w.resolvedFiles.set(new Set(["conflicted"]));
  const late = { path: "late", status: "M", source: "work" as const };
  w.revealChange.set(late);
  w.remotes.set(["origin"]);
  const change = w.favorite("feature");
  w.dispose();
  await change;
  w.dispose();
  w.openEditor("late");
  w.showFile(late);
  expect(w.canNavigate()).toBe(false);
  expect(w.active()).toBe(null);
  expect(w.editorPath()).toBe(null);
  expect(w.openLinked).toBe(undefined);
  expect(w.closeActiveTab).toBe(undefined);
  expect(w.resolvedFiles().size).toBe(0);
  expect(w.revealChange()).toBe(null);
  expect(w.remotes()).toEqual([]);
  expect(w.temporaryTab()).toBe("");
  expect(w.recentFiles()).toEqual([]);
  expect(w.favorites()).toEqual([]);
  expect(w.recentBranches()).toEqual([]);
  expect(w.workViews.size).toBe(0);
  expect(w.filesTree).toEqual({});
  expect(w.closedGroups().size).toBe(0);
  expect(w.expandedFolders().size).toBe(0);
});

test("local writes skip history and refs, failures and pending activation reconcile the repository", async () => {
  const w = new Workbench({ root: "/tmp/refresh-scope", name: "test", version: "" });
  const reads: string[] = [];
  w.read = async (key) => {
    reads.push(key);
  };
  await w.write("Stage", async () => {}, true, "changes");
  expect(reads).toEqual(["Changes"]);
  reads.length = 0;
  w.activationPending.set(true);
  await w.write("Save file", async () => {}, true, "changes");
  expect(w.notice()).toBe("");
  expect(w.operations()[0]?.state).toBe("Succeeded");
  expect(reads.filter((k) => k === "History").length).toBe(1);
  expect(w.activationPending()).toBe(false);
  reads.length = 0;
  await w.write(
    "Stage",
    async () => {
      throw Error("stale");
    },
    true,
    "changes",
  );
  expect(reads.includes("Branches")).toBe(true);
  w.dispose();
  reads.length = 0;
  w.refresh();
  expect(reads.length).toBe(0);
});

test("rapid previews skip intermediate loaders and dispose settles queued reads", async () => {
  const session = new Session({ root: "/tmp", name: "preview", version: "" });
  const started: number[] = [],
    shown: number[] = [];
  const read = (n: number) =>
    session.readPreview(
      "Diff",
      async () => {
        started.push(n);
        return n;
      },
      (n) => shown.push(n),
    );
  await Promise.all([read(1), read(2), read(3), read(4)]);
  expect(started).toEqual([1, 4]);
  expect(shown).toEqual([4]);
  const pending = read(5);
  session.dispose();
  await pending;
  expect(started).toEqual([1, 4]);
  expect(session.busy()).toEqual([]);
});

import { settings } from "../src/settings/store";
import type { Commit, Change } from "../src/git/parse";

test("selecting a commit opens a file only when enabled or explicitly restored", () => {
  const previous = settings();
  const w = new Workbench({ root: "/tmp/history-selection", name: "test", version: "" });
  const commit: Commit = {
    sha: "a".repeat(40),
    parents: [],
    title: "Example",
    author: "A",
    email: "a@example.invalid",
    committer: "A",
    authored: 1,
    time: 1,
  };
  const files: Change[] = [
    { path: "image.png", source: "commit", status: "M", binary: true },
    { path: "readme.md", source: "commit", status: "M" },
  ];
  const opened: (string | null)[] = [];
  // 只模拟提交详情读取和差异打开，保留真实的提交选择逻辑。
  w.read = async (key, _load, apply) => {
    if (key === "Details") apply({ body: "", files } as never);
  };
  w.showFile = (file) => {
    opened.push(file?.path ?? null);
  };
  try {
    w.selected.set(commit);
    settings.set({ ...previous, git: { ...previous.git, openCommitDiff: false } });
    w.showTab("Commit");
    expect(w.detail().files).toEqual(files);
    expect(opened).toEqual([null, null]);

    opened.length = 0;
    settings.set({ ...previous, git: { ...previous.git, openCommitDiff: true } });
    w.showTab("Commit");
    expect(opened).toEqual([null, "readme.md"]);

    opened.length = 0;
    settings.set({ ...previous, git: { ...previous.git, openCommitDiff: false } });
    w.selected.set({ ...commit, historicalPath: "image.png" });
    w.showTab("Commit");
    expect(opened).toEqual([null, "image.png"]);
  } finally {
    settings.set(previous);
    w.dispose();
  }
});

test("history reset preserves the current panel and leaves an emptied Commit view", () => {
  const w = new Workbench({ root: "/tmp/panel-reset", name: "test", version: "" });
  w.read = async () => {};
  w.tab.set("Branches");
  w.resetNavigation();
  expect(w.tab()).toBe("Branches");
  w.showTab("Commit");
  expect(w.tab()).toBe("Commit");
  w.resetNavigation();
  expect(w.tab()).toBe("Branches");
  w.tab.set("Files");
  w.resetNavigation();
  expect(w.tab()).toBe("Files");
  w.dispose();
});

test("focused history refresh keeps the Commit panel and reloads its details", () => {
  const w = new Workbench({ root: "/tmp/focus-commit", name: "test", version: "" });
  const commit: Commit = {
    sha: "b".repeat(40),
    parents: [],
    title: "Updated commit",
    author: "A",
    email: "a@example.invalid",
    committer: "A",
    authored: 1,
    time: 1,
  };
  const reads: string[] = [];
  w.read = async (key, _load, apply) => {
    reads.push(key);
    if (key === "History")
      apply({ offset: 0, page: { rows: [commit], more: false }, target: commit } as never);
    if (key === "Details") apply({ body: "", files: [] } as never);
  };
  w.showTab("Commit");
  reads.length = 0;
  w.focusAfterWrite("HEAD");
  w.refresh();
  expect(w.tab()).toBe("Commit");
  expect(w.selected()?.sha).toBe(commit.sha);
  expect(reads.includes("Details")).toBe(true);
  w.dispose();
});

test("previous branch never skips a missing or occupied destination", () => {
  const w = new Workbench({ root: "/tmp/previous-branch", name: "test", version: "" });
  const main = {
    kind: "Local" as const,
    current: true,
    full: "refs/heads/main",
    name: "main",
    sha: "a",
    upstream: "",
    tracking: "",
    time: 0,
  };
  const topic = { ...main, current: false, full: "refs/heads/topic", name: "topic", sha: "b" };
  w.refs.set([main, topic]);
  w.recentBranches.set([main.full]);
  expect(w.previousBranch()).toBe(undefined);
  w.recentBranches.set([main.full, "refs/heads/missing", topic.full]);
  expect(w.previousBranch()).toBe(undefined);
  w.recentBranches.set([main.full, topic.full]);
  expect(w.previousBranch()?.name).toBe("topic");
  w.refs.set([main, { ...topic, worktree: "/tmp/other" }]);
  expect(w.previousBranch()).toBe(undefined);
  w.dispose();
});
