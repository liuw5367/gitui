import { Label } from "../Controls";

// 文件行省略零值，提交汇总始终展示两侧计数。
export function ChangeStats(p: { added?: number; deleted?: number; summary?: boolean }) {
  return (
    <>
      <If when={p.summary || !!p.added}>
        <Label text={"+" + (p.added ?? 0)} tone="positive" size="small" mono />
      </If>
      <If when={p.summary || !!p.deleted}>
        <Label text={"−" + (p.deleted ?? 0)} tone="negative" size="small" mono />
      </If>
    </>
  );
}
