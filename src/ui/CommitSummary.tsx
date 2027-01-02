import { View } from "nsh";
import { shortSha } from "../git/parse";
import { formatDate } from "../settings/format";
import { CopyButton, Selectable } from "./Copy";
import { Label } from "./Controls";

// 提交预览保留完整信息，长标题、作者和路径可选择复制。
export function CommitSummary(p: {
  sha: string;
  title: string;
  author: string;
  time: number;
  path?: string;
}) {
  return (
    <View class="gap-2">
      <View class="flex-row items-center gap-2">
        <Label mono grow text={shortSha(p.sha)} tone="accent" />
        <CopyButton text={p.sha} label="Copy blame SHA" />
      </View>
      <Selectable>
        <Label bold wrap text={p.title} />
        <Label wrap text={p.author + " · " + formatDate(p.time, true)} size="meta" />
        <If when={p.path}>
          <Label wrap text={p.path ?? ""} size="meta" tone="muted" />
        </If>
      </Selectable>
    </View>
  );
}
