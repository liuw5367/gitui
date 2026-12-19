import { RewriteDialog, RestoreDialog } from "./RewriteDialog";
import { LinePicker } from "./LinePicker";
import { Recovery } from "./Recovery";
import { SyncMenu, SyncDialog } from "./Sync";
import { BranchDialog } from "./BranchPicker";
import { Sha } from "../ui/Sha";
import { Activity } from "./Activity";
import { Viewer } from "./Viewer";
import { cleanup, effect, keymap, lifecycle, signal, View } from "nsh";
import { colors, glyph, layout, transition } from "../design/theme";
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
    if (w.lines()) w.lines.set(false);
    else if (w.restoring()) w.restoring.set(false);
    else if (w.rewrite()) w.rewrite.set(null);
    else if (w.syncDialog()) w.syncDialog.set(null);
    else if (w.dialog()) w.dialog.set(null);
    else if (activity()) activity.set(false);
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
        <Icon name="FolderGit2" color={colors().accent} size={glyph.repository} />
        <Label text={p.repo.name} bold /><Icon name="ChevronDown" size={13} color={colors().muted} />
      </View>
      <View class="flex-row items-center gap-1 flex-1">
        <View role="button" accessibilityLabel="Switch branch" class="flex-row items-center gap-1 px-1 h-8 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
          style={{flexShrink:1}} onPress={() => { if (!w.writing() && !w.pending()) w.dialog.set("picker"); }}>
          <Icon name="GitBranch" color={colors().muted} size={glyph.small}/>
          <Label text={w.head()} />
          <Icon name="ChevronDown" size={12} color={colors().muted}/>
        </View>
        <If when={w.headSha()}>{sha => <Sha value={sha()} label="Copy HEAD SHA" />}</If>
        <If when={w.current()?.tracking}>{tracking => <Label text={tracking()} tone="muted" size="small"/>}</If>
      </View>
      <SyncMenu w={w}/>
      <Button label={refreshing() ? "Refreshing…" : "Refresh"} icon="RefreshCw" disabled={refreshing() || !!w.writing()} action={refresh}/>
      <Button label={failed() ? "View errors" : "Activity"} icon={failed() ? "CircleAlert" : "RotateCcwClock"}
        compact={!failed()} action={() => activity.set(!activity())} />
      <Button label="Gallery" icon="Layers" compact action={openGallery} />
    </View>
    <Recovery w={w}/>
    <View class="flex-row flex-1">
      <If when={w.sidebar()}><Panel w={w} /></If>
      <Viewer w={w} />
    </View>
    <If when={w.writing() || w.errors().Write || w.notice()}>
      <View class="flex-row items-center px-3" style={{height:layout.status,backgroundColor:colors().chip}}
        onPress={() => activity.set(true)}>
        <Label grow bold tone={w.errors().Write ? "negative" : "accent"}
          text={w.writing() ? w.writing()+"…" : w.errors().Write || w.notice()} />
        <If when={w.pushing()}>
          <Button label="Cancel push" action={() => w.pushing()?.cancel()} />
        </If>
      </View>
    </If>
    <SyncDialog w={w}/>
    <BranchDialog w={w}/>
    <RestoreDialog w={w}/>
    <If when={w.lines()}><LinePicker w={w}/></If>
    <If when={w.rewrite()}>{req=><RewriteDialog w={w} request={req()}/>}</If>
    <If when={activity()}><Activity w={w} close={() => activity.set(false)}/></If>
  </View>;
}
