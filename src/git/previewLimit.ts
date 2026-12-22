import type { Git } from "./executor";

// Git 输出可能在一行中间分块。只保留当前行长度和已结束的行数，末尾换行不额外计一行。
export function previewScanner() {
  let lines = 0,
    width = 0;
  return (text: string) => {
    for (let start = 0; start < text.length;) {
      if (lines >= 50000) return "Too many lines to preview";
      const end = text.indexOf("\n", start);
      width += (end < 0 ? text.length : end) - start;
      if (width > 32768) return "Line too long to preview";
      if (end < 0) break;
      lines++;
      width = 0;
      start = end + 1;
    }
  };
}

export function previewLimit(text: string) {
  return previewScanner()(text);
}

// 触及排版限制时立即终止当前读取，保留其他 Git 错误及正常取消语义。
export async function readPreview(git: Git, args: string[]) {
  const scan = previewScanner();
  const limit = 2 * 1024 * 1024;
  let length = 0;
  let message: string | undefined;
  try {
    const text = await git.run(args, {
      limit,
      inspect: (chunk) => {
        length += chunk.length;
        message =
          length > limit
            ? "Diff exceeds preview limit"
            : chunk.includes("\0")
              ? "Binary file"
              : scan(chunk);
        if (message) throw Error(message);
      },
    });
    return { text };
  } catch (error) {
    if (message) return { message };
    throw error;
  }
}
