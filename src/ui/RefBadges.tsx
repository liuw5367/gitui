import type { ContextMenuEvent } from "nsh/types";
import { MenuTrigger } from "./MenuTrigger";
import { useCopy } from "./Copy";
import { colorScheme, computed, Text, View } from "nsh";
import { uiFamily } from "../design/appearance";
import { colors, type } from "../design/theme";
import type { Ref } from "../git/refs";
import { Hint, Label } from "./Controls";
import { Icon } from "./Icon";

// 每组依次为浅色文字、浅色背景、深色文字、深色背景。
const branchColors = [
  ["#195AA6", "#DCEBFF", "#98C8FF", "#193A61"],
  ["#156445", "#D4F3E4", "#8DE5BB", "#164736"],
  ["#7540A5", "#F0E2FF", "#D6B0FF", "#442A62"],
  ["#A03360", "#FFE1EF", "#FFAECF", "#5C243E"],
  ["#006679", "#D5F2F7", "#83DEEE", "#144651"],
  ["#4C4BB3", "#E5E5FF", "#BEBBFF", "#33336A"],
  ["#92602C", "#FBE6D6", "#FFC599", "#57341C"],
  ["#466616", "#E5F3D0", "#BFDF8B", "#334A19"],
];
const tagColors = ["#835000", "#FFEBB8", "#FFDA81", "#513D0E"];

type Badge = Pick<Ref, "name" | "full" | "kind"> & {
  slot?: number;
  trackingRef?: string;
  mergedRemote?: string;
};
function branchColor(full: string) {
  // 用完整引用名稳定分配颜色，翻页、筛选或切换主题不会改变所属色系。
  let value = 0;
  for (let i = 0; i < full.length; i++) value = (Math.imul(value, 31) + full.charCodeAt(i)) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) % branchColors.length;
}

export function groupBadges(refs: Ref[]) {
  const result = new Map<string, Badge[]>();
  // for-each-ref 按完整名称排序。每轮先用完全部颜色，再允许复用。
  const used = new Set<number>();
  for (const ref of refs) {
    const items = result.get(ref.sha) ?? [];
    let badge: Badge = ref;
    if (ref.kind !== "Tags") {
      if (used.size === branchColors.length) used.clear();
      let slot = branchColor(ref.full);
      while (used.has(slot)) slot = (slot + 1) % branchColors.length;
      used.add(slot);
      badge = {
        name: ref.name,
        full: ref.full,
        kind: ref.kind,
        trackingRef: ref.trackingRef,
        slot,
      };
    }
    if (ref.current) items.unshift(badge);
    else items.push(badge);
    result.set(ref.sha, items);
  }
  for (const [sha, items] of result) {
    const remotes = new Set(
      items.filter((item) => item.kind === "Remotes").map((item) => item.full),
    );
    const merged = new Set<string>();
    const badges = items.map((item) => {
      const remote = item.trackingRef;
      if (item.kind !== "Local" || !remote || !remotes.has(remote) || merged.has(remote))
        return item;
      merged.add(remote);
      return { ...item, mergedRemote: remote };
    });
    if (merged.size)
      result.set(
        sha,
        badges.filter((item) => item.kind !== "Remotes" || !merged.has(item.full)),
      );
  }
  return result;
}

export function visibleBadges(items: Badge[], wide: boolean) {
  const branch = items.find((r) => r.kind !== "Tags");
  const tag = items.find((r) => r.kind === "Tags");
  const visible: Badge[] = [];
  if (branch) visible.push(branch);
  if (tag) visible.push(tag);
  if (wide && visible.length === 1 && items.length > 1) visible.push(items[1]);
  return visible;
}

// 分支前缀通常相同，窄标签优先显示能区分任务的末段，完整引用仍在提示和菜单中。
export function badgeName(ref: Badge, compact: boolean) {
  const name = ref.kind === "Remotes" ? ref.name.slice(ref.name.indexOf("/") + 1) : ref.name;
  const limit = compact ? (ref.kind === "Tags" ? 10 : 8) : 13;
  if (Array.from(name).length <= limit) return name;
  const last = name.slice(name.lastIndexOf("/") + 1);
  if (last !== name && Array.from(last).length <= limit) return last;
  const chars = Array.from(name);
  return chars.slice(0, compact ? 1 : 4).join("") + "…" + chars.slice(compact ? -4 : -8).join("");
}
export function RefBadges(p: {
  lane?: number;
  narrow?: boolean;
  items: Badge[];
  wide: boolean;
  head: boolean;
  showHistory?: (full: string) => void;
  context?: (full: string, remote: string | undefined, e: ContextMenuEvent) => void;
}) {
  const visible = computed(() => visibleBadges(p.items, p.wide).slice(0, p.narrow ? 1 : 2));
  const copy = useCopy();
  const extra = () => p.items.length - visible().length;
  const index = () => (colorScheme() === "dark" ? 2 : 0);
  const names = () =>
    [
      ...(p.head ? ["HEAD"] : []),
      ...p.items.flatMap((r) => (r.mergedRemote ? [r.full, r.mergedRemote] : [r.full])),
    ].join(", ");
  return (
    <View class="flex-row items-center gap-1" tooltip={<Hint literal label={names()} />}>
      <If when={p.head}>
        <View
          class="rounded px-1 py-0.5"
          accessibilityLabel="Current HEAD"
          style={{ backgroundColor: colors().ink }}
        >
          <Label text="HEAD" size="small" tone="canvas" bold />
        </View>
      </If>
      <Each of={visible()}>
        {(ref, i) => {
          const palette = () => {
            if (ref().kind === "Tags") return tagColors;
            // 可见主引用跟随图线色系，隐藏图时继续使用稳定的引用色。
            const first = p.lane === undefined ? p.items[0].slot : p.lane % branchColors.length;
            let slot = (!i() ? first : ref().slot) ?? branchColor(ref().full);
            // 同行两条分支散列碰撞时，将第二条挪到相邻色。
            if (i() && slot === first) slot = (slot + 1) % branchColors.length;
            return branchColors[slot];
          };
          return (
            <View
              class="flex-row items-center gap-1 rounded px-1 py-0.5"
              role={p.showHistory ? "button" : undefined}
              onPress={p.showHistory ? () => p.showHistory?.(ref().full) : undefined}
              onContextMenu={
                p.context ? (e) => p.context?.(ref().full, ref().mergedRemote, e) : undefined
              }
              accessibilityLabel={
                ref().mergedRemote ? ref().full + " · " + ref().mergedRemote : ref().full
              }
              style={{
                maxWidth: p.wide
                  ? visible().length > 1
                    ? 90
                    : 124
                  : visible().length > 1
                    ? ref().kind === "Tags"
                      ? 80
                      : 62
                    : 88,
                backgroundColor: palette()[index() + 1],
              }}
            >
              <If when={ref().mergedRemote && !p.narrow}>
                <Icon name="Cloud" size={11} color={palette()[index()]} />
              </If>
              <If when={!p.narrow || ref().kind === "Tags"}>
                <Icon
                  name={
                    ref().kind === "Tags" ? "Tag" : ref().kind === "Remotes" ? "Cloud" : "GitBranch"
                  }
                  size={11}
                  color={palette()[index()]}
                />
              </If>
              <Text
                style={{
                  color: palette()[index()],
                  fontFamily: uiFamily(),
                  fontSize: type.small,
                  fontWeight: 600,
                  flexShrink: 1,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {badgeName(ref(), !p.wide || visible().length > 1)}
              </Text>
            </View>
          );
        }}
      </Each>
      <If when={extra() > 0}>
        <MenuTrigger
          small
          text={"+" + extra()}
          tone="muted"
          accessibilityLabel="Copy reference"
          items={p.items
            .flatMap((r) => (r.mergedRemote ? [r.full, r.mergedRemote] : [r.full]))
            .map((id) => ({ id, label: id }))}
          onSelect={(e) => void copy(e.id)}
        />
      </If>
    </View>
  );
}
