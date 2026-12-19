import { cleanup, signal, View } from "nsh";
import { colors, layout } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Session } from "./session";
import type { Repository } from "./open";
import { openGallery } from "../ui/Gallery";

export function Workspace(p: { repo: Repository; switcher: () => void }) {
  const session = new Session(p.repo);
  cleanup(() => session.dispose());
  const sidebar = signal(true);
  const head = signal("");
  void session.read("Head", git => git.run(["status", "-sb", "--porcelain", "--untracked-files=no"]),
    result => head.set(result.split("\n")[0].slice(3).split("...")[0]));
  return <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
    <View class="flex-row items-center gap-2 px-3" style={{ height: layout.toolbar,
      backgroundColor: colors().toolbar, borderBottomWidth: 1, borderColor: colors().line }}>
      <Button label="Toggle sidebar" icon="PanelLeft" compact action={() => sidebar.set(!sidebar())} />
      <View role="button" accessibilityLabel="Switch repository" onPress={p.switcher}
        class="flex-row items-center gap-2 rounded-md h-8 px-2 hover:bg-black/5">
        <Icon name="FolderGit2" color={colors().accent} size={18} />
        <Label text={p.repo.name} bold /><Icon name="ChevronDown" size={13} color={colors().muted} />
      </View>
      <Icon name="GitBranch" color={colors().muted} />
      <Label text={head()} grow />
      <Button label="Gallery" icon="Layers" compact action={openGallery} />
    </View>
    <View class="flex-row flex-1">
      <If when={sidebar()}><View style={{width: layout.sidebar, backgroundColor: colors().sidebar}} /></If>
      <View class="flex-1 items-center justify-center"><Label text={p.repo.version} tone="muted" /></View>
    </View>
  </View>;
}
