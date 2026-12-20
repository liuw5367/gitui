import { promptForUpdate, shellInfo } from "nsh/updater";

export const version=shellInfo().version ?? "dev";

export function checkRelease(chinese:boolean) {
  return promptForUpdate({locale:chinese?"zh-CN":"en",quiet:false});
}
