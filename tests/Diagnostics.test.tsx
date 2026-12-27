import { test, expect } from "nsh/test";
import { entry, journal } from "../src/diagnostics";

test("diagnostics persist categories without parameters, paths or raw errors", () => {
  const line = entry("git.exit", {
    operation: "push",
    code: 128,
    ms: 400,
    error: "Authentication failed https://secret@remote /private/path",
  });
  const parsed = JSON.parse(line);
  expect(parsed.reason).toBe("authentication");
  expect(parsed.operation).toBe("push");
  expect(parsed.code).toBe(128);
  expect(line.includes("secret")).toBe(false);
  expect(line.includes("private")).toBe(false);
  expect(
    JSON.parse(entry("read.failed", { operation: "sensitive name", error: "os error 2)" }))
      .operation,
  ).toBe("other");
  expect(JSON.parse(entry("read.slow", { task: "History", ms: 1300 })).task).toBe("History");
  const slow = entry("read.slow", { task: "/private/secret", ms: 1300 });
  expect(slow.includes("secret")).toBe(false);
  expect(JSON.parse(slow).task).toBe("other");
  expect(JSON.parse(entry("startup")).version.length > 0).toBe(true);
});

test("slow or failed storage keeps the last 500 events in order and retries", async () => {
  let writes = 0,
    saved = "";
  const record = journal(async (data) => {
    writes++;
    if (writes === 1) throw Error("denied");
    saved = data;
  });
  await record("old\n");
  for (let i = 0; i < 502; i++) void record(i + "\n");
  await record("end\n");
  const rows = saved.trim().split("\n");
  expect(rows.length).toBe(500);
  expect(rows[0]).toBe("3");
  expect(rows[499]).toBe("end");
  expect(writes).toBe(3);
});

import { errorHint, reason } from "../src/git/errors";
test("Git-specific errors take precedence and unknown failures retain only their original text", () => {
  for (const [message, expected] of [
    ["Permission denied (publickey).", "ssh"],
    ["fatal: could not read Password for remote", "authentication"],
    ["credential helper 'Git authentication dialog' told us to quit", "cancelled"],
    ["fatal: Unable to create .git/index.lock: File exists", "lock"],
    ["failed to connect to host", "network"],
    ["has no upstream branch", "upstream"],
    ["[rejected] main -> main (non-fast-forward)", "rejected"],
    ["untracked files would be overwritten by checkout", "overwrite"],
    ["pre-receive hook declined", "remoteHook"],
    ["husky - pre-commit: node: not found", "hookPath"],
    ["commit-msg: hook failed", "hook"],
    ["Host key verification failed.", "hostKey"],
    ["agent refused operation. Permission denied (publickey).", "agent"],
    ["SSL certificate problem", "certificate"],
    ["git: command not found", "gitMissing"],
    ["Switch completed. Check stash abcd1234 before retrying. conflicts in index", "restoreStash"],
    ["Push stopped. Verify remote status.", "stopped"],
    ["Fetch stopped. Check remote-tracking branches before retrying.", "stopped"],
    ["Permission denied", "permission"],
    ["unmerged files", "conflict"],
    ["ETIMEDOUT", "timeout"],
  ]) {
    expect(reason(message)).toBe(expected);
    expect(errorHint(message, true).length > 0).toBe(true);
    expect(errorHint(message, false).length > 0).toBe(true);
  }
  expect(errorHint("custom failure", false)).toBe("");
});
