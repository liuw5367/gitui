import { test, expect } from "nsh/test";
import { formatDate } from "./src/settings/format";
import { system, validateTools } from "./src/settings/tools";
import { newer, releaseInfo } from "./src/settings/release";

test("settings distinguish stable semantic versions",()=>{
  expect(newer("v1.10.0","1.9.9")).toBe(true);
  expect(newer("1.0.0","1.0.0")).toBe(false);
  expect(newer("0.99.0","1.0.0")).toBe(false);
  expect(()=>newer("v2.0.0-beta")).toThrow();
});
test("tool paths exclude relative commands, lists and incorrect basenames",()=>{
  validateTools({...system,node:"/tmp/tool path/node"});
  for(const git of ["../git","/bin/sh","/dir:/bin/git","/a/../git"]) expect(()=>validateTools({...system,git})).toThrow();
});
test("absolute and relative formats use the selected timestamp",()=>{
  const instant=new Date(2024,0,2,3,4,5).getTime()/1000;
  expect(formatDate(instant,false,"Absolute")).toBe("2024-01-02 03:04:05");
  expect(formatDate(instant,true,"Absolute")).toBe("2024-01-02 03:04:05");
  expect(formatDate(instant,false,"Compact")).toBe("01/02 03:04");
  expect(formatDate(instant,false,"Relative",instant*1000+7200000)).toBe("2h ago");
});

test("offer only published matching archives on newer stable releases",()=>{
  const assets=[{name:"GitUI-macos-arm64.zip",state:"uploaded"}];
  expect(releaseInfo({tag_name:"v2.0.0",assets}).download).toBe(true);
  expect(releaseInfo({tag_name:"v2.0.0",assets:[]}).download).toBe(false);
  expect(releaseInfo({tag_name:"v1.0.0",assets}).download).toBe(false);
  expect(()=>releaseInfo({tag_name:"../../other",assets})).toThrow();
  expect(()=>releaseInfo({tag_name:"v2.0.0",prerelease:true,assets})).toThrow();
  expect(()=>releaseInfo({message:"Not Found"})).toThrow();
});
