import { test, expect } from "nsh/test";
import type { Ref } from "../src/git/refs";
import { refRows } from "../src/repository/refTree";

function local(name: string, time = 0): Ref {
  return {
    name,
    full: "refs/heads/" + name,
    sha: "abc",
    current: false,
    kind: "Local",
    upstream: "",
    tracking: "",
    time,
  };
}
function tag(name: string, time: number): Ref {
  return { ...local(name, time), full: "refs/tags/" + name, kind: "Tags" };
}
test("reference tree sorts folders first at every level and retains full names", () => {
  const refs = ["z", "feat/z", "fix/a", "feat/b/c", "feat/a", "a"].map(local);
  const rows = refRows(refs, new Set(["Local/feat", "Local/feat/b", "Local/fix"]), "Local", false);
  expect(rows.map((r) => r.depth + ":" + r.name).join()).toBe(
    "0:feat,1:b,2:c,1:a,1:z,0:fix,1:a,0:a,0:z",
  );
  expect(rows[3].ref?.full).toBe("refs/heads/feat/a");
  expect(rows[6].ref?.full).toBe("refs/heads/fix/a");
});
test("search reveals matches without changing per-group folder state", () => {
  const refs = [local("feat/a")],
    expanded = new Set(["Favorites/feat"]);
  expect(refRows(refs, expanded, "Local", false).length).toBe(1);
  expect(refRows(refs, expanded, "Local", true).length).toBe(2);
  expect(refRows(refs, expanded, "Favorites", false).length).toBe(2);
  expect(refRows(refs, expanded, "Local", false).length).toBe(1);
});
test("tags sort by creation time newest first and keep folders ahead of leaves", () => {
  const refs = [
    tag("v1.0", 100),
    tag("archive/old", 50),
    tag("v2.0", 300),
    tag("archive/new", 200),
  ];
  const rows = refRows(refs, new Set(["Tags/archive"]), "Tags", false);
  expect(rows.map((r) => r.depth + ":" + r.name).join()).toBe(
    "0:archive,1:new,1:old,0:v2.0,0:v1.0",
  );
  expect(rows[1].ref?.full).toBe("refs/tags/archive/new");
});

import { groupBadges, visibleBadges } from "../src/ui/RefBadges";

test("history reserves space for a tag alongside the current branch", () => {
  const head = { ...local("main"), current: true };
  const tag: Ref = { ...local("v1"), full: "refs/tags/v1", kind: "Tags" };
  const items = groupBadges([local("topic"), tag, head]).get(head.sha)!;
  for (const wide of [true, false])
    expect(
      visibleBadges(items, wide)
        .map((r) => r.full)
        .join(),
    ).toBe("refs/heads/main,refs/tags/v1");
  expect(items.length).toBe(3);
  expect(visibleBadges([tag], false)[0].kind).toBe("Tags");
});

test("distinct branches use available colors across commits before reusing one", () => {
  const refs = ["feat/a", "feat/b", "fix/ui", "main"].map((name) => ({
    ...local(name),
    sha: name,
  }));
  const badges = groupBadges(refs);
  expect(new Set(refs.map((ref) => badges.get(ref.sha)![0].slot)).size).toBe(4);
});

test("remote prefixes are hidden without changing the full branch identity", () => {
  const ref: Ref = {
    ...local("team/origin/feature/ui"),
    full: "refs/remotes/team/origin/feature/ui",
    kind: "Remotes",
  };
  const group = "Remotes/team/origin";
  expect(
    refRows([ref], new Set(), group, false, "team/origin/".length).map((row) => row.name),
  ).toEqual(["feature"]);
  expect(
    refRows([ref], new Set([group + "/feature"]), group, false, "team/origin/".length)[1].ref?.full,
  ).toBe(ref.full);
});

test("history merges a local branch only with its upstream on the same commit", () => {
  const remote: Ref = {
    ...local("origin/main"),
    full: "refs/remotes/origin/main",
    kind: "Remotes",
  };
  const tracked = { ...local("main"), trackingRef: remote.full };
  const unrelated = { ...remote, name: "backup/main", full: "refs/remotes/backup/main" };
  const items = groupBadges([tracked, remote, unrelated]).get(tracked.sha)!;
  expect(items.map((item) => item.full)).toEqual([tracked.full, unrelated.full]);
  expect(items[0].mergedRemote).toBe(remote.full);
  for (const wide of [true, false])
    expect(visibleBadges(groupBadges([tracked, remote]).get(tracked.sha)!, wide).length).toBe(1);
  expect(groupBadges([tracked, { ...remote, sha: "old" }]).get(tracked.sha)![0].mergedRemote).toBe(
    undefined,
  );
  expect(groupBadges([local("main"), remote]).get(remote.sha)!.length).toBe(2);
});

import { badgeName } from "../src/ui/RefBadges";
test("compact reference labels keep the distinctive suffix", () => {
  expect(badgeName(local("feature/auth"), true)).toBe("auth");
  expect(badgeName(local("release-2026-1234"), true)).toBe("r…1234");
  expect(badgeName(local("topic"), false)).toBe("topic");
});

import { options } from "../src/repository/BranchMenu";
test("reference actions respect linked worktrees, active branches, and busy state", () => {
  const linked = options({ ...local("topic"), worktree: "/other" }, []).flat();
  expect(linked.filter((item) => item.disabled).map((item) => item.id)).toEqual([
    "Switch",
    "Push ref",
    "Delete",
  ]);
  expect(linked.at(-1)?.destructive).toBe(true);
  expect(
    options({ ...local("main"), current: true }, [])
      .flat()
      .map((item) => item.id),
  ).toEqual(["Create", "Push ref", "Rename"]);
  expect(
    options(tag("v1", 1), ["origin"], true)
      .flat()
      .every((item) => item.disabled),
  ).toBe(true);
});

import { GitFailure, type Git } from "../src/git/executor";
import { syncRef } from "../src/git/sync";
import type { Request } from "../src/git/branches";

function syncGit(target: Ref) {
  const calls: string[][] = [];
  const row = [
    target.full,
    target.oid ?? target.sha,
    "",
    target.current ? "*" : "",
    target.upstream,
    "",
    "",
    "commit",
    "",
    target.remote ?? "",
    target.destination ?? "",
    target.trackingRef ?? "",
    "1",
    "",
  ].join("\0");
  const git = {
    async run(args: string[]) {
      calls.push(args);
      if (args[0] === "rev-parse") throw new GitFailure("rev-parse", 1, "");
      if (args[0] === "for-each-ref") return row + "\n";
      if (args[0] === "remote") return "origin\n";
      if (args[0] === "check-ref-format" || args[0] === "push") return "";
      throw Error("Unexpected Git command: " + args.join(" "));
    },
  } as unknown as Git;
  return { git, calls };
}

test("pushing an untracked local branch sets upstream only for the same remote branch name", async () => {
  const branch: Ref = {
    ...local("topic"),
    sha: "a".repeat(40),
    oid: "a".repeat(40),
    current: true,
  };
  const req: Request = {
    action: "Push ref",
    target: branch,
    head: branch.name,
    sha: branch.sha,
    ref: branch,
  };
  const direct = syncGit(branch);
  await syncRef(direct.git, req, { remote: "origin", ref: branch.full });
  const push = direct.calls.find((args) => args[0] === "push")!;
  expect(push.includes("--set-upstream")).toBe(true);
  expect(push.slice(-3).join(" ")).toBe("-- origin refs/heads/topic:refs/heads/topic");

  const renamed = syncGit(branch);
  let rejected = false;
  try {
    await syncRef(renamed.git, req, { remote: "origin", ref: "refs/heads/other" });
  } catch {
    rejected = true;
  }
  expect(rejected).toBe(true);
  expect(renamed.calls.some((args) => args[0] === "push")).toBe(false);

  const tracked: Ref = {
    ...branch,
    remote: "origin",
    destination: branch.full,
    trackingRef: "refs/remotes/origin/topic",
    upstream: "origin/topic",
  };
  const existing = syncGit(tracked);
  await syncRef(
    existing.git,
    { ...req, target: tracked, ref: tracked },
    { remote: "origin", ref: tracked.destination! },
  );
  const kept = existing.calls.find((args) => args[0] === "push")!;
  expect(kept.includes("--set-upstream")).toBe(false);
  expect(kept.at(-1)).toBe(tracked.sha + ":" + tracked.destination);
});
