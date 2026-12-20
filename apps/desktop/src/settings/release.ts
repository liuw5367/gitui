import { run } from "process";

export const version="1.0.0";
export const releases="https://github.com/liuw5367/gitui/releases";
export function newer(tag:string,current=version) {
  // 只接受稳定版三段数字版本号，允许 v 前缀，忽略测试版和非版本标签。
  if (!/^v?\d+\.\d+\.\d+$/.test(tag)) throw Error("Unsupported release tag");
  const next=(tag.startsWith("v")?tag.slice(1):tag).split(".").map(Number);
  const parts=current.split(".").map(Number);
  for (let i=0;i<3;i++) if (next[i]!==parts[i]) return next[i]>parts[i];
  return false;
}
export async function checkRelease() {
  const out=await run("curl",["-q","-sS","--max-time","15","-H","Accept: application/vnd.github+json",
    "https://api.github.com/repos/liuw5367/gitui/releases/latest"],{timeoutMs:18000});
  if (out.code!==0) throw Error(out.stderr || "GitHub unavailable");
  const data=JSON.parse(out.stdout);
  if (!data.tag_name || data.draft || data.prerelease) throw Error(data.message || "No stable release");
  return {tag:String(data.tag_name),available:newer(data.tag_name)};
}
export async function openRelease(tag?:string) {
  if (tag) newer(tag);
  const out=await run("open",[tag?releases+"/tag/"+tag:releases]);
  if (out.code!==0) throw Error(out.stderr || "Cannot open GitHub");
}
