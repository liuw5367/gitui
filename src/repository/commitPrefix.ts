export const prefixes = [
  ["feat", "Feature", "新功能"],
  ["fix", "Bug fix", "修复问题"],
  ["refactor", "Refactoring", "代码重构"],
  ["perf", "Performance", "性能优化"],
  ["style", "Code style", "代码格式"],
  ["docs", "Documentation", "文档修改"],
  ["test", "Tests", "测试相关"],
  ["build", "Build", "构建与依赖"],
  ["ci", "Continuous integration", "持续集成"],
  ["chore", "Maintenance", "其他维护"],
  ["revert", "Revert", "回退提交"],
] as const;
export function commitPrefix(text: string) {
  // 仅识别第一行开头的类型、可选括号范围和破坏性变更标记，冒号后最多吃掉一个空格。
  const match = /^([a-z]+)(\([^()\r\n]+\))?(!)?: ?/.exec(text);
  return match && prefixes.some(([id]) => id === match[1]) ? match : null;
}
export function withPrefix(text: string, id: string) {
  const before = commitPrefix(text);
  const body = text.slice(before?.[0].length ?? 0);
  if (!id) return body;
  if (before?.[1] === id || !prefixes.some(([type]) => type === id)) return text;
  return id + (before?.[2] ?? "") + (before?.[3] ?? "") + ": " + body;
}
