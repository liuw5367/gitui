import { hasStaged, withStash } from "./stash";
import type { Git } from "./executor";
import { checkRestore } from "./recovery";
import { verify, type Base } from "./branches";

export type SyncAction = "Fetch" | "Fetch all" | "Fetch & prune" | "Pull" | "Pull with rebase" | "Push" | "Publish" | "Force push";
export interface SyncRequest extends Base {
  action:SyncAction;
  lease?:string;
  remote:string; autoStash?:boolean;
}

export async function remotes(git:Git) {
  return (await git.run(["remote"])).split("\n").filter(name=>name && !name.startsWith("-") && !name.includes("\uFFFD"));
}

export async function pushTag(git:Git,name:string,remote:string) {
  if (!(await remotes(git)).includes(remote)) throw Error("Remote changed. Refresh and retry.");
  const ref="refs/tags/"+name;
  await git.run(["push","--no-follow-tags","--recurse-submodules=no","--",remote,ref+":"+ref],{timeout:120000});
}

export async function sync(git:Git,req:SyncRequest):Promise<string|void> {
  const now = await verify(git,req);
  const {action,remote} = req;
  const available = await remotes(git);
  if (action!=="Fetch all" && !available.includes(remote)) throw Error("Remote changed. Refresh and retry.");
  const network = {timeout:120000};
  if (action==="Fetch all") return git.run(["fetch","--all","--no-prune","--no-prune-tags"],network);
  if (action==="Fetch" || action==="Fetch & prune")
    return git.run(["fetch",action==="Fetch"?"--no-prune":"--prune","--no-prune-tags","--",remote],network);
  const current = now.refs.find(r=>r.current);
  if (action==="Publish") {
    if (!current || current.trackingRef || current.remote) throw Error("Expected a local branch without upstream");
    return git.run(["push","--no-follow-tags","--recurse-submodules=no","--set-upstream","--",
      remote,current.full+":"+current.full],network);
  }
  if (!current || current.remote!==remote || !current.destination?.startsWith("refs/heads/") ||
      current.destination!==req.ref?.destination) throw Error("Upstream changed. Review and retry.");
  if (action==="Force push") {
    // 明确绑定用户确认过的远端提交。后台 fetch 不能悄悄改变租约，也不回退到 --force。
    const expected=now.refs.find(r=>r.full===current.trackingRef && r.kind==="Remotes");
    if (!req.lease || expected?.sha!==req.lease || current.trackingRef!==req.ref?.trackingRef)
      throw Error("Remote tracking reference changed. Fetch and review.");
    return git.run(["push","--no-follow-tags","--recurse-submodules=no",
      "--force-with-lease="+current.destination+":"+req.lease,"--",remote,req.sha+":"+current.destination],network);
  }
  if (action==="Push") return git.run(["push","--no-follow-tags","--recurse-submodules=no","--",
    remote,req.sha+":"+current.destination],network);
  if (action==="Pull" || action==="Pull with rebase") {
    if (req.autoStash && await hasStaged(git)) return withStash(git,action,()=>sync(git,{...req,autoStash:false}));
    await git.run(["pull",action==="Pull"?"--no-rebase":"--rebase","--no-edit",
      req.autoStash?"--autostash":"--no-autostash","--",remote,current.destination],network);
    return checkRestore(git);
  }
  throw Error("Invalid synchronization request");
}

// 固定比较弹窗打开时的对象，不在预览期间更新远端引用或租约。
export async function previewSync(git:Git,local:string,remote?:string) {
  const subjects=async (range:string)=>(await git.run(["log","--no-show-signature","-5","--format=%H %s",range,"--"]))
    .trimEnd().split("\n").filter(Boolean).map(line=>line.slice(0,8)+line.slice(line.indexOf(" ")));
  const counts=remote?(await git.run(["rev-list","--left-right","--count",local+"..."+remote,"--"])).trim().split("\t"):["",""];
  const outgoing=await subjects(remote?remote+".."+local:local);
  const incoming=remote?await subjects(local+".."+remote):[];
  return {counts,outgoing,incoming};
}
