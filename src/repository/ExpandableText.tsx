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
  // 取原生换行结果，前几行保持原宽，只有末行和展开链接共用一行。
  const preview = signal({ head: "", tail: "" });
  const collapsed = () => p.showLink && !p.expanded;
  const label = () =>
    p.expanded
      ? chinese()
        ? "收起"
        : "Show less"
      : (chinese() ? "展开" : "Show more") + (p.count ? " (" + p.count + ")" : "");
  const inline = () =>
    p.expanded && link().label === label() && end() + 5 + link().width <= width();
  return (
    <View onLayout={(e) => width.set(e.bounds.size.width)}>
      <Selectable>
        <View>
          <If when={collapsed() && !!preview().head}>
            <Text style={style()}>{preview().head}</Text>
          </If>
          <View class={collapsed() ? "flex-row items-end gap-1" : ""}>
            <Text
              style={{
                ...style(),
                flexShrink: 1,
                numberOfLines: p.expanded ? undefined : collapsed() ? 1 : p.lines,
                textOverflow: "ellipsis",
              }}
              onTextLayout={(e) => {
                if (!p.expanded) return;
                const line = e.lines[e.lines.length - 1]?.bounds;
                end.set(line ? line.origin.x + line.size.width : 0);
              }}
            >
              {collapsed() ? preview().tail || p.text : p.text}
            </Text>
            <If when={p.showLink}>
              <View
                role="button"
                focusable
                focusVisibleStyle={focusRing()}
                accessibilityLabel={label()}
                class="self-start shrink-0 active:opacity-60"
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
          </View>
        </View>
      </Selectable>
      <View
        class="absolute inset-x-0"
        accessibilityElementsHidden
        style={{ top: 0, opacity: 0, height: 0, overflow: "hidden" }}
      >
        <Text
          style={{ ...style(), numberOfLines: p.lines + 1, flexShrink: 0 }}
          onTextLayout={(e) => {
            const overflow = e.lines.length > p.lines;
            const lines = e.lines.slice(0, p.lines).map((line) => line.text.trimEnd());
            const tail = overflow ? lines.pop() + "…" : "";
            const head = overflow ? lines.join("\n") : "";
            if (preview().head !== head || preview().tail !== tail) preview.set({ head, tail });
            p.overflow(overflow);
          }}
        >
          {p.text}
        </Text>
      </View>
    </View>
  );
}
