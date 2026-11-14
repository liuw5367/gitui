import { expect, test } from "nsh/test";
import { openDocument, saveDocument } from "../src/git/editor";
import { Git } from "../src/git/executor";

test("working tree editor rejects externally changed files before apply", async () => {
  const git = new Git(".");
  let content = "first";
  const writes: string[] = [];
  git.run = async (args) => {
    if (args[0] === "ls-files") return "100644 oid 0\tf\0";
    if (args[0] === "diff")
      return (
        "diff --git a/f b/f\nnew file mode 100644\nindex 000..aaa\n--- /dev/null\n+++ b/f\n@@ -0,0 +1 @@\n+" +
        content +
        "\n"
      );
    writes.push(args.join(" "));
    return "";
  };
  const original = await openDocument(git, "f");
  content = "external";
  await expect(saveDocument(git, original, "draft")).rejects.toThrow();
  expect(writes).toEqual([]);
  content = "first";
  await saveDocument(git, original, "draft");
  expect(writes).toEqual(["apply --whitespace=nowarn --check", "apply --whitespace=nowarn"]);
});
