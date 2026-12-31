import { RadioGroup, RadioGroupItem } from "nsh-ui";
import { t } from "../i18n";
import { Switch } from "nsh-ui";
import { Scroll, View } from "nsh";
import { Label, Segments } from "../../ui/Controls";
import { chinese as zh } from "../i18n";
import type { GitPreferences } from "../git";
import { card } from "../card";

export function FileManagementChoice(p: { staging: boolean; change: (staging: boolean) => void }) {
  return (
    <RadioGroup
      class="flex-row gap-4"
      size="sm"
      accessibilityLabel="Default file management"
      value={p.staging ? "index" : "lists"}
      onChange={(e) => p.change(e.value === "index")}
    >
      <RadioGroupItem value="lists" accessibilityLabel="Changelists">
        {t("Changelists")}
      </RadioGroupItem>
      <RadioGroupItem value="index" accessibilityLabel="Git Staging Area">
        {t("Git Staging Area")}
      </RadioGroupItem>
    </RadioGroup>
  );
}
export function GitPage(p: { value: GitPreferences; change: (git: GitPreferences) => void }) {
  const patch = (v: Partial<GitPreferences>) => p.change({ ...p.value, ...v });
  function toggle(
    key: "loadTemplate" | "autoStash" | "clearMessage" | "autoAdvance" | "openCommitDiff",
    en: string,
    cn: string,
  ) {
    return (
      <View class="flex-row items-center">
        <Label grow text={zh() ? cn : en} />
        <Switch
          size="sm"
          accessibilityLabel={en}
          checked={p.value[key]}
          onChange={(e) => patch({ [key]: e.checked })}
        />
      </View>
    );
  }
  return (
    <Scroll class="flex-1" style={{ marginRight: -20 }}>
      <View class="gap-3" style={{ paddingRight: 20 }}>
        <View class="gap-3 p-3" style={card()}>
          {toggle(
            "openCommitDiff",
            "Open diff when selecting a commit",
            "选择提交时自动打开文件差异",
          )}
          {toggle("autoStash", "Auto stash by default", "默认自动储藏并恢复")}
          <Label
            size="meta"
            tone="muted"
            text={
              zh()
                ? "直接执行的操作自动储藏并恢复；确认窗仍默认勾选，可单独取消。"
                : "Direct operations stash and restore automatically. Dialogs stay checked and can opt out."
            }
          />
        </View>
        <View class="gap-3 p-3" style={card()}>
          <Label bold text={zh() ? "新仓库的默认文件管理方式" : "Default for new repositories"} />
          <FileManagementChoice
            staging={p.value.staging}
            change={(staging) => patch({ staging })}
          />
          {toggle("clearMessage", "Clear message after commit", "提交后清空提交信息")}
          {toggle("loadTemplate", "Load template for empty drafts", "空白草稿加载提交模板")}
          {toggle("autoAdvance", "Auto advance to next conflict", "解决冲突后自动定位下一处")}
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
