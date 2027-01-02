import { signal, Text, View } from "nsh";
import project from "../../../LICENSE?url";
import notices from "../../../THIRD_PARTY_NOTICES.md?url";
import pty from "../../../licenses/portable-pty-MIT.txt?url";
import channel from "../../../licenses/async-channel-MIT.txt?url";
import encoding from "../../../licenses/encoding_rs.txt?url";
import apache from "../../../licenses/NSH-APACHE-2.0.txt?url";
import icons from "../../ui/LUCIDE-LICENSE?url";
import { colors, focusRing, type } from "../../design/theme";
import { Selectable } from "../../ui/Copy";
import { Label } from "../../ui/Controls";
import { Icon } from "../../ui/Icon";
import { Spinner } from "../../ui/Spinner";
import { card } from "../card";
import { chinese, t } from "../i18n";

// 随包读取原始许可，离线也能查看。只有展开时才加载正文。
export function Licenses() {
  const text = signal("");
  const busy = signal(false);
  async function show() {
    if (text()) return text.set("");
    busy.set(true);
    try {
      const files = await Promise.all(
        [project, notices, apache, icons, pty, channel, encoding].map(async (url) => {
          const response = await fetch(url);
          if (!response.ok) throw Error(url);
          return response.text();
        }),
      );
      text.set(files.join("\n\n"));
    } catch (error) {
      text.set(
        (chinese() ? "无法读取许可文件" : "Could not load licenses") + " · " + String(error),
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={card()}>
      <View
        role="button"
        focusable
        disabled={busy()}
        focusVisibleStyle={focusRing()}
        accessibilityLabel={t(text() ? "Hide licenses" : "View licenses")}
        accessibilityState={{ expanded: !!text(), busy: busy() }}
        class="flex-row items-center gap-2 px-4 py-3 active:opacity-60"
        onPress={() => void show()}
      >
        <Icon name="FileText" size={15} color={colors().muted} />
        <Label
          grow
          bold
          text={chinese() ? "许可与第三方声明" : "Licenses and third-party notices"}
        />
        <If
          when={busy()}
          else={
            <Icon name={text() ? "ChevronDown" : "ChevronRight"} size={14} color={colors().muted} />
          }
        >
          <Spinner size={14} />
        </If>
      </View>
      <If when={text()}>
        <View
          testID="license-notices"
          class="px-4 py-3"
          style={{ borderTopWidth: 1, borderColor: colors().line }}
        >
          <Selectable>
            <Text style={{ color: colors().ink, fontSize: type.meta }}>{text()}</Text>
          </Selectable>
        </View>
      </If>
    </View>
  );
}
