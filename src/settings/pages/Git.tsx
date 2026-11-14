import { Scroll, View } from "nsh";
import { colors } from "../../design/theme";
import { Label, Segments } from "../../ui/Controls";
import { chinese as zh } from "../i18n";
import type { GitPreferences } from "../git";

export function GitPage(p: { value: GitPreferences; change: (git: GitPreferences) => void }) {
  const patch = (v: Partial<GitPreferences>) => p.change({ ...p.value, ...v });
  function toggle(key: "autoStash" | "reopen" | "clearMessage", en: string, cn: string) {
    return (
      <View class="flex-row items-center">
        <Label grow text={zh() ? cn : en} />
        <View style={{ width: 132 }}>
          <Segments
            label={en}
            options={["Off", "On"]}
            value={p.value[key] ? "On" : "Off"}
            change={(v) => patch({ [key]: v === "On" })}
          />
        </View>
      </View>
    );
  }
  return (
    <Scroll class="flex-1">
      <View class="gap-3">
        <View class="gap-3 p-3 rounded-lg" style={{ backgroundColor: colors().canvas }}>
          {toggle("reopen", "Reopen last repository", "启动时打开上次仓库")}
          {toggle("autoStash", "Auto stash by default", "默认自动储藏并恢复")}
          <Label
            size="meta"
            tone="muted"
            text={
              zh()
                ? "仅影响支持自动储藏的操作，可在确认时单独调整。"
                : "For supported operations. Review before confirming."
            }
          />
        </View>
        <View class="gap-3 p-3 rounded-lg" style={{ backgroundColor: colors().canvas }}>
          <Label bold text={zh() ? "新仓库的默认文件管理方式" : "Default for new repositories"} />
          <Segments
            label="Default file management"
            options={["Changelists", "Git Staging Area"]}
            value={p.value.staging ? "Git Staging Area" : "Changelists"}
            change={(v) => patch({ staging: v === "Git Staging Area" })}
          />
          {toggle("clearMessage", "Clear message after commit", "提交后清空提交信息")}
          <View class="flex-row items-center">
            <Label grow text={zh() ? "最近提交信息数量" : "Recent messages"} />
            <View style={{ width: 192 }}>
              <Segments
                label="Message count"
                options={["10", "20", "50"]}
                value={String(p.value.recent)}
                change={(v) => patch({ recent: Number(v) })}
              />
            </View>
          </View>
        </View>
      </View>
    </Scroll>
  );
}
