import { Scroll, View } from "nsh";
import { chinese as zh, t } from "./i18n";
import { Tabs, TabsList, TabsTrigger, ThemeScope } from "nsh-ui";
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
      <TabsTrigger value={name} disabled={p.disabled} accessibilityLabel={name}>
        <Icon name={icon} color={active() ? colors().contrast : colors().muted} />
        {t(name)}
      </TabsTrigger>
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
          {/* 侧栏采用分组导航的选中底色，保留 Tabs 的焦点与方向键行为。 */}
          <ThemeScope
            class="w-full"
            tokens={{
              "tabs-line-border": "transparent",
              "tabs-line-selected": colors().accent,
              "tabs-line-selected-foreground": colors().contrast,
              "tabs-trigger-foreground": colors().ink,
              "tabs-trigger-selected-font-weight": 600,
              "tabs-trigger-font-weight": 400,
            }}
          >
            <Tabs
              orientation="vertical"
              value={p.page}
              class="w-full"
              onChange={({ value }) => {
                if (!p.disabled && value !== p.page) p.change(value);
              }}
            >
              <TabsList
                variant="line"
                size="md"
                accessibilityLabel="Settings pages"
                class="w-full"
                style={{ gap: 4 }}
              >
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
              </TabsList>
            </Tabs>
          </ThemeScope>
        </View>
      </Scroll>
    </View>
  );
}
