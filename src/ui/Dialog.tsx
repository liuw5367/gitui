import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "nsh-ui";
import type { JSX } from "nsh/types";
import { Scroll, token, View } from "nsh";
import { colors, layout } from "../design/theme";
import { Label } from "./Controls";
import { Icon, type IconName } from "./Icon";

// 确认窗留出标题栏，选择器则由调用方按触发按钮定位。
export function surface(kind: "popover" | "panel") {
  const popover = kind === "popover";
  return {
    backgroundColor: popover ? token("popover") : colors().canvas,
    borderWidth: 1,
    borderColor: popover ? token("popover-border") : colors().line,
    borderRadius: popover ? token("popover-radius") : token("card-radius"),
  };
}
export function shade() {
  return { backgroundColor: token("dialog-overlay") };
}
// 调用方按业务状态挂载弹窗。点遮罩和 Esc 只关闭，不触发主操作。
export function Modal(p: {
  label: string;
  width: number;
  testID?: string;
  closeOnEscape?: boolean;
  closeOnBackdropPress?: boolean;
  close: () => void;
  children?: JSX.Element;
}) {
  // 由输入控件显式申请焦点，避免不可用的主操作让回车触发取消。
  return (
    <Dialog
      open
      autoFocus={false}
      accessibilityLabel={p.label}
      closeOnEscape={p.closeOnEscape !== false}
      closeOnBackdropPress={p.closeOnBackdropPress !== false}
      onOpenChange={({ open }) => {
        if (!open) p.close();
      }}
    >
      <DialogContent
        placement="top"
        closeButton={false}
        style={{
          width: p.width,
          maxWidth: "95%",
          maxHeight: "78%",
        }}
      >
        <View testID={p.testID} class="gap-3 shrink">
          {p.children}
        </View>
      </DialogContent>
    </Dialog>
  );
}
export function footer() {
  return { borderTopWidth: 1, borderColor: colors().line, paddingTop: 10, flexShrink: 0 };
}
export function ModalFooter(p: { class?: string; children?: JSX.Element }) {
  return (
    <DialogFooter class={p.class ?? "flex-row justify-end items-center gap-2"} style={footer()}>
      {p.children}
    </DialogFooter>
  );
}
export function ModalBody(p: { children?: JSX.Element }) {
  return (
    <Scroll class="shrink">
      <View class="gap-3">{p.children}</View>
    </Scroll>
  );
}
export function ModalHeading(p: { icon: IconName; text: string; tone?: "accent" | "negative" }) {
  return (
    <DialogHeader class="flex-row items-center gap-2" style={{ flexShrink: 0 }}>
      <HeadingIcon icon={p.icon} tone={p.tone} />
      <DialogTitle class="flex-1">{p.text}</DialogTitle>
    </DialogHeader>
  );
}
function HeadingIcon(p: { icon: IconName; tone?: "accent" | "negative" }) {
  return (
    <View
      class="items-center justify-center"
      style={{
        width: 26,
        height: 26,
        borderRadius: layout.radius,
        backgroundColor: p.tone === "negative" ? colors().removal : colors().selected,
      }}
    >
      <Icon
        name={p.icon}
        color={p.tone === "negative" ? colors().negative : colors().accent}
        size={16}
      />
    </View>
  );
}
export function Heading(p: { icon: IconName; text: string; tone?: "accent" | "negative" }) {
  return (
    <View class="flex-row items-center gap-2" style={{ flexShrink: 0 }}>
      <HeadingIcon icon={p.icon} tone={p.tone} />
      <Label bold size="title" text={p.text} grow />
    </View>
  );
}
