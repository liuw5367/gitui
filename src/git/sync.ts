import { hasStaged, withStash } from "./stash";
import type { Git } from "./executor";
import { checkRestore } from "./recovery";
import { verify, type Base, type Request } from "./branches";
import type { Ref } from "./refs";
import { fullObjectId } from "./parse";

export type SyncAction =
  | "Push to"
  | "Fetch"
  | "Fetch all"
  | "Fetch & prune"
  | "Pull"
  | "Pull with rebase"
  | "Push"
  | "Publish"
  | "Force push";
export interface SyncRequest extends Base {
  action: SyncAction;
  forceInitially?: boolean;
  lease?: string;
  source?: Ref;
  targetBranch?: string;
  remote: string;
  autoStash?: boolean;
}

export async function remotes(git: Git) {
  return (await git.run(["remote"]))
    .split("\n")
    .filter((name) => name && !name.startsWith("-") && !name.includes("\uFFFD"));
}

export async function pushTag(git: Git, name: string, remote: string) {
  if (!(await remotes(git)).includes(remote)) throw Error("Remote changed. Refresh and retry.");
  const ref = "refs/tags/" + name;
  await git.run(
    ["push", "--no-follow-tags", "--recurse-submodules=no", "--", remote, ref + ":" + ref],
    { timeout: 120000 },
  );
}

export async function deleteRemoteTag(git: Git, tag: Ref, remote: string) {
  if (tag.kind !== "Tags" || !(await remotes(git)).includes(remote))
    throw Error("Remote or tag changed. Refresh and retry.");
  const ref = "refs/tags/" + tag.name;
  await git.run(["check-ref-format", ref]);
  // 查询实际推送地址，避免 fetch URL 与 push URL 不同时误判标签不存在。
  const urls = (await git.run(["remote", "get-url", "--push", "--all", "--", remote]))
    .trim()
    .split("\n");
  if (urls.length !== 1 || !urls[0] || urls[0].startsWith("-"))
    throw Error("Remote must have exactly one push URL.");
  const result = await git.run(["ls-remote", "--refs", "--tags", "--", urls[0], ref], {
    timeout: 120000,
  });
  const matches = result
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([, name]) => name === ref);
  if (!matches.length) return;
  const oid = matches[0][0];
  if (matches.length !== 1 || !fullObjectId(oid)) throw Error("Invalid remote tag response.");
  // 附注标签须使用远程标签对象 ID，租约阻止删除查询后被更新的标签。
  await git.run(
    [
      "push",
      "--no-mirror",
      "--no-follow-tags",
      "--recurse-submodules=no",
      "--force-with-lease=" + ref + ":" + oid,
      "--",
      remote,
      ":" + ref,
    ],
    { timeout: 120000 },
  );
}

export function refDestinations(target: Ref, available: string[]) {
  if (target.kind === "Remotes") {
    const matches = available.filter((remote) =>
      target.full.startsWith("refs/remotes/" + remote + "/"),
    );
    if (matches.length !== 1) return [];
    const remote = matches[0];
    return [
      { remote, ref: "refs/heads/" + target.full.slice(("refs/remotes/" + remote + "/").length) },
    ];
  }
  if (target.kind === "Local" && (target.remote || target.trackingRef))
    return target.remote &&
      available.includes(target.remote) &&
      target.destination?.startsWith("refs/heads/")
      ? [{ remote: target.remote, ref: target.destination }]
      : [];
  return available.map((remote) => ({ remote, ref: target.full }));
}

export async function syncRef(
  git: Git,
  req: Request,
  destination: { remote: string; ref: string },
) {
  const now = await verify(git, req);
  const target = req.target;
  if (target.kind === "Commit") throw Error("Choose a branch or tag first.");
  const current = now.refs.find(
    (ref) => ref.full === target.full && ref.oid === target.oid && ref.sha === target.sha,
  );
  if (!current?.oid) throw Error("Target moved. Refresh and retry.");
  const { remote, ref } = destination;
  if (
    !refDestinations(current, await remotes(git)).some((d) => d.remote === remote && d.ref === ref)
  )
    throw Error("Remote destination changed. Refresh and retry.");
  await git.run(["check-ref-format", ref]);
  const args = ["push", "--no-mirror", "--no-follow-tags", "--recurse-submodules=no"];
  if (req.action === "Delete remote branch" && current.kind === "Remotes") {
    // 只删除常规抓取映射中的分支，且远端必须仍指向用户看到的对象。
    const spec = "refs/heads/*:refs/remotes/" + remote + "/*";
    const mapping = (await git.run(["config", "--get-all", "remote." + remote + ".fetch"])).trim();
    if (mapping !== spec && mapping !== "+" + spec)
      throw Error("Cannot delete a branch with a custom fetch mapping.");
    args.push("--force-with-lease=" + ref + ":" + current.oid);
  } else if (req.action !== "Push ref" || current.kind === "Remotes")
    throw Error("Invalid reference action");
  // 仅为无上游且推送到同名分支的本地分支建立跟踪关系。
  // Git 需要使用本地引用作为源才能通过 --set-upstream 写入关联。
  const track =
    req.action === "Push ref" &&
    current.kind === "Local" &&
    !current.trackingRef &&
    !current.remote &&
    ref === current.full;
  if (track) args.push("--set-upstream");
  const source = req.action === "Push ref" ? (track ? current.full : current.oid) : "";
  await git.run([...args, "--", remote, source + ":" + ref], { timeout: 120000 });
}

// 在本地分支删除前保存并校验其上游目标，删除后不再依赖本地分支配置。
export async function verifyUpstream(git: Git, req: Request, upstream: Ref) {
  const now = await verify(git, req);
  if (req.action !== "Delete" || !req.confirmDelete || req.target.kind !== "Local")
    throw Error("Confirm branch deletion first.");
  const target = req.target;
  const branch = now.refs.find((r) => r.full === target.full && r.sha === target.sha && !r.current);
  const destination = refDestinations(upstream, await remotes(git))[0];
  if (
    !branch ||
    !destination ||
    branch.trackingRef !== upstream.full ||
    branch.remote !== destination.remote ||
    branch.destination !== destination.ref
  )
    throw Error("Upstream changed. Refresh and retry.");
  return destination;
}

export async function sync(git: Git, req: SyncRequest): Promise<string | void> {
  const now = await verify(git, req);
  const { action, remote } = req;
  const available = await remotes(git);
  if (action !== "Fetch all" && !available.includes(remote))
    throw Error("Remote changed. Refresh and retry.");
  const network = { timeout: 120000 };
  if (action === "Fetch all")
    return git.run(["fetch", "--all", "--no-prune", "--no-prune-tags"], network);
  if (action === "Fetch" || action === "Fetch & prune")
    return git.run(
      ["fetch", action === "Fetch" ? "--no-prune" : "--prune", "--no-prune-tags", "--", remote],
      network,
    );
  if (action === "Push to") {
    const source = now.refs.find(
      (r) => r.kind === "Local" && r.full === req.source?.full && r.sha === req.source.sha,
    );
    const name = req.targetBranch?.trim();
    if (!source) throw Error("Source branch changed. Refresh and retry.");
    if (!name || name.startsWith("-") || name.includes("\uFFFD"))
      throw Error("Invalid remote branch name.");
    const target = "refs/heads/" + name;
    await git.run(["check-ref-format", target]);
    return git.run(
      [
        "push",
        "--no-mirror",
        "--no-follow-tags",
        "--recurse-submodules=no",
        "--",
        remote,
        source.sha + ":" + target,
      ],
      network,
    );
  }
  const current = now.refs.find((r) => r.current);
  if (action === "Publish") {
    if (!current || current.trackingRef || current.remote)
      throw Error("Expected a local branch without upstream");
    return git.run(
      [
        "push",
        "--no-follow-tags",
        "--recurse-submodules=no",
        "--set-upstream",
        "--",
        remote,
        current.full + ":" + current.full,
      ],
      network,
    );
  }
  if (
    !current ||
    current.remote !== remote ||
    !current.destination?.startsWith("refs/heads/") ||
    current.destination !== req.ref?.destination
  )
    throw Error("Upstream changed. Review and retry.");
  if (action === "Force push") {
    // 明确绑定用户确认过的远端提交。后台 fetch 不能悄悄改变租约，也不回退到 --force。
    const expected = now.refs.find((r) => r.full === current.trackingRef && r.kind === "Remotes");
    if (!req.lease || expected?.sha !== req.lease || current.trackingRef !== req.ref?.trackingRef)
      throw Error("Remote tracking reference changed. Fetch and review.");
    return git.run(
      [
        "push",
        "--no-follow-tags",
        "--recurse-submodules=no",
        "--force-with-lease=" + current.destination + ":" + req.lease,
        "--",
        remote,
        req.sha + ":" + current.destination,
      ],
      network,
    );
  }
  if (action === "Push")
    return git.run(
      [
        "push",
        "--no-mirror",
        "--no-follow-tags",
        "--recurse-submodules=no",
        "--",
        remote,
        req.sha + ":" + current.destination,
      ],
      network,
    );
  if (action === "Pull" || action === "Pull with rebase") {
    if (req.autoStash && (await hasStaged(git)))
      return withStash(git, action, () => sync(git, { ...req, autoStash: false }));
    await git.run(
      [
        "pull",
        action === "Pull" ? "--no-rebase" : "--rebase",
        "--no-edit",
        req.autoStash ? "--autostash" : "--no-autostash",
        "--",
        remote,
        current.destination,
      ],
      network,
    );
    return checkRestore(git);
  }
  throw Error("Invalid synchronization request");
}

// 固定比较弹窗打开时的对象，不在预览期间更新远端引用或租约。
export async function previewSync(git: Git, local: string, remote?: string) {
  const subjects = async (range: string, one = false) =>
    (
      await git.run([
        "log",
        "--no-show-signature",
        "--format=%H %s",
        ...(one ? ["-1"] : []),
        range,
        "--",
      ])
    )
      .trimEnd()
      .split("\n")
      .filter(Boolean)
      .map((line) => ({
        sha: line.slice(0, line.indexOf(" ")),
        title: line.slice(line.indexOf(" ") + 1) || "(untitled)",
      }));
  const counts = remote
    ? (await git.run(["rev-list", "--left-right", "--count", local + "..." + remote, "--"]))
        .trim()
        .split("\t")
    : ["", ""];
  const outgoing = await subjects(remote ? remote + ".." + local : local, !remote);
  const incoming = remote ? await subjects(local + ".." + remote) : [];
  const tips = remote && !outgoing.length && !incoming.length ? await subjects(local, true) : [];
  return { counts, outgoing, incoming, tips };
}
