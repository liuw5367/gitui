import { readFile, writeFile } from "fs/promises";
import { run, spawn } from "process";
import { root } from "./fixture";

export async function probe() {
  const results: string[] = [];
  function check(name: string, ok: boolean) {
    results.push((ok ? "PASS " : "FAIL ") + name);
  }
  // 每次运行只修改自己新建的克隆，避免重复测试污染基准。
  const dir = root + "/clone-" + Date.now();
  async function git(cwd: string, ...args: string[]) {
    const r = await run("git", args, { cwd });
    if (r.code !== 0) throw Error(args[0] + ": " + r.stderr.slice(0, 300));
    return r.stdout;
  }
  try {
    const source = root + "/repo";
    results.push((await git(root, "--version")).trim());
    const file = "-中文 $file\nA";
    check("status -z", await git(source, "status", "--porcelain", "-z") === "?? " + file + "\0");
    await new Promise<void>((resolve) => {
      let length = 0;
      const child = spawn("git", ["log", "--format=%B"], { cwd: source, timeoutMs: 30000 });
      child.on("stdout", chunk => length += chunk.length);
      child.on("exit", e => {
        check("log " + length, e.code === 0 && length === 9 * 1024 * 1024 + 2);
        resolve();
      });
    });
    for (const cancel of [true, false]) {
      await new Promise<void>((resolve) => {
        const child = spawn("git", ["clone", "--no-local", "--progress", source,
          cancel ? dir + "-cancel" : dir], { cwd: root, timeoutMs: 30000 });
        let progress = false;
        child.on("stderr", () => {
          if (!progress && cancel) child.kill();
          progress = true;
        });
        child.on("exit", e => {
          check(cancel ? "cancel" : "clone progress", progress &&
            (cancel ? !!e.signal : e.code === 0));
          resolve();
        });
      });
    }
    const cmd = (...args: string[]) => git(dir, ...args);
    const blob = (await cmd("rev-parse", "HEAD:bytes")).trim();
    check("stdout UTF-8 loss detected", (await cmd("cat-file", "blob", blob)).includes("\uFFFD"));
    const tmp = (await cmd("unpack-file", blob)).trim();
    const bytes = await readFile(dir + "/" + tmp);
    check("unpack-file 256 bytes", bytes.length === 256 && bytes.every((v, i) => v === i));
    await writeFile(dir + "/" + file, "test");
    await cmd("config", "core.hooksPath", source + "/.git/hooks");
    await cmd("add", "--", file);
    await cmd("-c", "user.name=Probe", "-c", "user.email=probe@example.invalid",
      "commit", "--no-gpg-sign", "-qm", "probe");
    check("commit + hook", (await readFile(dir + "/.git/ran", "utf8")).trim() === "hook-ok"
      && await cmd("show", "HEAD:" + file) === "test");
    try {
      await readFile(dir + "/.git/agent");
      results.push("SSH socket visible to hook");
    } catch {
      results.push("SSH socket unavailable to hook");
    }
    check("nonzero exit", (await run("git", ["rev-parse", "--verify", "missing-probe-ref"], {cwd:dir})).code !== 0);
  } catch (error) {
    results.push("FAIL " + String(error));
  }
  await writeFile(root + "/report.txt", results.join("\n"));
  return results.join("\n");
}
