"""用临时仓库验证 Windows 索引命令。在 Windows 上额外验证 PowerShell 文件操作。"""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import struct
import zlib


def png(width):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    header = struct.pack(">2I5B", width, 4, 8, 2, 0, 0, 0)
    pixels = (bytes([0]) + bytes([10, 90, 160]) * width) * 4
    return (bytes.fromhex("89504e470d0a1a0a") + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b""))



root = Path(__file__).resolve().parents[2]
os.chdir(root)
with tempfile.TemporaryDirectory() as directory:
    repo = Path(directory).resolve() / "项目 $x & ' [a]"
    repo.mkdir()
    git = ["git", "-C", str(repo)]
    subprocess.run([*git, "init", "-q"], check=True)
    name = "a $x & ' [1].txt"
    (repo / name).write_text("staged\n")
    subprocess.run([*git, "add", "--", name], check=True)
    picture = repo / "version.png"
    picture.write_bytes(png(1200))
    oid = subprocess.check_output([*git,"hash-object","-w","--","version.png"],text=True).strip()
    picture.write_bytes(png(32))
    binary = bytes(range(256)) * 1024
    binary_oid = subprocess.check_output([*git, "hash-object", "-w", "--stdin"], input=binary).decode().strip()
    index = repo / ".git/index"
    original = index.read_bytes()
    (repo / name).write_bytes(b"working\n")
    (repo / "empty").mkdir()
    (repo / "delete-me").write_text("test")
    lock = repo / ".git/index.lock"
    lock.touch()
    hooks = Path(directory).resolve() / "hook repo"
    tools = Path(directory).resolve() / "hook tools"
    tools.mkdir()
    hooks.mkdir()
    hook_git = ["git", "-C", str(hooks)]
    subprocess.run([*hook_git,"init","-q"],check=True)
    for key, value in [("user.name","Test"),("user.email","test@example.invalid"),
                       ("commit.gpgsign","false"),("core.hooksPath",".git/hooks")]:
        subprocess.run([*hook_git,"config",key,value],check=True)
    (tools / "npx.cmd").write_bytes(b"@echo fixture-npx\r\n")
    runner = tools / "npx"
    runner.write_bytes(b"#!/bin/sh\necho fixture-npx\n")
    runner.chmod(0o755)
    hook = hooks / ".git/hooks/pre-commit"
    hook.write_bytes(b'#!/bin/sh\nset -e\ntest "$(npx --version)" = fixture-npx\necho ok > hook-result\n')
    hook.chmod(0o755)
    scan_root = Path(directory).resolve() / "scan [1]"
    child = scan_root / "nested" / "sample"
    child.mkdir(parents=True)
    subprocess.run(["git","init","-q",str(child)],check=True)
    (scan_root / "node_modules" / "skip" / ".git").mkdir(parents=True)
    (scan_root / "worktree").mkdir()
    (scan_root / "worktree" / ".git").write_text("gitdir: ../nested/sample/.git")
    source = """
import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";
import { Label } from "../src/ui/Controls";
function check(value: unknown, expected: unknown) {
  if (JSON.stringify(value) !== JSON.stringify(expected)) throw Error(JSON.stringify(value));
}
import { run } from "process";
import { windows } from "../src/platform";
import { Git } from "../src/git/executor";
import { perform, type Operation } from "../src/git/fileOperation";
import { indexArgs } from "../src/git/windowsIndex";
import { windowsAction } from "../src/windows";
import { configure, detect, system, toolVersion } from "../src/settings/tools";
import { localFonts } from "../src/settings/fonts";
import { scan } from "../src/settings/scan";
async function probe() {
  const root = ROOT_PATH;
  const index = root + "/.git/index";
  const temp = index + ".temporary";
  async function call(...args: string[]) {
    const out = await run("git", args);
    if (out.code !== 0) throw Error(out.stderr || "Git failed");
    return out.stdout.trim();
  }
  try {
    check(await call(...indexArgs("lock", index + ".lock")), "locked");
    const git = (...args: string[]) => call(...indexArgs("git", temp, "--literal-pathspecs", "-C", root, ...args));
    const original = await call("-C", root, "ls-files", "--stage");
    await git("read-tree", "--empty");
    const before = await git("write-tree");
    await git("add", "--", FILE_NAME);
    check((await git("write-tree")) === before, false);
    check(await call("-C", root, "ls-files", "--stage"), original);
  } finally {
    await call(...indexArgs("clean", temp));
  }
  if (windows) {
    const fonts = await localFonts();
    check(fonts.length > 2, true);
    check(new Set(fonts.map(f => f.family.toLowerCase())).size, fonts.length);
    check(fonts.every(f => f.label.includes(f.family)), true);
    check(fonts.find(f => f.family === "Consolas")?.mono, true);
    check(fonts.find(f => f.family === "Segoe UI")?.mono, false);
    const tools = await detect(system);
    check(tools.paths.git.toLowerCase().endsWith("git.exe"),true);
    check((await toolVersion(tools,"git")).startsWith("git version"),true);
    for(const name of ["node","npx"] as const)
      if (tools.paths[name]) check(!!(await toolVersion(tools,name)),true);
    const custom = await detect({...system,git:tools.paths.git});
    configure(custom);
    const configured = new Git(root,undefined,true);
    check((await configured.run(["--version"])).trim(),await toolVersion(tools,"git"));
    check((await configured.run(["ls-files","-z"])),FILE_NAME+"\\0");
    check((await scan(root)).found, [root]);
    check(JSON.parse(await windowsAction("folders",root)), ["empty"]);
    check(JSON.parse(await windowsAction("size",root,FILE_NAME)).size, 8);
    await configured.changeFile("delete-me","","Move to Trash…",false,await configured.fileStamp("delete-me",false));
    check(await configured.fileStamp("empty",false).then(() => false, () => true), true);
  }
  const hookTools = await detect({...system,npx:TOOLS_DIR + (windows ? "/npx.cmd" : "/npx")});
  check(await toolVersion(hookTools,"npx"),"fixture-npx");
  configure(hookTools);
  const hookRepo = new Git(HOOK_ROOT,undefined,true);
  await hookRepo.run(["commit","--allow-empty","-F","-"],{input:"hook test"});
  configure(await detect(system));
  const folder = SCAN_ROOT;
  check((await scan(folder+"/")).found.sort(),[folder+"/nested/sample",folder+"/worktree"]);
  const repo = new Git(root, undefined, true);
  check(await repo.run(["diff","--cached","--name-only","-z"]),FILE_NAME+"\\0");
  const disk = JSON.parse(await repo.mediaInfo("version.png","","pair"));
  check(disk.width,32);
  check(disk.base64.startsWith("iVBOR"),true);
  const pair = JSON.parse(await repo.mediaInfo("version.png","IMAGE_ID","pair"));
  check(pair.width,1200);
  check(pair.reduced,true);
  check(pair.base64.startsWith("iVBOR"),true);
  const full = JSON.parse(await repo.mediaInfo("version.png","IMAGE_ID","image"));
  check(full.reduced,false);
  check(JSON.parse(await repo.mediaInfo(FILE_NAME,"","fit")).message,"Invalid image");
  const exported = root + "/export $x [1].bin";
  await repo.exportBlob("BINARY_ID","data.bin",exported);
  check(await repo.exportBlob("IMAGE_ID","version.png",exported).then(() => false, () => true),true);
  check(await repo.exportBlob("0".repeat(40),"missing.bin",root+"/missing.bin").then(() => false, () => true),true);
  async function edit(path: string, folder: boolean, action: Operation, name: string) {
    const stamp = await repo.fileStamp(path,folder);
    return perform(repo,{path,folder,action,stamp},name);
  }
  await edit("",true,"New Folder…","new");
  await edit("new",true,"New File…","sample");
  await edit("new/sample",false,"Rename…","renamed");
  await edit("new/renamed",false,"Duplicate…","copy");
  check(await edit("new/renamed",false,"Rename…","copy").then(() => false, () => true),true);
  check(await perform(repo,{path:"new/copy",folder:false,action:"Rename…",stamp:"stale"},"bad").then(() => false, () => true),true);
  await edit("new",true,"Duplicate…","second");
  await edit("second",true,"Rename…","final");
}
mount(() => {
  const result = signal("pending");
  probe().then(() => result.set("ok"), e => result.set(String(e)));
  return <Window id="main" title="Probe"><Label text={result()} /></Window>;
});
"""
    # 使用 JSON 字符串将临时路径传给测试，避免路径中的特殊字符破坏源码。
    source = source.replace("SCAN_ROOT",json.dumps(scan_root.as_posix()))
    source = source.replace("TOOLS_DIR",json.dumps(tools.as_posix())).replace("HOOK_ROOT",json.dumps(hooks.as_posix()))
    source = source.replace("BINARY_ID",binary_oid).replace("IMAGE_ID",oid).replace("ROOT_PATH", json.dumps(repo.as_posix())).replace("FILE_NAME", json.dumps(name))
    with tempfile.NamedTemporaryFile(dir="tests", suffix=".tsx", delete=False, mode="w", encoding="utf-8") as test:
        test.write(source)
    try:
        nsh = "nsh" if os.name == "nt" else "./scripts/nsh.sh"
        platform = "windows" if os.name == "nt" else "macos"
        steps = """
await app.waitUntil(() => app.texts().length && !app.texts().includes("pending"), {timeout:30000})
if (!app.texts().includes("ok")) throw Error(app.texts().join(" "))
"""
        subprocess.run([nsh, "test", "--target", platform, str(Path(test.name).relative_to(root))],
                       check=True, text=True, input=steps)
    finally:
        Path(test.name).unlink()
    for folder in ("new","final"):
        assert sorted(p.name for p in (repo / folder).iterdir()) == ["copy", "renamed"]
    assert not (repo / "second").exists()
    assert (repo / "export $x [1].bin").read_bytes() == binary
    assert not (repo / "missing.bin").exists() and not list(repo.glob(".gitui-*.tmp"))
    assert (hooks / "hook-result").read_text().strip() == "ok"
    assert subprocess.check_output([*hook_git,"log","-1","--format=%s"], text=True).strip() == "hook test"
    assert index.read_bytes() == original and lock.exists()
    assert not list(index.parent.glob("index.temporary*"))
    if os.name == "nt":
        assert not (repo / "delete-me").exists() and (repo / "empty").is_dir()
