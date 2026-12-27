import { diagnostic } from "../diagnostics";
import { signal } from "nsh";
import { Git } from "../git/executor";
import type { Repository } from "./open";

// 同一类读取只有最新一轮可以更新视图。取消进程与丢弃迟到结果分别处理。
export class Session {
  private tasks = new Map<string, Git>();
  private starts = new Map<string, number>();
  private waiting = new Map<string, () => void>();
  protected disposed = false;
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
    this.waiting.get(key)?.();
    task.cancel();
    this.tasks.delete(key);
    this.busy.set([...this.tasks.keys()]);
  }
  dispose() {
    this.disposed = true;
    for (const stop of this.waiting.values()) stop();
    this.starts.clear();
    for (const git of this.tasks.values()) git.cancel();
    this.tasks.clear();
    this.busy.set([]);
    this.errors.set({});
    this.acknowledged.set({});
  }
  // 首次选择立即开始，连续移动光标时只让最后停留的预览启动子进程。
  readPreview<T>(
    key: "Diff" | "Other Diff" | "Staging Diff" | "Document",
    load: (git: Git) => Promise<T>,
    apply: (data: T) => void,
  ) {
    if (this.disposed) return Promise.resolve();
    const now = Date.now(),
      last = this.starts.get(key);
    this.starts.set(key, now);
    if (last === undefined || now - last >= 120) return this.read(key, load, apply);
    return this.read(
      key,
      async (git) => {
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            this.waiting.delete(key);
            resolve();
          };
          const timer = setTimeout(finish, 40);
          this.waiting.set(key, finish);
        });
        if (this.tasks.get(key) !== git) throw Error("Cancelled");
        return load(git);
      },
      apply,
    );
  }
  async read<T>(key: string, load: (git: Git) => Promise<T>, apply: (data: T) => void) {
    if (this.disposed) return;
    const started = Date.now();
    const previous = this.tasks.get(key);
    this.waiting.get(key)?.();
    previous?.cancel();
    // 读取会话不写操作日志；只有 Workbench.write 传入日志回调。
    const git = new Git(this.repo.root);
    this.tasks.set(key, git);
    if (!previous) this.busy.set([...this.tasks.keys()]);
    this.clearError(key);
    try {
      const value = await load(git);
      if (this.tasks.get(key) === git) {
        apply(value);
        const ms = Date.now() - started;
        if (ms >= 1000) diagnostic("read.slow", { task: key, ms });
      }
    } catch (e) {
      if (this.tasks.get(key) === git) {
        diagnostic("read.failed", { task: key, ms: Date.now() - started, error: e });
        this.setError(key, String(e));
      }
    } finally {
      if (this.tasks.get(key) === git) this.cancel(key);
    }
  }
}
