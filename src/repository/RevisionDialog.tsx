import { cleanup, signal, View } from "nsh";
import { Input } from "nsh/base";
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
    if (!id || composing() || w.busy().includes(key) || (p.request.path !== undefined && !file))
      return;
    error.set("");
    void w.read(
      key,
      async (git) => {
        try {
          return { sha: await resolveCommit(git, id) };
        } catch (e) {
          return { error: String(e) };
        }
      },
      (result) => {
        if (w.revisionDialog() !== p.request || value().trim() !== id || path() !== file) return;
        if (result.error || !result.sha) {
          error.set(result.error || t("Unknown commit"));
          return;
        }
        close();
        p.request.apply(result.sha, file);
      },
    );
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View
        class="absolute self-center gap-3 shadow-lg"
        style={{ ...surface(), width: 460, maxWidth: "90%" }}
      >
        <Heading icon="GitCompare" text={t("Compare with Commit…")} />
        <View class="flex-row items-center gap-2">
          <Input
            autoFocus
            accessibilityLabel="Commit SHA"
            placeholder={t("SHA or ref")}
            style={{ ...dialogField(), flex: 1 }}
            value={value()}
            onChange={(e) => {
              value.set(e.value);
              error.set("");
            }}
            onCompositionChange={(e) => composing.set(e.composing)}
          />
          <MenuTrigger
            icon="GitBranch"
            accessibilityLabel="Select revision"
            items={w.refs().map((r) => ({ id: r.full, label: r.full }))}
            onSelect={(e) => {
              value.set(e.id);
              error.set("");
            }}
          />
        </View>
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
            disabled={!value().trim() || (p.request.path !== undefined && !path())}
            loading={w.busy().includes(key)}
            action={apply}
          />
        </View>
      </View>
    </>
  );
}
