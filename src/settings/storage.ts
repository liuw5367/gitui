import { Storage as LegacyStorage } from "nsh";
import { homedir } from "os";
import { exists, readFile, mkdir, writeFile } from "fs/promises";

type Data = Record<string, string>;
const path = () => homedir() + "/.config/gitui/storage.json";
let data: Data | undefined;
let queue = Promise.resolve();

async function load() {
  if (data) return data;
  if (await exists(path())) {
    data = JSON.parse(await readFile(path(), "utf8")) as Data;
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw Error("storage.json must contain an object");
    return data;
  }
  data = {};
  const keys = await LegacyStorage.keys();
  for (const key of keys) {
    const value = await LegacyStorage.getItem(key);
    if (value !== null) data[key] = value;
  }
  await flush();
  return data;
}

async function flush() {
  await mkdir(homedir() + "/.config/gitui", { recursive: true, mode: 0o700 });
  await writeFile(path(), JSON.stringify(data ?? {}, null, 2) + "\n");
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
    (await load())[key] = value;
    await flush();
  });
}

export function removeItem(key: string) {
  if (testStorage) return testStorage.removeItem(key);
  return serialized(async () => {
    delete (await load())[key];
    await flush();
  });
}

export function keys() {
  if (testStorage) return testStorage.keys();
  return serialized(async () => Object.keys(await load()));
}

export const storagePath = path;
