import { errorHint } from "../git/errors";
import { CopyButton, Selectable } from "./Copy";
import { chinese } from "../settings/i18n";
import { uiFamily } from "../design/appearance";
import { Text, View } from "nsh";
import { colors, type } from "../design/theme";
import { Label } from "./Controls";

export function ErrorDetails(p: { title: string; message: string }) {
  return (
    <View class="gap-1.5">
      <View class="flex-row items-center gap-2">
        <Label text={p.title} tone="negative" size="meta" bold grow />
        <CopyButton text={p.message} label="Copy error" />
      </View>
      <If when={errorHint(p.message, chinese())}>
        {(hint) => (
          <Text style={{ color: colors().ink, fontSize: type.body, fontFamily: uiFamily() }}>
            {hint()}
          </Text>
        )}
      </If>
      <View
        class="p-2.5 rounded-md"
        style={{
          backgroundColor: colors().sidebar,
          borderWidth: 1,
          borderColor: colors().line,
        }}
      >
        <Selectable>
          <Text
            style={{
              color: colors().ink,
              fontFamily: uiFamily(),
              fontSize: type.meta,
            }}
          >
            {p.message}
          </Text>
        </Selectable>
      </View>
    </View>
  );
}
