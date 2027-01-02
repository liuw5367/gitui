import { View } from "nsh";
import { Button } from "../Controls";
import { colors } from "../../design/theme";

const icons = { Code: "Pencil", Split: "Columns2", Preview: "Eye" } as const;
export type DocumentMode = keyof typeof icons;
export function DocumentModes(p: {
  mode: DocumentMode;
  wide: boolean;
  editable?: boolean;
  change: (mode: DocumentMode) => void;
}) {
  // 只读文档不能编辑源码，只保留分栏和预览切换。
  const modes = (Object.keys(icons) as DocumentMode[]).filter(
    (mode) => p.editable !== false || mode !== "Code",
  );
  return (
    <View class="flex-row items-center px-1" style={{ flexShrink: 0 }}>
      <View class="mx-1" style={{ width: 1, height: 14, backgroundColor: colors().line }} />
      <Each of={modes}>
        {(item) => (
          <If when={p.wide || item() !== "Split"}>
            <Button
              compact
              small
              icon={icons[item()]}
              label={item()}
              selected={item() === (p.mode === "Split" && !p.wide ? "Code" : p.mode)}
              action={() => p.change(item())}
            />
          </If>
        )}
      </Each>
    </View>
  );
}
