import { Sha } from "../ui/Sha";
import { Activity } from "./Activity";
import { Viewer } from "./Viewer";
import { cleanup, effect, keymap, lifecycle, signal, View } from "nsh";
import { colors, layout, transition } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Workbench } from "./workbench";
import { Panel } from "./Panel";
import type { Repository } from "./open";
import { openGallery } from "../ui/Gallery";

export function Workspace(p: { repo: Repository; switcher: () => void; onWriting:(value:boolean) => void }) {
  const w = new Workbench(p.repo);
  effect(() => { p.onWriting(!!w.writing()); });
  cleanup(() => w.dispose());
  const activity = signal(false);
  const failed = () => Object.values(w.errors()).some(Boolean);
  const refreshing = () => w.busy().some(key => ["Changes","Branches","History"].includes(key));
  const refresh = () => { if (!refreshing()) w.refresh(); };
  keymap.bind("mod+r", refresh);
  keymap.bind("escape", () => {
    if (activity()) activity.set(false);
    else if (w.filtering()) w.filtering.set(false);
    else if (w.full()) w.full.set(false);
  }, {passThrough:true});
  let active = lifecycle() === "active";
  effect(() => {
    const next = lifecycle() === "active";
    if (!active && next) {
      const timer = setTimeout(refresh, 200);
      active = next;
      return () => clearTimeout(timer);
    }
    active = next;
  });
  w.refresh();
  return <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
    <View class="flex-row items-center gap-2 px-3" style={{ height: layout.toolbar,
      backgroundColor: colors().toolbar, borderBottomWidth: 1, borderColor: colors().line }}>
      <Button label="Toggle sidebar" icon="PanelLeft" compact action={() => { transition(); w.sidebar.set(!w.sidebar()); }} />
      <View role="button" accessibilityLabel="Switch repository" onPress={p.switcher}
        class="flex-row items-center gap-2 rounded-md h-8 px-2 hover:bg-black/5">
        <Icon name="FolderGit2" color={colors().accent} size={18} />
        <Label text={p.repo.name} bold /><Icon name="ChevronDown" size={13} color={colors().muted} />
      </View>
      <Icon name="GitBranch" color={colors().muted} />
      <View class="flex-row items-center gap-1 flex-1">
        <Label text={w.head()} />
        <If when={w.headSha()}>{sha => <Sha value={sha()} label="Copy HEAD SHA" />}</If>
      </View>
      <Button label={refreshing() ? "Refreshing…" : "Refresh"} icon="RefreshCw" disabled={refreshing() || !!w.writing()} action={refresh}/>
      <Button label={failed() ? "View errors" : "Activity"} icon={failed() ? "CircleAlert" : "RotateCcwClock"}
        compact={!failed()} action={() => activity.set(!activity())} />
      <Button label="Gallery" icon="Layers" compact action={openGallery} />
    </View>
    <View class="flex-row flex-1">
      <If when={w.sidebar()}><Panel w={w} /></If>
      <Viewer w={w} />
    </View>
    <If when={w.writing() || w.errors().Write || w.notice()}>
      <View class="flex-row items-center px-3" style={{height:26,backgroundColor:colors().chip}}
        onPress={() => activity.set(true)}>
        <Label grow bold tone={w.errors().Write ? "negative" : "accent"}
          text={w.writing() ? w.writing()+"…" : w.errors().Write || w.notice()} />
        <If when={w.pushing()}>
          <Button label="Cancel push" action={() => w.pushing()?.cancel()} />
        </If>
      </View>
    </If>
    <If when={activity()}><Activity w={w} close={() => activity.set(false)}/></If>
  </View>;
}
