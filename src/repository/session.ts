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
  // 记录用户已确认的错误文本；同一任务的错误清除后重新出现时再次提示。
  acknowledged = signal<Record<string, string>>({});
  constructor(readonly repo: Repository) {}
  protected setError(key: string, value: string) {
    this.errors.update((old) => ({ ...old, [key]: value }));
    // 同一任务再次报告错误时重新提示，即使错误文本与上次相同。
    this.acknowledged.update((old) => {
      if (!old[key]) return old;
      const next = { ...old };
      delete next[key];
      return next;
    });
  }
  clearError(key: string) {
    if (this.errors()[key]) this.setError(key, "");
  }
  pendingErrors() {
    const acknowledged = this.acknowledged();
    return Object.entries(this.errors()).filter(
      ([key, value]) => !!value && acknowledged[key] !== value,
    );
  }
  acknowledgeErrors() {
    this.acknowledged.set(
      Object.fromEntries(Object.entries(this.errors()).filter(([, value]) => !!value)),
    );
  }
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
    this.acknowledged.set({});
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
    this.clearError(key);
    try {
      const value = await load(git);
      if (this.tasks.get(key) === git) apply(value);
    } catch (e) {
      if (this.tasks.get(key) === git) this.setError(key, String(e));
    } finally {
      if (this.tasks.get(key) === git) this.cancel(key);
    }
  }
}
