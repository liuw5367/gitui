import { Button } from "../Controls";

// 开/关状态由按钮着色和标签共同表达，点击后持久化到共享代码显示偏好。
export function WrapButton(p: { wrap: boolean; toggle: () => void; disabled?: boolean }) {
  return (
    <Button
      compact
      label={p.wrap ? "Soft Wrap on" : "Soft Wrap off"}
      icon="WrapText"
      selected={p.wrap}
      disabled={p.disabled}
      action={p.toggle}
    />
  );
}
