import type { Git } from "./executor";
import { addedText, replacementPatch } from "./mergeBlocks";
import { paths } from "./write";
import type { Change } from "./parse";

export class UnsupportedDocument extends Error {}

export interface Document {
  path: string;
  text: string;
  pathHeader: string;
  mode: string;
}
export interface DraftFile {
  original: Document;
  text: string;
}

export async function workFiles(git: Git) {
  const paths = new Set<string>();
  let tail = "";
  await git.run(["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    chunk: (part) => {
      const rows = (tail + part).split("\0");
      tail = rows.pop()!;
      for (const path of rows) paths.add(path);
    },
  });
  if (tail) throw Error("Incomplete file list");
  const deleted = await git.run(["ls-files", "--deleted", "-z"]);
  for (const path of deleted.split("\0")) paths.delete(path);
  return Array.from(paths, (path) => ({ path, status: "", source: "work" }) as Change);
}

export async function openDocument(git: Git, path: string): Promise<Document> {
  paths([{ source: "work", status: "", path }]);
  if (path === "-" || path.split("/").some((part) => part.toLowerCase() === ".git"))
    throw Error("Unsupported file path");
  const listed = await git.run([
    "ls-files",
    "--stage",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    path,
  ]);
  const row = listed.split("\0");
  const meta = row[0].split("\t", 1)[0];
  if (
    row.length !== 2 ||
    (row[0] !== path &&
      (!meta.startsWith("100") || !meta.endsWith(" 0") || row[0].slice(meta.length + 1) !== path))
  )
    throw Error("Open a regular file without conflicts.");
  const patch = await git
    .run(
      [
        "diff",
        "--no-index",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--",
        "/dev/null",
        path,
      ],
      { limit: 2097152 },
    )
    .catch((error) => {
      if (String(error).includes("Output exceeds preview limit"))
        throw new UnsupportedDocument("File exceeds the editor limit");
      throw error;
    });
  const mode = patch.split("\n", 2)[1];
  if (!mode?.startsWith("new file mode 100")) throw Error("Only regular files can be edited.");
  const data = addedText(patch);
  if (data) return { path, mode, ...data };
  if (patch.trimEnd().split("\n", 4).length === 3 && !patch.includes("Binary files "))
    return { path, mode, text: "", pathHeader: JSON.stringify("b/" + path) };
  throw new UnsupportedDocument(
    patch.includes("Binary files ") || patch.includes("\0")
      ? "Binary file"
      : patch.includes("\uFFFD")
        ? "Unsupported text encoding"
        : "File exceeds the editor limit",
  );
}

export async function saveDocument(git: Git, original: Document, text: string) {
  const now = await openDocument(git, original.path);
  if (
    now.text !== original.text ||
    now.mode !== original.mode ||
    now.pathHeader !== original.pathHeader
  )
    throw Error("File changed on disk. Reload before saving.");
  if (text === now.text) return;
  const input = replacementPatch(now, text);
  const args = ["apply", "--whitespace=nowarn"];
  await git.run([...args, "--check"], { input });
  await git.run(args, { input });
}
