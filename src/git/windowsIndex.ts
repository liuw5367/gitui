// NSH 不能为单次 spawn 设置环境变量。借用 Git for Windows 自带的 sh，
// 固定别名只负责索引操作。Git 自动将后续 argv 作为 "$@" 传给函数，保留 stdin。
const operations = {
  git: 'export GIT_INDEX_FILE="$1" && shift && exec git "$@"',
  snapshot:
    'if test -L "$1"; then exit 1; elif test -f "$1"; then cp -- "$1" "$2" && echo copied; elif test ! -e "$1"; then echo missing; else exit 1; fi',
  lock: 'if test -e "$1" || test -L "$1"; then echo locked; else echo free; fi',
  clean: 'rm -f -- "$1" "$1.lock"',
};
export function indexArgs(operation: keyof typeof operations, ...args: string[]) {
  return [
    "-c",
    "alias.zars-index=!f() { " + operations[operation] + "; }; f",
    "zars-index",
    ...args,
  ];
}
