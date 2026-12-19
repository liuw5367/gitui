import type { Git } from "./executor";
import { verify, type Base } from "./branches";

export type SyncAction = "Fetch" | "Fetch all" | "Fetch & prune";
export interface SyncRequest extends Base {
  action:SyncAction;
  remote:string;
}

export async function remotes(git:Git) {
  return (await git.run(["remote"])).split("\n").filter(name=>name && !name.startsWith("-") && !name.includes("\uFFFD"));
}

export async function sync(git:Git,req:SyncRequest) {
  await verify(git,req);
  const {action,remote} = req;
  const available = await remotes(git);
  if (action!=="Fetch all" && !available.includes(remote)) throw Error("Remote changed. Refresh and retry.");
  const network = {timeout:120000};
  if (action==="Fetch all") return git.run(["fetch","--all","--no-prune","--no-prune-tags"],network);
  if (action==="Fetch" || action==="Fetch & prune")
    return git.run(["fetch",action==="Fetch"?"--no-prune":"--prune","--no-prune-tags","--",remote],network);
  throw Error("Invalid synchronization request");
}
