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

import { editorMarks } from "../src/ui/diff/editorMarks";
test("working tree marks follow insertions, replacements and deletions", () => {
  expect(editorMarks("a\nb\nc\nd\ne", "a\nx\nb\nz\nd")).toEqual([
    { line: 1, kind: "positive" },
    { line: 3, kind: "modified" },
    { line: 4, kind: "negative" },
  ]);
  expect(editorMarks("a", "a")).toEqual([]);
  expect(editorMarks("a", "x\n".repeat(600)).length).toBe(500);
});

import { addedText, parseMergeText, hasConflictMarkers } from "../src/git/mergeBlocks";
test("large added files preserve CRLF, missing final newline and merge offsets", () => {
  const prefix = "ordinary\r\n".repeat(10000);
  const text = prefix + "<<<<<<< ours\r\nours\r\n=======\r\ntheirs\r\n>>>>>>> theirs";
  const lines = text.split("\n");
  const header = "--- /dev/null\n+++ b/f\n@@ -0,0 +1," + lines.length + " @@\n";
  const body = lines.map((line) => "+" + line).join("\n") + "\n\\ No newline at end of file\n";
  expect(addedText(header + body)?.text === text).toBe(true);
  expect(addedText(header + body.replace("+ours", "-ours"))).toBe(undefined);
  const block = parseMergeText(text, "b/f")?.blocks[0];
  expect(block?.start).toBe(prefix.length);
  expect(block?.line).toBe(10001);
  expect(block?.right).toBe("theirs\r\n");
  expect(hasConflictMarkers(prefix + "x<<<<<<< ours")).toBe(false);
  expect(hasConflictMarkers(text)).toBe(true);
});

import { binaryMeta, executable, formatBytes } from "../src/ui/files/editorStatus";
test("binary metadata uses readable sizes and executable access", () => {
  expect(formatBytes(13)).toBe("13 B");
  expect(formatBytes(1024)).toBe("1 KiB");
  expect(formatBytes(1536)).toBe("1.5 KiB");
  expect(formatBytes(1500 * 1024)).toBe("1.5 MiB");
  expect(formatBytes(1024 * 1024 * 1024)).toBe("1 GiB");
  expect(executable("755")).toBe(true);
  expect(executable("100755")).toBe(true);
  expect(executable("644")).toBe(false);
  expect(binaryMeta({ label: "a", size: 13, mode: "755" })).toBe("13 B · Executable");
  expect(binaryMeta({ label: "a", size: 2048, mode: "644" })).toBe("2 KiB");
  expect(binaryMeta(undefined)).toBe("");
});
