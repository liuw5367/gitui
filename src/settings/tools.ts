import { windows } from "../platform";
import { run } from "process";

export const names = ["git", "node", "npx"] as const;
export type Tool = (typeof names)[number];
export type Tools = Record<Tool, string>;
export const system: Tools = { git: "", node: "", npx: "" };
export type Runtime = { paths: Tools; path: string };
export let runtime: Runtime | undefined;
export function configure(value: Runtime) {
  runtime = value;
}

export function validateTools(tools: Tools) {
  for (const name of names) {
    const value = tools[name];
    if (
      value !== "" &&
      (typeof value !== "string" ||
        !value.startsWith("/") ||
        !value.endsWith("/" + name) ||
        [":", "\0", "\r", "\n"].some((c) => value.includes(c)) ||
        value.split("/").includes(".."))
    )
      throw Error("Expected absolute path ending in /" + name);
  }
}

// Finder 不一定继承终端 PATH。先查宿主绝对目录，再补系统和常用 Homebrew 路径。
// 路径通过 argv 输入，绝不执行 shell 配置或拼接命令。
const lookup = `
ObjC.import("Foundation");
function run(args) {
  const fm=$.NSFileManager.defaultManager;
  const inherited=ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey("PATH")) || "";
  const dirs=inherited.split(":").filter(d=>d.startsWith("/")).concat(["/usr/bin","/bin","/usr/sbin","/sbin","/opt/homebrew/bin","/usr/local/bin"]);
  const paths={};
  const names=["git","node","npx"];
  const custom=args.filter(Boolean).map(s=>s.slice(0,s.lastIndexOf("/")));
  const search=custom.concat(dirs);
  for (let i=0;i<3;i++) {
    const name=names[i];
    const list=name==="git"?dirs:search;
    const match=list.map(d=>d+"/"+name).find(path=>fm.isExecutableFileAtPath(path)) || "";
    const path=args[i] || match;
    if (args[i] && !fm.isExecutableFileAtPath(path)) throw Error("Not executable: "+path);
    if (name!=="git" && args[i] && match!==args[i]) throw Error("PATH conflict: "+match);
    paths[name]=path;
  }
  if (!paths.git) throw Error("Git unavailable");
  return JSON.stringify({paths,path:search.join(":")});
}`;

export async function detect(tools: Tools): Promise<Runtime> {
  if (windows) return { paths: { ...system, git: "git" }, path: "" };
  validateTools(tools);
  const reply = await run(
    "osascript",
    ["-l", "JavaScript", "-e", lookup, ...names.map((name) => tools[name])],
    { timeoutMs: 6000 },
  );
  if (reply.code !== 0) throw Error(reply.stderr || "Tool detection failed");
  return JSON.parse(reply.stdout);
}

export async function toolVersion(value: Runtime, name: Tool) {
  const exe = value.paths[name];
  if (!exe) return "";
  if (windows) {
    const result = await run("git", ["--version"], { timeoutMs: 8000 });
    if (result.code) throw Error("Git unavailable");
    return result.stdout.trim();
  }
  const out = await run("env", ["PATH=" + value.path, exe, "--version"], { timeoutMs: 8000 });
  if (out.code !== 0) throw Error(out.stderr || "Unavailable");
  return out.stdout.trim();
}
