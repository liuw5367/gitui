import { Scroll, View } from "nsh";
import { chinese as zh, t } from "./i18n";
import { Tabs, Tab } from "nsh/base";
import { Icon, type IconName } from "../ui/Icon";
import { Label } from "../ui/Controls";
import { colors } from "../design/theme";

export function Navigation(p: {
  page: string;
  disabled?: boolean;
  change: (name: string) => void;
}) {
  function item(name: string, icon: IconName) {
    const active = () => p.page === name;
    return (
      <Tab
        disabled={p.disabled}
        selected={active()}
        accessibilityLabel={name}
        onPress={() => {
          if (!p.disabled && !active()) p.change(name);
        }}
      >
        <View
          class="flex-row items-center gap-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
          style={{
            height: 30,
            opacity: p.disabled ? 0.55 : 1,
            backgroundColor: active() ? colors().accent : undefined,
          }}
        >
          <Icon name={icon} color={active() ? colors().contrast : colors().muted} />
          <Label text={t(name)} bold={active()} tone={active() ? "contrast" : "ink"} />
        </View>
      </Tab>
    );
  }
  return (
    <View
      style={{
        width: 166,
        backgroundColor: colors().sidebar,
        borderRightWidth: 1,
        borderColor: colors().line,
      }}
    >
      <View class="px-3 pt-5">
        <View class="px-2 pb-5">
          <Label bold size="title" text={t("Settings")} />
        </View>
      </View>
      {/* 滚动容器延伸到右侧分隔线，菜单内容在内层留白，滚动条不会遮挡条目。 */}
      <Scroll testID="settings-navigation" class="flex-1">
        <View class="px-3 pb-5">
          <Tabs orientation="vertical" accessibilityLabel="Settings pages" class="gap-1">
            <View class="px-2 pb-1">
              <Label size="small" bold tone="muted" text={zh() ? "应用" : "Application"} />
            </View>
            {item("General", "Settings2")}
            {item("Appearance", "Palette")}
            {item("Shortcuts", "Keyboard")}
            {item("Updates", "RefreshCw")}
            <View class="px-2 pt-2 pb-1">
              <Label size="small" bold tone="muted" text={zh() ? "代码" : "Code"} />
            </View>
            {item("Editor", "FileCode")}
            {item("Diff viewer", "Columns2")}
            <View class="px-2 pt-2 pb-1">
              <Label size="small" bold tone="muted" text="Git" />
            </View>
            {item("Repositories", "FolderGit2")}
            {item("Tools", "SlidersHorizontal")}
            {item("Git defaults", "GitBranch")}
            <View class="px-2 pt-2 pb-1">
              <Label size="small" bold tone="muted" text={zh() ? "高级" : "Advanced"} />
            </View>
            {item("Performance", "Layers")}
          </Tabs>
        </View>
      </Scroll>
    </View>
  );
}
