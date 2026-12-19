import { expect, open, test } from "nsh/test";

test("Git, SDK Tabs and clipboard", async () => {
  const app = await open("./App.tsx");
  await app.waitUntil(() => app.texts().some(t => t.includes("PASS") || t.includes("FAIL")), {timeout: 60000});
  const report = app.texts().join("\n");
  if (report.includes("FAIL")) throw Error(report);
  await app.press("Copy");
  await app.waitUntil(() => app.texts().includes("Animated"));
  await app.press("Copy sample");
  expect(app.clipboard()).toBe("GitUI 复制");
  await app.drag("Selectable text 1234567890", "第二段文字 ABCDEFGHIJ");
  await app.wait(100);
  const range = app.texts().find(t => t.startsWith("Range "))?.slice(6);
  if (!range?.includes("第二") || !range.includes("890")) throw Error("range missing");
  await app.keyboard.press("mod+c");
  const selected = app.clipboard();
  if (selected !== range) throw Error("selection missing");
});
