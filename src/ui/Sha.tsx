import { signal, View } from "nsh";
import { Hint, Label } from "./Controls";
import { CopyButton, useCopy } from "./Copy";
import { shortSha } from "../git/parse";

// 历史行只复制完整 ID，详情中的短值保留展开行为。
export function HistorySha(p: { value: string }) {
  const copy = useCopy();
  const hovered = signal(false);
  return (
    <View
      role="button"
      accessibilityLabel={"Copy history SHA " + shortSha(p.value)}
      tooltip={<Hint label="Copy Commit Hash" />}
      class="justify-center active:opacity-60"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onPress={() => void copy(p.value)}
    >
      <Label text={shortSha(p.value)} mono size="small" tone={hovered() ? "ink" : "accent"} />
    </View>
  );
}

function ShortSha(p: { value: string }) {
  return <Label text={shortSha(p.value)} mono size="small" tone="accent" />;
}

export function Sha(p: { value: string; label?: string; tiny?: boolean; toggle?: () => void }) {
  return (
    <View class="flex-row items-center">
      <If when={p.toggle} else={<ShortSha value={p.value} />}>
        <View role="button" accessibilityLabel="Toggle full SHA" onPress={() => p.toggle?.()}>
          <ShortSha value={p.value} />
        </View>
      </If>
      <CopyButton tiny={p.tiny} label={p.label ?? "Copy Commit Hash"} text={p.value} />
    </View>
  );
}
