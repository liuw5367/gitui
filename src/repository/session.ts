import { signal } from "nsh";
import { Git, type Entry } from "../git/executor";
import type { Repository } from "./open";

// 同一类读取只有最新一轮可以更新视图。取消进程与丢弃迟到结果分别处理。
export class Session {
  private tasks = new Map<string, Git>();
  protected disposed = false;
  entries = signal<Entry[]>([]);
  busy = signal<string[]>([]);
  errors = signal<Record<string, string>>({});
  constructor(readonly repo: Repository) {}
  cancel(key: string) {
    const task = this.tasks.get(key);
    if (!task) return;
    task.cancel();
    this.tasks.delete(key);
    this.busy.set([...this.tasks.keys()]);
  }
  dispose() {
    this.disposed = true;
    for (const git of this.tasks.values()) git.cancel();
    this.tasks.clear();
    this.busy.set([]);
    this.entries.set([]);
    this.errors.set({});
  }
  async read<T>(key: string, load: (git: Git) => Promise<T>, apply: (data: T) => void) {
    if (this.disposed) return;
    const previous = this.tasks.get(key);
    previous?.cancel();
    const git = new Git(this.repo.root, (entry) => {
      if (!this.disposed) this.entries.update((old) => [entry, ...old.slice(0, 59)]);
    });
    this.tasks.set(key, git);
    if (!previous) this.busy.set([...this.tasks.keys()]);
    if (this.errors()[key]) this.errors.update((old) => ({ ...old, [key]: "" }));
    try {
      const value = await load(git);
      if (this.tasks.get(key) === git) apply(value);
    } catch (e) {
      if (this.tasks.get(key) === git) this.errors.update((old) => ({ ...old, [key]: String(e) }));
    } finally {
      if (this.tasks.get(key) === git) this.cancel(key);
    }
  }
}
