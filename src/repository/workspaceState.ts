import * as Storage from "../settings/storage";

export function workspaceState(raw?: string | null) {
  let data;
  try {
    data = JSON.parse(raw || "{}");
  } catch {
    data = {};
  }
  const keys = (values: unknown) =>
    Array.isArray(values)
      ? values.filter((v): v is string => typeof v === "string" && v.length <= 1024).slice(0, 200)
      : [];
  return {
    tab: data?.tab === "Branches" || data?.tab === "Files" ? String(data.tab) : "Changes",
    recent: keys(data?.recent).slice(0, 30),
    closed: keys(data?.closed),
    expanded: keys(data?.expanded),
    file: typeof data?.file === "string" ? data.file : "",
  };
}

const key = (root: string) => "workspace.v1:" + root;

export async function readWorkspace(root: string) {
  return workspaceState(await Storage.getItem(key(root)).catch(() => null));
}

export function saveWorkspace(root: string, state: ReturnType<typeof workspaceState>) {
  return Storage.setItem(key(root), JSON.stringify(state));
}
