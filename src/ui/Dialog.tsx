import { Dialog, DialogContent } from "nsh-ui";
import type { JSX } from "nsh/types";
import { colorScheme, View } from "nsh";
import { colors, layout } from "../design/theme";
import { Label, fieldStyle } from "./Controls";
import { Icon, type IconName } from "./Icon";

// 确认窗留出标题栏，选择器则由调用方按触发按钮定位。
export function surface(kind: "dialog" | "popover" | "panel" = "dialog") {
  return {
    backgroundColor: colors().canvas,
    borderWidth: 1,
    borderColor: colorScheme() === "dark" ? "#FFFFFF30" : "#15192324",
    borderRadius: kind === "popover" ? 11 : 14,
    ...(kind === "dialog"
      ? { top: layout.toolbar + 52, paddingHorizontal: 18, paddingVertical: 16 }
      : {}),
  };
}
export function shade() {
  return { backgroundColor: colorScheme() === "dark" ? "#00000054" : "#11182724" };
}
// 调用方按业务状态挂载弹窗。点遮罩和 Esc 只关闭，不触发主操作。
export function Modal(p: {
  label: string;
  width: number;
  testID?: string;
  close: () => void;
  children?: JSX.Element;
}) {
  return (
    <Dialog
      open
      accessibilityLabel={p.label}
      closeOnEscape
      closeOnBackdropPress
      onOpenChange={({ open }) => {
        if (!open) p.close();
      }}
    >
      <DialogContent
        placement="top"
        closeButton={false}
        overlayStyle={shade()}
        class="gap-3 shadow-lg"
        style={{
          ...surface("panel"),
          width: p.width,
          maxWidth: "95%",
          maxHeight: "78%",
          paddingHorizontal: 18,
          paddingVertical: 16,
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
export function dialogField() {
  return { ...fieldStyle("canvas"), borderColor: colors().line, borderWidth: 1, borderRadius: 7 };
}
export function Heading(p: { icon: IconName; text: string; tone?: "accent" | "negative" }) {
  return (
    <View class="flex-row items-center gap-2" style={{ flexShrink: 0 }}>
      <View
        class="items-center justify-center"
        style={{
          width: 26,
          height: 26,
          borderRadius: 7,
          backgroundColor: p.tone === "negative" ? colors().removal : colors().selected,
        }}
      >
        <Icon
          name={p.icon}
          color={p.tone === "negative" ? colors().negative : colors().accent}
          size={16}
        />
      </View>
      <Label bold size="title" text={p.text} grow />
    </View>
  );
}
