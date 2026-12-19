import { test, expect } from "nsh/test";
import { Session } from "./src/repository/session";

test("stale reads cannot update another session", async () => {
  const s = new Session({root: "/tmp", name: "test", version: ""});
  const result: string[] = [];
  let finish!: (s: string) => void;
  const old = s.read("history", () => new Promise<string>(r => { finish = r; }), value => result.push(value));
  await s.read("history", async () => "new", value => result.push(value));
  finish("old");
  await old;
  s.dispose();
  await s.read("history", async () => "closed", value => result.push(value));
  expect(result.join()).toBe("new");
  expect(s.busy().length).toBe(0);
});
