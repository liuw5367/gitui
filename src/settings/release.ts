import { repository } from "../appInfo";
import { appInfo, openUrl, signal } from "nsh";
import * as Storage from "./storage";
import { promptForUpdate, shellInfo } from "nsh/updater";
import { due, type Frequency } from "./schedule";

export const version = shellInfo().version ?? "dev";
const key = "gitui.update.lastAttempt";
let started = false;
export const checkingRelease = signal(false);

export async function openRepository(page?: "issues" | "releases") {
  const url = "https://github.com/" + repository + (page ? "/" + page : "");
  const result = await openUrl(url);
  if (!result.opened) throw Error("Could not open GitHub · " + url);
}

export async function checkRelease(chinese: boolean, quiet = false) {
  if (checkingRelease()) return;
  checkingRelease.set(true);
  try {
    // NSH 内置窗口不返回检查结果，记录尝试时间，离线时不在每次启动重试。
    if (!appInfo().development) await Storage.setItem(key, String(Date.now())).catch(() => {});
    await promptForUpdate({ locale: chinese ? "zh-CN" : "en", quiet });
  } finally {
    checkingRelease.set(false);
  }
}

export async function checkOnLaunch(mode: Frequency, chinese: boolean) {
  // Browser 会随窗口重建，模块生命周期才对应一次进程启动。
  if (started || appInfo().development) return;
  started = true;
  if (mode === "Never") return;
  const last = Number(await Storage.getItem(key).catch(() => null));
  if (due(mode, last, Date.now())) await checkRelease(chinese, true);
}
