import { View } from "nsh";
import { Label } from "./Controls";
import { CopyButton } from "./Copy";
import { shortSha } from "../git/parse";

// 列表只展示短值，详情与工具栏才提供复制操作。
export function ShortSha(p: { value: string }) {
  return <Label text={shortSha(p.value)} mono size="small" tone="accent" />;
}

export function Sha(p: { value: string; label?: string; toggle?: () => void }) {
  return (
    <View class="flex-row items-center">
      <If when={p.toggle} else={<ShortSha value={p.value} />}>
        <View role="button" accessibilityLabel="Toggle full SHA" onPress={() => p.toggle?.()}>
          <ShortSha value={p.value} />
        </View>
      </If>
      <CopyButton label={p.label ?? "Copy full SHA"} text={p.value} />
    </View>
  );
}
