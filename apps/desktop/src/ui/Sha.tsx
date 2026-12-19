import { View } from "nsh";
import { Label } from "./Controls";
import { CopyButton } from "./Copy";
import { shortSha } from "../git/parse";

export function Sha(p: { value:string; label?:string; toggle?:()=>void }) {
  return <View class="flex-row items-center">
    <If when={p.toggle} else={<Label text={shortSha(p.value)} mono size="small" tone="accent" />}>
      <View role="button" accessibilityLabel="Toggle full SHA" onPress={() => p.toggle?.()}>
        <Label text={shortSha(p.value)} mono size="small" tone="accent" />
      </View>
    </If>
    <CopyButton label={p.label ?? "Copy full SHA"} text={p.value} />
  </View>;
}
