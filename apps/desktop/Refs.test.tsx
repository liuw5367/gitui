import { test, expect } from "nsh/test";
import type { Ref } from "./src/git/refs";
import { refRows } from "./src/repository/refTree";

function local(name:string):Ref {
  return {name,full:"refs/heads/"+name,sha:"abc",current:false,kind:"Local",upstream:"",tracking:""};
}
test("reference tree sorts folders first at every level and retains full names",()=>{
  const refs=["z","feat/z","fix/a","feat/b/c","feat/a","a"].map(local);
  const rows=refRows(refs,new Set(),"Local",false);
  expect(rows.map(r=>r.depth+":"+r.name).join()).toBe("0:feat,1:b,2:c,1:a,1:z,0:fix,1:a,0:a,0:z");
  expect(rows[3].ref?.full).toBe("refs/heads/feat/a");
  expect(rows[6].ref?.full).toBe("refs/heads/fix/a");
});
test("search reveals matches without changing per-group folder state",()=>{
  const refs=[local("feat/a")],closed=new Set(["Local/feat"]);
  expect(refRows(refs,closed,"Local",false).length).toBe(1);
  expect(refRows(refs,closed,"Local",true).length).toBe(2);
  expect(refRows(refs,closed,"Favorites",false).length).toBe(2);
  expect(refRows(refs,closed,"Local",false).length).toBe(1);
});
