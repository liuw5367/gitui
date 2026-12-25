import { Button } from "../Controls";

// 开/关状态由按钮着色和标签共同表达，点击后持久化到共享代码显示偏好。
export function WrapButton(p: { wrap: boolean; toggle: () => void }) {
  return (
    <Button
      compact
      label={p.wrap ? "Soft wrap on" : "Soft wrap off"}
      icon="WrapText"
      selected={p.wrap}
      action={p.toggle}
    />
  );
}
