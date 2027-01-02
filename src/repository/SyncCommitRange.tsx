import type { previewSync } from "../git/sync";
import { t } from "../settings/i18n";
import { Label } from "../ui/Controls";
import { CommitPreview } from "./CommitPreview";

export function SyncCommitRange(p: {
  data: Awaited<ReturnType<typeof previewSync>>;
  tracking: boolean;
  force: boolean;
}) {
  return (
    <>
      <If
        when={p.tracking}
        else={<Label text={t("Latest local commit")} tone="accent" bold size="meta" />}
      >
        <Label
          text={t("Local only") + " · " + (p.data.counts[0] || "0")}
          tone="accent"
          bold
          size="meta"
        />
      </If>
      {/* 双方没有独有提交时，tips 是共同提交，不能归入本地独有列表。 */}
      <If when={p.data.tips.length}>
        <Label text={t("Shared commit")} tone="muted" bold size="meta" />
        <CommitPreview rows={p.data.tips} />
      </If>
      <If when={p.data.outgoing.length}>
        <CommitPreview rows={p.data.outgoing} />
      </If>
      <If when={p.tracking}>
        <Label
          text={
            t(p.force ? "Remote commits to replace" : "Remote only") +
            " · " +
            (p.data.counts[1] || "0")
          }
          tone={p.force ? "negative" : "modified"}
          bold
          size="meta"
        />
        <If when={p.data.incoming.length}>
          <CommitPreview rows={p.data.incoming} />
        </If>
      </If>
    </>
  );
}
