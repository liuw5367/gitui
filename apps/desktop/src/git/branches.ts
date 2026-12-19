import { changes } from "./changes";
import type { Git } from "./executor";
import { references, type Ref } from "./refs";

export interface Base { head:string; sha:string; ref?:Ref }
export type Target = Ref | {kind:"Commit";name:string;sha:string;current:false};
export type Action = "Switch" | "Track" | "Create" | "Rename" | "Delete" | "Detach" | "Merge" | "Rebase";
export interface Request extends Base { action:Action; target:Target }

export async function verify(git:Git, request:Base) {
  const now = await references(git);
  const branch = now.refs.find(r => r.current);
  if (now.head!==request.head || (now.sha ?? "")!==request.sha || branch?.full!==request.ref?.full)
    throw Error("Current branch changed. Review and retry.");
  return now;
}

export async function branchAction(git:Git, request:Request, name:string, autoStash=false) {
  const now = await verify(git,request);
  const {target,action} = request;
  if (target.kind!=="Commit" && !now.refs.some(r => r.full===target.full && r.sha===target.sha))
    throw Error("Target moved. Refresh and retry.");
  if (action==="Merge" || action==="Rebase") {
    if (!request.ref || target.current) throw Error("Choose another branch and attach HEAD first");
    const strategy = autoStash?"--autostash":"--no-autostash";
    await git.run(action==="Merge" ? ["merge","--no-edit",strategy,"--",target.sha] :
      ["rebase",strategy,target.sha],{timeout:120000});
    await checkRestore(git);
    return;
  }
  if (action==="Detach" && (target.kind==="Commit" || target.kind==="Tags"))
    return git.run(["switch","--detach","--",target.sha]);
  if (action==="Create") {
    await checkName(git,name);
    return git.run(["switch","-c",name,"--",target.sha]);
  }
  if (action==="Rename" && target.kind==="Local") {
    await checkName(git,name);
    return git.run(["branch","-m","--",target.name,name]);
  }
  if (action==="Delete" && target.kind==="Local" && !target.current)
    return git.run(["branch","-d","--",target.name]);
  if (action==="Switch" && target.kind==="Local")
    return git.run(["switch","--no-guess","--",target.name]);
  if (action==="Track" && target.kind==="Remotes") {
    await checkName(git,name);
    return git.run(["switch","--track","-c",name,"--",target.full]);
  }
  throw Error("Invalid branch action");
}

async function checkName(git:Git,name:string) {
  if (!name || name.startsWith("-") || name==="HEAD" || name.includes("\uFFFD"))
    throw Error("Invalid branch name");
  await git.run(["check-ref-format","refs/heads/"+name]);
}

// Git 的自动 stash 恢复冲突时主操作仍可能返回 0，需要再检查工作树。
export async function checkRestore(git:Git) {
  if ((await changes(git)).some(f=>f.source==="conflict"))
    throw Error("Integration finished with conflicts. Review files and stash before continuing.");
}
