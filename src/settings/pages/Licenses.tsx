import { signal, Text, View } from "nsh";
import project from "../../../LICENSE?url";
import notices from "../../../THIRD_PARTY_NOTICES.md?url";
import apache from "../../../licenses/NSH-APACHE-2.0.txt?url";
import sdk from "../../../licenses/NSH-UI-SDK-NOTICE.txt?url";
import icons from "../../ui/LUCIDE-LICENSE?url";
import { colors, type } from "../../design/theme";
import { Selectable } from "../../ui/Copy";
import { Button } from "../../ui/Controls";
import { chinese } from "../i18n";

// 随包读取原始许可，离线也能查看。只有展开时才加载正文。
export function Licenses() {
  const text = signal("");
  const busy = signal(false);
  async function show() {
    if (text()) return text.set("");
    busy.set(true);
    try {
      const files = await Promise.all(
        [project, notices, apache, sdk, icons].map(async (url) => {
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
    <View class="gap-2">
      <View class="flex-row">
        <Button
          label={text() ? "Hide licenses" : "View licenses"}
          disabled={busy()}
          action={() => void show()}
        />
      </View>
      <If when={text()}>
        <Selectable>
          <Text style={{ color: colors().ink, fontSize: type.meta }}>{text()}</Text>
        </Selectable>
      </If>
    </View>
  );
}
