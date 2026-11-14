import { signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { changeRemote } from "../git/remotes";
import { Button, fieldStyle, Label } from "../ui/Controls";
import { t } from "../settings/i18n";
import type { Workbench } from "./workbench";

export function RemoteDialog(p: {
  w: Workbench;
  request: NonNullable<ReturnType<Workbench["remoteDialog"]>>;
}) {
  const { remote, remove } = p.request;
  const url = signal(remote.fetch[0] ?? "");
  const close = () => p.w.remoteDialog.set(null);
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
      <View class="absolute inset-0 bg-black/10" onPress={close} />
      <View
        class="absolute self-center gap-3 p-4 rounded-xl shadow-lg"
        style={{
          top: 52,
          width: 460,
          backgroundColor: colors().canvas,
          borderWidth: 1,
          borderColor: colors().line,
        }}
      >
        <Label
          text={t(remove ? "Remove remote" : "Edit remote URL") + " · " + remote.name}
          bold
          size="title"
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
            accessibilityLabel="Remote URL"
            style={fieldStyle()}
            value={url()}
            onChange={(e) => url.set(e.value)}
          />
          <If when={remote.fetch.length > 1 || remote.push.length > 1}>
            <Label text={t("Other URLs stay unchanged.")} size="meta" tone="muted" />
          </If>
        </If>
        <View class="flex-row justify-end gap-2">
          <Button label="Cancel" action={close} />
          <Button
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
