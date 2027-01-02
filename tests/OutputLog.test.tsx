import { test, expect, open } from "nsh/test";
import {
  commandParts,
  formatCommand,
  logOperationLimit,
  operationCopy,
  operationError,
  outputSize,
  retainOperations,
  type OperationLog,
} from "../src/git/commandLog";
import { formatDuration, formatTimestamp } from "../src/settings/format";
import { Workbench } from "../src/repository/workbench";

test("console filter matches command output and restores the operation after editing", async () => {
  const app = await open("./OutputLogPreview.tsx", { platform: "macos", width: 850, height: 420 });
  await app.type("Filter Git Console", "missing operation");
  await app.waitFor("No matching operations");
  await app.keyboard.press("mod+a");
  await app.type("Filter Git Console", "conflict");
  await app.waitFor("Copy command");
  expect(app.count("No matching operations")).toBe(0);
});

test("console operation header responds at its edge and command copy does not fold it", async () => {
  const app = await open("./OutputLogPreview.tsx", { platform: "macos", width: 850, height: 420 });
  await app.waitFor("Copy command");
  expect(app.texts()).toContain("Exit 1");
  await app.press("Copy command");
  expect(app.clipboard()).toBe("git merge topic");
  await app.press("Collapse operation", { position: { x: 300, y: 1 } });
  await app.waitFor("Expand operation");
  expect(app.count("Copy command")).toBe(0);
  await app.press("Expand operation", { position: { x: 300, y: 1 } });
  await app.waitFor("Copy command");
});

test("commands quote arguments, redact URL credentials and classify parts", () => {
  const command = formatCommand([
    "remote",
    "set-url",
    "origin",
    "https://user:token@example.invalid/repo.git",
  ]);
  expect(command).toBe("git remote set-url origin 'https://***@example.invalid/repo.git'");
  const parts = commandParts(command);
  expect(
    parts.filter((part) => part.kind !== "space").map((part) => [part.kind, part.text]),
  ).toEqual([
    ["binary", "git"],
    ["subcommand", "remote"],
    ["value", "set-url"],
    ["value", "origin"],
    ["string", "'https://***@example.invalid/repo.git'"],
  ]);
  expect(
    commandParts("git -C /repo commit -m 'it'\\''s ok' --only -- a b")
      .filter((part) => part.kind === "string")
      .map((part) => part.text),
  ).toEqual(["'it'\\''s ok'"]);
  expect(
    commandParts("git -C /repo commit -F - -- --only a")
      .filter((part) => part.kind !== "space")
      .map((part) => part.kind),
  ).toEqual([
    "binary",
    "option",
    "value",
    "subcommand",
    "option",
    "value",
    "separator",
    "value",
    "value",
  ]);
});

test("operation log keeps newest operations within count and output budget", () => {
  const make = (id: number, size: number): OperationLog => ({
    id,
    at: id,
    label: "Stage",
    state: "Succeeded",
    commands: [{ id: 1, at: id, command: "git status", stdout: "x".repeat(size) }],
  });
  const newestFirst = [make(3, 10), make(2, 10), make(1, 10)];
  expect(retainOperations(newestFirst).map((op) => op.id)).toEqual([3, 2, 1]);
  expect(outputSize(newestFirst[0])).toBe(10);
  const many = Array.from({ length: logOperationLimit + 5 }, (_, i) => make(i, 1));
  expect(retainOperations(many).length).toBe(logOperationLimit);
  const large = Array.from({ length: 4 }, (_, i) => make(i, 8 * 1024 * 1024));
  expect(retainOperations(large).map((op) => op.id)).toEqual([0, 1]);
  expect(retainOperations([make(0, 32 * 1024 * 1024)]).map((op) => op.id)).toEqual([0]);
});

test("timestamps always include the full date and durations use readable units", () => {
  const at = new Date(2024, 0, 2, 3, 4, 5).getTime();
  expect(formatTimestamp(at)).toBe("2024-01-02 03:04:05");
  expect(formatDuration(420)).toBe("420 ms");
  expect(formatDuration(1250)).toBe("1.3 s");
});

test("only write operations enter the output log and reads stay out", async () => {
  const w = new Workbench({ root: "/tmp/output-log", name: "test", version: "git version 2" });
  w.refresh = () => {};
  await w.read(
    "History",
    async () => "ok",
    () => {},
  );
  expect(w.operations().length).toBe(0);
  await w.write("Stage", async () => {});
  expect(w.operations().map((op) => [op.label, op.state, op.commands.length])).toEqual([
    ["Stage", "Succeeded", 0],
  ]);
  await w.write("Commit", async () => {
    throw Error("rejected");
  });
  expect(w.operations().map((op) => [op.label, op.state, op.error])).toEqual([
    ["Commit", "Failed", "Error: rejected"],
    ["Stage", "Succeeded", undefined],
  ]);
  expect(w.failedLog()?.id).toBe(2);
  expect(w.failedLog()?.duration !== undefined).toBe(true);
  w.acknowledgeErrors();
  expect(w.failedLog()).toBe(undefined);
  w.dispose();
  expect(w.operations().length).toBe(0);
});

test("operation copy includes timestamp, command, exit status and full output", () => {
  const op: OperationLog = {
    id: 1,
    at: 0,
    label: "Pull",
    state: "Succeeded",
    commands: [
      {
        id: 1,
        at: 0,
        command: "git pull --no-rebase --no-edit -- origin main",
        ms: 86,
        code: 0,
        stdout: "Already up to date.\n",
        stderr: "From github.com:user/repo\n",
      },
    ],
  };
  expect(operationCopy(op, "2026-12-24 16:21:05")).toBe(
    [
      "2026-12-24 16:21:05 Pull · succeeded",
      "$ git pull --no-rebase --no-edit -- origin main",
      "86 ms · exit 0",
      "stdout:",
      "Already up to date.",
      "stderr:",
      "From github.com:user/repo",
    ].join("\n"),
  );
  expect(operationError({ ...op, state: "Failed", error: "Error: rejected" })).toBe(
    "Error: rejected",
  );
  expect(
    operationError({
      ...op,
      state: "Failed",
      error: "Error: rejected",
      commands: [{ ...op.commands[0], stderr: "rejected\n" }],
    }),
  ).toBe("");
});

import { windowsPromptHelper } from "../src/git/windowsPrompt";
import { cleanRemoteMessage, promptHelper, remoteOperation } from "../src/git/askPass";

test("remote commands alone can prompt and cancellation hides the helper code", () => {
  expect(["fetch", "pull", "push", "submodule", "ls-remote"].every(remoteOperation)).toBe(true);
  expect(cleanRemoteMessage("fatal: https://user:secret@example.invalid/repo")).toBe(
    "fatal: https://***@example.invalid/repo",
  );
  expect(["log", "diff", "commit", "config", "status"].some(remoteOperation)).toBe(false);
  for (const helper of [promptHelper, windowsPromptHelper]) {
    expect(cleanRemoteMessage("credential helper '" + helper + "' told us to quit")).toBe(
      "credential helper 'Git authentication dialog' told us to quit",
    );
  }
});
