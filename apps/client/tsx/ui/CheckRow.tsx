import { View } from "nsh";
import { Checkbox } from "nsh/base";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface CheckRowProps {
  /** 可见且供辅助技术读取的选项名称。 */
  label: string;
  /** TSX 页面持有并回写的选中状态。 */
  checked: boolean;
  /** 保留原生禁用状态和键盘行为。 */
  disabled?: boolean;
  /** 可选的 NSH 原生提示内容。 */
  tooltip?: JSX.Element;
  /** 触发原生复选控件时回传新状态。 */
  onChange: (checked: boolean) => void;
}

/** 共享复选行：沿用 NSH Checkbox 的键盘与无障碍语义。 */
export function CheckRow(props: CheckRowProps) {
  return (
    <Checkbox
      checked={props.checked}
      disabled={props.disabled}
      tooltip={props.tooltip}
      onChange={(event) => props.onChange(event.checked)}
      class="flex-row items-center gap-2 py-1"
      style={{ color: color("text") }}
      indicatorClass="h-4 w-4 rounded border checked:bg-primary checked:border-primary"
      indicatorStyle={{ backgroundColor: color("field"), borderColor: color("field-border") }}
    >
      <View class="flex-1"><AppText>{props.label}</AppText></View>
    </Checkbox>
  );
}
