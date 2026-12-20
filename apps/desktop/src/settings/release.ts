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
const archive="GitUI-macos-arm64.zip";
export function releaseInfo(data:{tag_name?:string;draft?:boolean;prerelease?:boolean;message?:string;assets?:{name:string;state:string}[]}) {
  if (!data.tag_name || data.draft || data.prerelease)
    throw Error(data.message==="Not Found"?"No public stable release available":data.message || "No stable release");
  const available=newer(data.tag_name);
  return {tag:data.tag_name,available,download:available && !!data.assets?.some(a=>a.name===archive && a.state==="uploaded")};
}
export async function checkRelease() {
  const out=await run("curl",["-q","-sS","--max-time","15","-H","Accept: application/vnd.github+json",
    "https://api.github.com/repos/liuw5367/gitui/releases/latest"],{timeoutMs:18000});
  if (out.code!==0) throw Error(out.stderr || "GitHub unavailable");
  return releaseInfo(JSON.parse(out.stdout));
}
export async function openRelease(tag?:string,download=false) {
  if (tag) newer(tag);
  const url=tag && download?releases+"/download/"+tag+"/"+archive:tag?releases+"/tag/"+tag:releases;
  const out=await run("open",[url]);
  if (out.code!==0) throw Error(out.stderr || "Cannot open GitHub");
}
