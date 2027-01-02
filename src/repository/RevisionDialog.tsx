import { cleanup, signal, View } from "nsh";
import { Field, FieldError, FieldLabel, Input } from "nsh-ui";
import { shortSha } from "../git/parse";
import { resolveCommit } from "../git/history";
import { t } from "../settings/i18n";
import { Button } from "../ui/Controls";
import { ModalFooter, ModalHeading, Modal } from "../ui/Dialog";
import { MenuTrigger } from "../ui/MenuTrigger";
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
  const errorField = signal<"from" | "to">("to");
  const key = "Comparison revision";
  const close = () => {
    if (w.revisionDialog() === p.request) w.revisionDialog.set(null);
  };
  const composing = signal(false);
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
        let resolvingSource = false;
        try {
          const sha = await resolveCommit(git, id);
          resolvingSource = pair;
          return {
            sha,
            from: pair ? await resolveCommit(git, from) : undefined,
          };
        } catch (e) {
          return { error: String(e), field: resolvingSource ? ("from" as const) : ("to" as const) };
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
          errorField.set(result.field ?? "to");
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
      <Field invalid={!!error() && errorField() === (first ? "from" : "to")} class="gap-1">
        <FieldLabel>{t(first ? "From revision" : pair ? "To revision" : "Revision")}</FieldLabel>
        <View class="flex-row items-center gap-2">
          <Input
            autoFocus={!first}
            accessibilityLabel={first ? "Source revision" : "Commit SHA"}
            placeholder={t("SHA or ref")}
            size="sm"
            class="flex-1"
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
        <If when={!!error() && errorField() === (first ? "from" : "to")}>
          <FieldError>{error()}</FieldError>
        </If>
      </Field>
    );
  }
  return (
    <Modal
      label={t(pair ? "Compare Revisions…" : "Compare with Commit…")}
      width={460}
      close={close}
      closeOnEscape={!composing()}
    >
      <ModalHeading
        icon="GitCompare"
        text={t(pair ? "Compare Revisions…" : "Compare with Commit…")}
      />
      <If when={pair}>{revisionField(source, true)}</If>
      {revisionField(value, false)}
      <If when={p.request.path !== undefined}>
        <Field class="gap-1">
          <FieldLabel>{t("Revision path")}</FieldLabel>
          <Input
            onCompositionChange={(e) => composing.set(e.composing)}
            accessibilityLabel="Revision path"
            size="sm"
            value={path()}
            onChange={(e) => path.set(e.value)}
          />
        </Field>
      </If>
      <ModalFooter class="flex-row items-center justify-end gap-2">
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
      </ModalFooter>
    </Modal>
  );
}
