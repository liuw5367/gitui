import type { Git } from "./executor";
import { remotes } from "./sync";

export type Remote = { name: string; fetch: string[]; push: string[] };

export async function remoteDetails(git: Git): Promise<Remote[]> {
  return Promise.all(
    (await remotes(git)).map(async (name) => {
      const urls = async (push = false) =>
        (await git.run(["remote", "get-url", "--all", ...(push ? ["--push"] : []), "--", name]))
          .trimEnd()
          .split("\n");
      const [fetch, push] = await Promise.all([urls(), urls(true)]);
      return { name, fetch, push };
    }),
  );
}

export async function changeRemote(git: Git, before: Remote, remove: boolean, url: string) {
  const current = (await remoteDetails(git)).find((remote) => remote.name === before.name);
  if (!current || JSON.stringify(current) !== JSON.stringify(before))
    throw Error("Remote changed. Refresh and retry.");
  if (remove) {
    await git.run(["remote", "remove", "--", before.name]);
    return;
  }
  if (!url || url.includes("\n") || url.includes("\r")) throw Error("Enter one remote URL.");
  if (url !== before.fetch[0]) await git.run(["remote", "set-url", "--", before.name, url]);
}
