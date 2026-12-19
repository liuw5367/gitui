import type { Git } from "./executor";
import { verify, type Base } from "./branches";

export type SyncAction = "Fetch" | "Fetch all" | "Fetch & prune" | "Pull" | "Pull with rebase" | "Push" | "Publish";
export interface SyncRequest extends Base {
  action:SyncAction;
  remote:string; autoStash?:boolean;
}

export async function remotes(git:Git) {
  return (await git.run(["remote"])).split("\n").filter(name=>name && !name.startsWith("-") && !name.includes("\uFFFD"));
}

export async function sync(git:Git,req:SyncRequest) {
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
  if (action==="Push") return git.run(["push","--no-follow-tags","--recurse-submodules=no","--",
    remote,req.sha+":"+current.destination],network);
  if (action==="Pull" || action==="Pull with rebase") {
    return git.run(["pull",action==="Pull"?"--no-rebase":"--rebase","--no-edit",
      req.autoStash?"--autostash":"--no-autostash","--",remote,current.destination],network);
  }
  throw Error("Invalid synchronization request");
}
