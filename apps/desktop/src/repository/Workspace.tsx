import { shortcut, settingsOpen } from "../settings/shortcuts";
import { FileEditor } from "./FileEditor";
import { StashManager } from "./StashManager";
import { RewriteDialog, RestoreDialog } from "./RewriteDialog";
import { LinePicker } from "./LinePicker";
import { Recovery } from "./Recovery";
import { SyncMenu, SyncDialog } from "./Sync";
import { BranchDialog } from "./BranchPicker";
import { Activity, StatusBar } from "./Activity";
import { Viewer } from "./Viewer";
import { cleanup, effect, keymap, lifecycle, signal, View } from "nsh";
import { colors, glyph, layout, transition } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Workbench } from "./workbench";
import { splitPreference } from "../ui/split";
import { Panel } from "./Panel";
import type { Repository } from "./open";
import { openGallery } from "../ui/Gallery";

export function Workspace(p: { repo: Repository; settings:()=>void; switcher: () => void; onWriting:(value:boolean) => void }) {
  const w = new Workbench(p.repo);
  effect(() => { p.onWriting(!!w.writing()); });
  cleanup(() => w.dispose());
  const width = signal(1160);
  const repositoryWidth=signal(150);
  const narrow = () => width() < 920;
  const sidebar = splitPreference("layout.sidebar", layout.sidebar, 264, 480);
  const panelWidth = () => Math.min(sidebar.value(), Math.max(264, width()-482));
  let origin = 0;
  const activity = signal(false);
  const failed = () => Object.values(w.errors()).some(Boolean);
  const refreshing = () => w.busy().some(key => ["Changes","Branches","History"].includes(key));
  const refresh = () => { if (!refreshing()) w.refresh(); };
  shortcut("refresh", refresh);
  cleanup(keymap.bind("escape", () => {
    if (settingsOpen()) return;
    if (w.editorPath()!==null) w.editorPath.set(null); else if (w.stashOpen()) w.stashOpen.set(false); else if (activity()) activity.set(false);
    else if (w.lines()) w.lines.set(false);
    else if (w.restoring()) w.restoring.set(false);
    else if (w.rewrite()) w.rewrite.set(null);
    else if (w.syncDialog()) w.syncDialog.set(null);
    else if (w.dialog()) w.dialog.set(null);
    else if (w.filtering()) { transition(); w.filtering.set(false); }
    else if (w.full()) { transition(); w.full.set(false); }
  }, {passThrough:true}));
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
  return <View class="flex-1" onLayout={e => width.set(e.bounds.size.width)} style={{ backgroundColor: colors().canvas }}>
    <View class="flex-row items-center gap-1 px-2" style={{ height: layout.toolbar,
      backgroundColor: colors().toolbar, borderBottomWidth: 1, borderColor: colors().line }}>
      <Button label="Toggle sidebar" icon="PanelLeft" compact action={() => { transition(); w.sidebar.set(!w.sidebar()); }} />
      <View role="button" accessibilityLabel="Switch repository" onLayout={e=>repositoryWidth.set(e.bounds.size.width)} onPress={p.switcher} style={{maxWidth:narrow()?150:260}}
        class="flex-row items-center gap-2 rounded-md h-8 px-2 hover:bg-black/5 dark:hover:bg-white/10">
        <Icon name="FolderGit2" color={colors().accent} size={glyph.repository} />
        <Label text={p.repo.name} bold /><Icon name="ChevronDown" size={13} color={colors().muted} />
      </View>
      <View class="mx-1" style={{height:16,width:1,backgroundColor:colors().line}} />
      <View class="flex-row items-center gap-1 flex-1">
        <View role="button" accessibilityLabel="Switch branch" class="flex-row items-center gap-1 px-1 h-8 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
          style={{flexShrink:1}} onPress={() => { if (!w.writing() && !w.pending()) w.dialog.set("picker"); }}>
          <Icon name="GitBranch" color={colors().muted} size={glyph.small}/>
          <Label text={w.head()} />
          <Icon name="ChevronDown" size={12} color={colors().muted}/>
        </View>
        <If when={narrow()?undefined:w.current()?.tracking}>{tracking => <Label text={tracking()} tone="muted" size="small"/>}</If>
      </View>
      <Button label="Open file editor" compact icon="FileCode" action={()=>w.editorPath.set(w.active()?.source==="commit"?"":w.active()?.path ?? "")}/>
      <SyncMenu w={w}/>
      <Button label={refreshing() ? "Refreshing…" : "Refresh"} icon="RefreshCw" compact disabled={refreshing() || !!w.writing()} action={refresh}/>
      <Button label={failed() ? "View errors" : "Activity"} icon={failed() ? "CircleAlert" : "RotateCcwClock"}
        compact action={() => activity.set(!activity())} />
      <Button label="Settings" compact icon="Settings2" disabled={!!w.writing()} action={p.settings}/>
      <Button label="Gallery" icon="Layers" compact action={openGallery} />
    </View>
    <Recovery w={w}/>
    <If when={!w.pending() && !w.files().some(f=>f.source==="conflict") ? w.recoveryStash() : null}>{entry=>
      <View class="flex-row items-center gap-2 px-3 py-1" style={{backgroundColor:colors().chip}}>
        <Label text={"Saved edits · "+entry().title} tone="modified" grow/>
        <Button label="Review stash" disabled={!!w.writing()} action={()=>w.stashOpen.set(true)}/>
      </View>
    }</If>
    <View class="flex-row flex-1">
      <If when={w.sidebar()}>
        <Panel w={w} width={panelWidth()} />
        <View accessibilityLabel="Resize sidebar" class="items-center hover:bg-black/5 dark:hover:bg-white/10"
          style={{width:6,cursor:"col-resize"}}
          onTouchStart={e => { sidebar.begin(); origin=panelWidth()-e.pageX; }}
          onTouchMove={e => sidebar.move(Math.min(width()-482,Math.round(origin+e.pageX)))}
          onTouchEnd={() => sidebar.save()}>
          <View class="flex-1" style={{width:1,backgroundColor:colors().line}} />
        </View>
      </If>
      <Viewer w={w} />
    </View>
    <StatusBar w={w} open={() => activity.set(true)} />
    <If when={w.editorPath()!==null}><FileEditor w={w}/></If>
    <If when={w.stashOpen()}><StashManager w={w} /></If>
    <SyncDialog w={w}/>
    <BranchDialog w={w} left={Math.min(width()-440,layout.repositoryLeft+repositoryWidth()+17)} />
    <RestoreDialog w={w}/>
    <If when={w.lines()}><LinePicker w={w}/></If>
    <If when={w.rewrite()}>{req=><RewriteDialog w={w} request={req()}/>}</If>
    <If when={activity()}><Activity w={w} close={() => activity.set(false)}/></If>
  </View>;
}
