import { pickerEscape } from "../ui/listNavigation";
import { Heading, surface, shade, footer, dialogField } from "../ui/Dialog";
import { signal, View } from "nsh";
import { Input } from "nsh/base";
import { changeRemote } from "../git/remotes";
import { Button, Label } from "../ui/Controls";
import { t } from "../settings/i18n";
import type { Workbench } from "./workbench";

export function RemoteDialog(p: {
  w: Workbench;
  request: NonNullable<ReturnType<Workbench["remoteDialog"]>>;
}) {
  const { remote, remove } = p.request;
  const url = signal(remote.fetch[0] ?? "");
  const close = () => p.w.remoteDialog.set(null);
  const composing = pickerEscape(close);
  const disabled = () =>
    !!p.w.writing() || p.w.busy().includes("Changes") || (!remove && !url().trim());
  function submit() {
    if (disabled()) return;
    close();
    void p.w.write(
      remove ? "Remove remote" : "Edit remote",
      async (git) => {
        try {
          await changeRemote(git, remote, remove, url().trim());
        } catch {
          throw Error(t("Remote update did not complete. Refresh and check the saved URLs."));
        }
      },
      true,
    );
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View class="absolute self-center gap-3 shadow-lg" style={{ ...surface(), width: 460 }}>
        <Heading
          icon="Cloud"
          text={t(remove ? "Remove remote" : "Edit remote URL") + " · " + remote.name}
        />
        <If
          when={!remove}
          else={
            <Label
              text={t("Remove local remote configuration and tracking branches?")}
              tone="negative"
            />
          }
        >
          <Label text={t("Remote URL")} size="meta" />
          <Input
            autoFocus
            selectTextOnFocus
            onCompositionChange={(e) => composing.set(e.composing)}
            onSubmit={() => {
              if (!composing() && !remove) submit();
            }}
            accessibilityLabel="Remote URL"
            style={dialogField()}
            value={url()}
            onChange={(e) => url.set(e.value)}
          />
          <If when={remote.fetch.length > 1 || remote.push.length > 1}>
            <Label text={t("Other URLs stay unchanged.")} size="meta" tone="muted" />
          </If>
        </If>
        <View class="flex-row justify-end items-center gap-2" style={footer()}>
          <Button dialog label="Cancel" action={close} />
          <Button
            dialog
            primary
            label={remove ? "Remove remote" : "Save"}
            disabled={disabled()}
            action={submit}
          />
        </View>
      </View>
    </>
  );
}
