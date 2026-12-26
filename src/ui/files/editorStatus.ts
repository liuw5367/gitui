// 只补足同名标签之间有区别的最短父目录，根目录用 ./ 区分。
export function tabTitles(paths: string[]) {
  const counts = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const path of paths) {
    const parts = path.split("/");
    for (let i = 0; i < parts.length; i++) {
      const tail = parts.slice(i).join("/");
      counts.set(tail, (counts.get(tail) ?? 0) + 1);
    }
  }
  for (const path of paths) {
    const parts = path.split("/");
    let title = "./" + path;
    for (let i = parts.length - 1; i >= 0; i--) {
      const tail = parts.slice(i).join("/");
      if (counts.get(tail) === 1) {
        title = tail;
        break;
      }
    }
    labels.set(path, title);
  }
  return labels;
}
export function languageName(path: string) {
  const ext = path.split("/").pop()!.split(".").pop()!.toLowerCase();
  const languages: Record<string, string> = {
    ts: "TypeScript",
    tsx: "TSX",
    js: "JavaScript",
    jsx: "JSX",
    py: "Python",
    md: "Markdown",
    markdown: "Markdown",
    rs: "Rust",
    txt: "Text",
    go: "Go",
    rb: "Ruby",
    sh: "Shell",
    kt: "Kotlin",
    java: "Java",
    swift: "Swift",
    cpp: "C++",
    css: "CSS",
    json: "JSON",
    yaml: "YAML",
    yml: "YAML",
    html: "HTML",
    xml: "XML",
    sql: "SQL",
  };
  return languages[ext] ?? "Text";
}
