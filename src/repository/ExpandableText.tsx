import { signal, Text, View } from "nsh";
import { uiFamily } from "../design/appearance";
import { colors, focusRing, type } from "../design/theme";
import { chinese } from "../settings/i18n";
import { Label } from "../ui/Controls";
import { Selectable } from "../ui/Copy";

// 提交标题、描述和分支共用末行链接。按完整宽度判断是否溢出，避免链接自身影响判断。
export function ExpandableText(p: {
  text: string;
  lines: number;
  expanded: boolean;
  toggle: () => void;
  title?: boolean;
  count?: number;
  overflow: (value: boolean) => void;
  showLink: boolean;
}) {
  const end = signal(0);
  const width = signal(0);
  const link = signal({ label: "", width: 0 });
  const style = () => ({
    fontFamily: uiFamily(),
    fontSize: p.title ? type.body : type.meta,
    fontWeight: p.title ? 600 : 400,
    color: p.count === undefined ? colors().ink : colors().accent,
  });
  // 原生省略模式会把超出行数的段落拼在末行。先保留可见段落，再由排版处理自动换行。
  const visibleText = () =>
    p.expanded || !p.text.includes("\n") ? p.text : p.text.split("\n", p.lines).join("\n");
  const label = () =>
    p.expanded
      ? chinese()
        ? "收起"
        : "Show less"
      : (chinese() ? "展开" : "Show more") + (p.count ? " (" + p.count + ")" : "");
  // 正文始终用满整行。链接按自身宽度测量，末行放不下时自然排到下一行。
  const inline = () => link().label === label() && end() + 5 + link().width <= width();
  return (
    <View onLayout={(e) => width.set(e.bounds.size.width)}>
      <Selectable>
        <Text
          style={{
            ...style(),
            numberOfLines: p.expanded ? undefined : p.lines,
            textOverflow: "ellipsis",
          }}
          onTextLayout={(e) => {
            const line = e.lines[e.lines.length - 1]?.bounds;
            end.set(line ? line.origin.x + line.size.width : 0);
          }}
        >
          {visibleText()}
        </Text>
      </Selectable>
      <If when={p.showLink}>
        <View
          role="button"
          focusable
          focusVisibleStyle={focusRing()}
          accessibilityLabel={label()}
          class="self-start active:opacity-60"
          style={inline() ? { position: "absolute", bottom: 0, left: end() + 5 } : {}}
          onLayout={(e) => {
            const size = e.bounds.size.width;
            if (link().label !== label() || link().width !== size)
              link.set({ label: label(), width: size });
          }}
          onPress={p.toggle}
        >
          <Label size="small" bold tone="accent" text={label()} />
        </View>
      </If>
      <View
        class="absolute inset-x-0"
        accessibilityElementsHidden
        style={{ top: 0, opacity: 0, height: 0, overflow: "hidden" }}
      >
        <Text
          style={{ ...style(), numberOfLines: p.lines + 1, flexShrink: 0 }}
          onTextLayout={(e) => p.overflow(e.lines.length > p.lines)}
        >
          {p.text}
        </Text>
      </View>
    </View>
  );
}
