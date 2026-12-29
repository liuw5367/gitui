import { windowsPromptHelper } from "./windowsPrompt";
import { redactArgument } from "./commandLog";
// 追加到用户的凭据助手之后，仅响应 Git 的 get 请求。账号和口令通过管道传递，
// 不进入参数、环境变量、应用状态或日志，是否保存仍由已有助手决定。
export const promptScript = String.raw`
ObjC.import("Foundation");
function run(args) {
  if (args[0] !== "get") return;
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
  const lines = text.split("\n");
  function field(name) {
    const prefix = name + "=";
    const line = lines.find(item => item.startsWith(prefix));
    return line ? line.slice(prefix.length) : "";
  }
  const protocol = field("protocol"), host = field("host");
  if ((protocol !== "https" && protocol !== "http") || !host || host.includes("@") || host.includes("\r")) return;
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  const zh = ObjC.unwrap($.NSLocale.preferredLanguages.firstObject).startsWith("zh");
  function ask(label, hidden) {
    const warning = protocol === "http" ? (zh ? "未加密连接\n" : "Unencrypted connection\n") : "";
    const result = app.displayDialog(warning + protocol + "://" + host + "\n" + label, {
      withTitle: "Git", defaultAnswer: "", hiddenAnswer: hidden, givingUpAfter: 90
    });
    const value = result.textReturned;
    if (result.gaveUp || !value || value.includes("\r") || value.includes("\n") || value.includes("\0")) throw Error();
    return value;
  }
  try {
    const username = field("username") || ask(zh ? "用户名" : "Username", false);
    const password = field("password") || ask(zh ? "密码或访问令牌" : "Password or access token", true);
    return "username=" + username + "\npassword=" + password;
  } catch (_) {
    return "quit=true";
  }
}
`;

// Git 以 shell 调用固定的 helper，并把 get/store/erase 作为最后一个参数。
export const promptHelper =
  "!/usr/bin/osascript -l JavaScript -e '" + promptScript.replaceAll("'", "'\\''") + "' --";
export const remoteOperation = (operation: string) =>
  ["fetch", "pull", "push", "submodule", "ls-remote"].includes(operation);
export function cleanRemoteMessage(value: string) {
  return redactArgument(
    value
      .replaceAll(promptHelper, "Git authentication dialog")
      .replaceAll(windowsPromptHelper, "Git authentication dialog"),
  );
}
