import { signal } from "nsh";
import { transition } from "../design/theme";

export const repositories = [
  { name: "GitUI", branch: "develop", topic: "workspace" },
  { name: "reader-web", branch: "main", topic: "reader" },
  { name: "Mirage", branch: "feature/audio", topic: "audio" },
];
export type Repository = (typeof repositories)[number];

function change(path: string, before: string, after: string, staged = false) {
  return { path, before, after, staged, status: !before ? "A" : !after ? "D" : "M" };
}
export type Change = ReturnType<typeof change>;

export function workspace(repo: Repository) {
  const topic = repo.topic;
  const changes = [
    change("src/App.tsx", "const active = false;", "const active = true;"),
    change("src/" + topic + ".ts", "const cacheSize = 64;", "const cacheSize = 16;"),
    change("src/Settings.tsx", "", "export const theme = 'system';"),
    change("README.md", "# " + repo.name, "# " + repo.name + "\n\nGetting started", true),
    change("src/legacy.ts", "export const legacy = true;", "", true),
  ];
  const topics = [
    "Restore " + topic + " state on launch",
    "Keep search results in sync",
    "Add keyboard shortcuts for navigation",
    "Update the color palette",
    "Handle empty selections",
    "Improve startup performance",
    "Reduce redundant refreshes",
    "Document development setup",
    "Preserve scroll position",
    "Refine the status indicator",
    "Update dependencies",
    "Initialize " + repo.name,
  ];
  const hashes = [
    "8fe64aa",
    "ea9c26e",
    "c610b45",
    "a39fcd2",
    "824e1e2",
    "f139be7",
    "cb87a25",
    "ac017e8",
    "647ac09",
    "cb18e82",
    "dae494a",
    "b4d92ee",
  ];
  const commits = topics.map((title, i) => ({
    title,
    sha: hashes[i].padEnd(40, "0"),
    author: ["Liu Wei", "Mia Chen", "Noah Wu"][i % 3],
    date: [
      "2 min",
      "18 min",
      "42 min",
      "1 hr",
      "3 hr",
      "5 hr",
      "Yesterday",
      "Yesterday",
      "Mon",
      "Sun",
      "Sat",
      "Fri",
    ][i],
    files: [
      change(
        "src/" + topic + ".ts",
        "export function setup() {\n  const view = createView();\n  return view;\n}",
        "export function setup() {\n  const view = createView();\n  // " +
          title +
          "\n  view." +
          ["restore", "refresh", "bindKeys", "update"][i % 4] +
          "();\n  return view;\n}",
      ),
      change("README.md", "# " + repo.name, "# " + repo.name + "\n\n" + title),
    ],
  }));
  const branches = [
    { name: repo.branch, index: 0 },
    { name: "feature/search", index: 2 },
    { name: "release", index: 5 },
    { name: "origin/" + repo.branch, index: 1 },
  ];
  const search = signal("");
  const tab = signal("Changes");
  const selected = signal<number | null>(null);
  const file = signal<Change | null>(null);
  const draft = signal("");
  const full = signal(false);
  const sidebar = signal(true);
  const commit = () => commits[selected() ?? 0];
  function showFile(value: Change | null) {
    if (Boolean(file()) !== Boolean(value)) transition();
    if (!value) full.set(false);
    file.set(value);
  }
  function showTab(value: string) {
    if (value === "Commit" && selected() === null) return;
    transition();
    tab.set(value);
    if (value === "Changes") showFile(null);
    if (value === "Commit") showFile(commit().files[0]);
  }
  function select(index: number, fromBranch = false) {
    selected.set(index);
    if (fromBranch) {
      search.set("");
      showFile(null);
    } else {
      sidebar.set(true);
      showTab("Commit");
    }
  }
  return {
    repo,
    search,
    changes,
    commits,
    branches,
    tab,
    selected,
    file,
    draft,
    full,
    sidebar,
    commit,
    showFile,
    showTab,
    select,
  };
}
export type Workspace = ReturnType<typeof workspace>;
