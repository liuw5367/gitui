import { View } from "nsh";
import { Label } from "./Controls";
import { CopyButton } from "./Copy";
import { shortSha } from "../git/parse";

export function Sha(p: { value:string; label?:string }) {
  return <View class="flex-row items-center">
    <Label text={shortSha(p.value)} mono size="small" tone="accent" />
    <CopyButton label={p.label ?? "Copy full SHA"} text={p.value} />
  </View>;
}
