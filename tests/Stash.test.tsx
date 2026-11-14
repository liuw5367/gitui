import { test, expect } from "nsh/test";
import { Git, GitFailure } from "../src/git/executor";
import { popStash } from "../src/git/stash";

test("pop applies the selected object and never drops a replaced or failed stash", async () => {
  for (const mode of ["before", "after", "failure", "ok"]) {
    const git = new Git(".");
    const calls: string[] = [];
    git.run = async (args) => {
      if (args[0] === "rev-parse") throw new GitFailure("rev-parse", 1, "");
      if (args[0] === "status") return "";
      if (args[1] === "list")
        return (
          (mode === "before" || (mode === "after" && calls.length) ? "another" : "saved") +
          "\0title"
        );
      calls.push(args.join(" "));
      if (mode === "failure") throw Error("Apply conflict");
      return "";
    };
    const run = popStash(git, { oid: "saved", title: "title" });
    if (mode === "ok") await run;
    else await expect(run).rejects.toThrow();
    expect(calls).toEqual(
      mode === "before"
        ? []
        : ["stash apply --index saved", ...(mode === "ok" ? ["stash drop stash@{0}"] : [])],
    );
  }
});
