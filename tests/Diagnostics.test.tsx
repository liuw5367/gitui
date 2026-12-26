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
