import { cleanup, signal, View } from "nsh";
import { Input } from "nsh/base";
import { shortSha } from "../git/parse";
import { resolveCommit } from "../git/history";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { dialogField, footer, Heading, shade, surface } from "../ui/Dialog";
import { MenuTrigger } from "../ui/MenuTrigger";
import { pickerEscape } from "../ui/listNavigation";
import type { Workbench } from "./workbench";

export function RevisionDialog(p: {
  w: Workbench;
  request: NonNullable<ReturnType<Workbench["revisionDialog"]>>;
}) {
  const w = p.w;
  const pair = p.request.source !== undefined;
  const source = signal(p.request.source ?? "");
  const value = signal("");
  const path = signal(p.request.path ?? "");
  const error = signal("");
  const key = "Comparison revision";
  const close = () => {
    if (w.revisionDialog() === p.request) w.revisionDialog.set(null);
  };
  const composing = pickerEscape(close);
  cleanup(() => w.cancel(key));
  function apply() {
    const id = value().trim();
    const file = path();
    const from = source().trim();
    if (pair && !from) return;
    if (!id || composing() || w.busy().includes(key) || (p.request.path !== undefined && !file))
      return;
    error.set("");
    void w.read(
      key,
      async (git) => {
        try {
          return {
            sha: await resolveCommit(git, id),
            from: pair ? await resolveCommit(git, from) : undefined,
          };
        } catch (e) {
          return { error: String(e) };
        }
      },
      (result) => {
        if (
          w.revisionDialog() !== p.request ||
          value().trim() !== id ||
          source().trim() !== from ||
          path() !== file
        )
          return;
        if (result.error || !result.sha) {
          error.set(result.error || t("Unknown commit"));
          return;
        }
        close();
        // 解析后保留用户选择的引用名；后续查询始终使用完整对象 ID。
        const name = (value: string, sha: string) =>
          value === sha ? shortSha(sha) : (w.refs().find((r) => r.full === value)?.name ?? value);
        p.request.apply(
          result.sha,
          file,
          name(id, result.sha),
          result.from ? { sha: result.from, label: name(from, result.from) } : undefined,
        );
      },
    );
  }
  function revisionField(field: typeof value, first: boolean) {
    return (
      <View class="flex-row items-center gap-2">
        <Input
          autoFocus={!first}
          accessibilityLabel={first ? "Source revision" : "Commit SHA"}
          placeholder={t("SHA or ref")}
          style={{ ...dialogField(), flex: 1 }}
          value={field()}
          onChange={(e) => {
            field.set(e.value);
            error.set("");
          }}
          onCompositionChange={(e) => composing.set(e.composing)}
        />
        <MenuTrigger
          icon="GitBranch"
          accessibilityLabel={first ? "Select source revision" : "Select revision"}
          items={w.refs().map((r) => ({ id: r.full, label: r.full }))}
          onSelect={(e) => {
            field.set(e.id);
            error.set("");
          }}
        />
      </View>
    );
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View
        class="absolute self-center gap-3 shadow-lg"
        style={{ ...surface(), width: 460, maxWidth: "90%" }}
      >
        <Heading icon="GitCompare" text={t(pair ? "Compare Revisions…" : "Compare with Commit…")} />
        <If when={pair}>
          <Label text={t("From revision")} size="meta" tone="muted" />
          {revisionField(source, true)}
          <Label text={t("To revision")} size="meta" tone="muted" />
        </If>
        {revisionField(value, false)}
        <If when={p.request.path !== undefined}>
          <Input
            onCompositionChange={(e) => composing.set(e.composing)}
            accessibilityLabel="Revision path"
            style={dialogField()}
            value={path()}
            onChange={(e) => path.set(e.value)}
          />
        </If>
        <If when={error()}>
          <Label text={error()} tone="negative" size="meta" />
        </If>
        <View class="flex-row items-center justify-end gap-2" style={footer()}>
          <Button dialog label="Cancel" action={close} />
          <Button
            dialog
            primary
            dialogKey="enter"
            dialogKeyDisabled={composing()}
            label="Compare"
            disabled={
              !value().trim() ||
              (pair && !source().trim()) ||
              (p.request.path !== undefined && !path())
            }
            loading={w.busy().includes(key)}
            action={apply}
          />
        </View>
      </View>
    </>
  );
}
