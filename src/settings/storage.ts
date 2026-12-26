import { Storage as LegacyStorage } from "nsh";
import { homedir } from "os";
import { exists, readFile, mkdir, rename, writeFile } from "fs/promises";

type Data = Record<string, string>;
export const configFolder = () => homedir() + "/.config/gitui";
const path = () => configFolder() + "/storage.json";
let data: Data | undefined;
let queue = Promise.resolve();

async function load() {
  if (data) return data;
  if (await exists(path())) {
    const parsed = JSON.parse(await readFile(path(), "utf8"));
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      Object.values(parsed).some((item) => typeof item !== "string")
    )
      throw Error("storage.json must contain an object");
    data = parsed as Data;
    return data;
  }
  const migrated: Data = {};
  const keys = await LegacyStorage.keys();
  for (const key of keys) {
    const value = await LegacyStorage.getItem(key);
    if (value !== null) migrated[key] = value;
  }
  await flush(migrated);
  data = migrated;
  return data;
}

async function flush(next: Data) {
  await mkdir(configFolder(), { recursive: true, mode: 0o700 });
  const temp = path() + ".tmp";
  await writeFile(temp, JSON.stringify(next, null, 2) + "\n");
  await rename(temp, path());
}

function serialized<T>(work: () => Promise<T>) {
  const next = queue.then(work);
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

// 测试入口显式使用 NSH 提供的独立存储实例，避免读取或修改本机配置。
let testStorage: typeof LegacyStorage | undefined;
export function isolatedStorage() {
  return !!testStorage;
}
export function useTestStorage(storage: typeof LegacyStorage) {
  testStorage = storage;
}

export function getItem(key: string) {
  if (testStorage) return testStorage.getItem(key);
  return serialized(async () => (await load())[key] ?? null);
}

export function setItem(key: string, value: string) {
  if (testStorage) return testStorage.setItem(key, value);
  return serialized(async () => {
    const next = { ...(await load()), [key]: value };
    await flush(next);
    data = next;
  });
}

export function removeItem(key: string) {
  if (testStorage) return testStorage.removeItem(key);
  return serialized(async () => {
    const next = { ...(await load()) };
    delete next[key];
    await flush(next);
    data = next;
  });
}

export function keys() {
  if (testStorage) return testStorage.keys();
  return serialized(async () => Object.keys(await load()));
}

export const storagePath = path;

// 退出前主动提交还在防抖期的设置和提交说明，组件卸载后不再持有其引用。
const savers = new Set<() => Promise<void>>();
export function beforeExit(save: () => Promise<void>) {
  savers.add(save);
  return () => {
    savers.delete(save);
  };
}

// 等待已排队的持久化任务，避免关窗截断最后一次保存。
export async function drainStorage() {
  await Promise.all([...savers].map((save) => save()));
  let latest;
  do {
    latest = queue;
    await latest;
  } while (latest !== queue);
}
