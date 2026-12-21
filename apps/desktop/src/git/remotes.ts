import type { Git } from "./executor";
import { remotes } from "./sync";

export type Remote={name:string;fetch:string[];push:string[]};

export async function remoteDetails(git:Git):Promise<Remote[]> {
  return Promise.all((await remotes(git)).map(async name=>{
    const urls=async (push=false)=>(await git.run(["remote","get-url","--all",...(push?["--push"]:[]),"--",name])).trimEnd().split("\n");
    const [fetch,push]=await Promise.all([urls(),urls(true)]);
    return {name,fetch,push};
  }));
}

export async function changeRemote(git:Git,before:Remote,remove:boolean,fetch:string,push:string) {
  const current=(await remoteDetails(git)).find(remote=>remote.name===before.name);
  if (!current || JSON.stringify(current)!==JSON.stringify(before)) throw Error("Remote changed. Refresh and retry.");
  if (remove) { await git.run(["remote","remove","--",before.name]); return; }
  if (!fetch || !push || fetch.includes("\n") || push.includes("\n")) throw Error("Enter one URL per field.");
  if (fetch!==before.fetch[0]) await git.run(["remote","set-url","--",before.name,fetch]);
  if (push!==before.push[0]) await git.run(["remote","set-url","--push","--",before.name,push]);
}

export function displayRemoteUrl(url:string) {
  // 隐藏 URL authority 中的账号与凭据；不把 Git 配置的秘密写入错误提示。
  return url.replace(/(:\/\/)[^/\s]*@/g,"$1");
}
