import { changes } from "./changes";
import { checkRestore } from "./branches";
import { GitFailure, type Git } from "./executor";
import { paths } from "./write";

export interface Pending {
  kind:"Merge"|"Rebase";
  target:string;
  head:string;
}

export async function pending(git:Git):Promise<Pending|null> {
  for (const kind of ["Merge","Rebase"] as const) {
    try {
      const target = (await git.run(["rev-parse","--verify","--quiet",kind.toUpperCase()+"_HEAD"])).trim();
      const head = (await git.run(["rev-parse","HEAD"])).trim();
      return {kind,target,head};
    } catch (e) {
      if (!(e instanceof GitFailure) || e.code!==1) throw e;
    }
  }
  return null;
}

export type Resolution = "Continue" | "Abort" | "Mark resolved";

export async function recover(git:Git,state:Pending,action:Resolution,path?:string) {
  const now = await pending(git);
  if (!now || now.kind!==state.kind || now.target!==state.target || now.head!==state.head)
    throw Error("Operation changed. Refresh before continuing.");
  const conflicts=(await changes(git)).filter(f=>f.source==="conflict");
  if (action==="Mark resolved") {
    const file=conflicts.find(f=>f.path===path);
    if (!file) throw Error("Conflict changed. Refresh and retry.");
    const names=paths([file]);
    await git.run(["diff","--check","--",...names]);
    await git.run(["add","--",...names]);
    return;
  }
  if (action==="Continue" && conflicts.length) throw Error("Resolve all conflicts first.");
  await git.run([now.kind.toLowerCase(),action==="Abort"?"--abort":"--continue"],{timeout:120000});
  await checkRestore(git);
}
