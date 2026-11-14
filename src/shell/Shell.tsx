import { History } from "./History";
import { keymap, signal, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import { colors, layout, transition, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { openGallery } from "../ui/Gallery";

import { Sidebar } from "./Sidebar";
import { repositories, workspace } from "./model";

export function Shell() {
  const repo = signal(repositories[0]);
  const model = signal(workspace(repo()));
  // 离开仓库只保留用户输入，历史记录、选区和 Diff 由当前会话独占。
  const inputs = new Map<string, { draft: string; search: string }>();
  function activate(next: (typeof repositories)[number]) {
    picker.set(false);
    if (next === repo()) return;
    inputs.set(repo().name, { draft: model().draft(), search: model().search() });
    const restored = workspace(next);
    const saved = inputs.get(next.name);
    if (saved) {
      restored.draft.set(saved.draft);
      restored.search.set(saved.search);
      inputs.delete(next.name);
    }
    repo.set(next);
    model.set(restored);
  }
  const picker = signal(false);
  const query = signal("");
  const narrow = () => windowSize().width < 920;
  function switcher() {
    query.set("");
    picker.set(!picker());
  }
  keymap.bind("mod+k", switcher);
  keymap.bind("escape", () => picker.set(false));
  return (
    <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
      <View
        class="flex-row items-center gap-2 px-3"
        style={{
          height: layout.toolbar,
          backgroundColor: colors().toolbar,
          borderBottomWidth: 1,
          borderColor: colors().line,
        }}
      >
        <Button
          label="Toggle sidebar"
          icon="PanelLeft"
          compact
          action={() => {
            transition();
            model().sidebar.set(!model().sidebar());
          }}
        />
        <View
          role="button"
          accessibilityLabel="Switch repository"
          onPress={switcher}
          class="flex-row items-center gap-2 rounded-md h-8 px-2 hover:bg-black/5"
        >
          <Icon name="FolderGit2" color={colors().accent} size={18} />
          <Label text={repo().name} bold />
          <Icon name="ChevronDown" size={13} color={colors().muted} />
        </View>
        <View style={{ backgroundColor: colors().line, width: 1, height: 19 }} />
        <Icon name="GitBranch" color={colors().muted} />
        <Label text={repo().branch} />
        <View class="flex-1" />
        <Each of={["Fetch", "Pull", "Push"]}>
          {(action, index) => (
            <Button
              label={action()}
              icon={index() === 0 ? "RefreshCw" : index() === 1 ? "ArrowDown" : "ArrowUp"}
              compact={narrow()}
              disabled
              action={() => {}}
            />
          )}
        </Each>
        <Button label="Gallery" icon="Layers" compact action={openGallery} />
      </View>
      <View class="flex-row flex-1">
        <Each of={[model()]}>
          {(current) => (
            <If when={current().sidebar()}>
              <Sidebar model={current()} />
            </If>
          )}
        </Each>
        <Each of={[model()]}>{(current) => <History model={current()} />}</Each>
      </View>
      <If when={picker()}>
        <View class="absolute inset-0" onPress={switcher} />
        <View
          class="absolute p-2 gap-1 rounded-xl shadow-lg"
          style={{
            top: 41,
            left: 48,
            width: 294,
            backgroundColor: colors().canvas,
            borderColor: colors().line,
            borderWidth: 1,
          }}
        >
          <Input
            placeholder="Find a repository"
            autoFocus
            value={query()}
            onChange={(e) => query.set(e.value)}
            style={{ height: 32, paddingHorizontal: 8, fontSize: type.body, color: colors().ink }}
          />
          <Each
            of={repositories.filter((r) =>
              r.name.toLowerCase().includes(query().trim().toLowerCase()),
            )}
          >
            {(item) => (
              <View
                role="button"
                class="flex-row items-center gap-2 px-2 h-9 rounded-md hover:bg-black/5"
                style={{ backgroundColor: repo() === item() ? colors().selected : undefined }}
                onPress={() => activate(item())}
              >
                <Icon name={repo() === item() ? "Check" : "Folder"} color={colors().accent} />
                <Label text={item().name} grow />
                <Label text={item().branch} tone="muted" size="meta" />
              </View>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
