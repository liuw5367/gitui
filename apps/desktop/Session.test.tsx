import { test, expect } from "nsh/test";
import { Workbench, pendingWrite } from "./src/repository/workbench";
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

test("closing drops page data but lets an in-flight write finish once", async () => {
  const w=new Workbench({root:"/tmp/isolated", name:"test",version:""});
  w.files.set([{path:"example",source:"work",status:"M"}]);
  w.preview.set({patch:"large preview"});
  let release!:()=>void;
  const writing=w.write("Save",async()=>new Promise<void>(resolve=>{release=resolve;}));
  w.dispose();
  expect(w.files().length).toBe(0);
  expect(w.preview().patch).toBe(undefined);
  const lock=pendingWrite(w.repo.root);
  expect(!!lock).toBe(true);
  release();
  await Promise.all([writing,lock]);
  expect(!!pendingWrite(w.repo.root)).toBe(false);
});
