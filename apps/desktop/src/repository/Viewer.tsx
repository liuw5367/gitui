import { splitPreference } from "../ui/split";
import { Sha } from "../ui/Sha";
import { Icon } from "../ui/Icon";
import { diffStyles, displayMenu, displayChange } from "../ui/diff/display";
import { defaults, parsePreferences, storageKey, type Preferences } from "../ui/diff/preferences";
import { cleanup, Storage, keymap, Scroll, Text, signal, View } from "nsh";
import { DiffView, type DiffViewRef, MenuButton } from "nsh/base";
import { colors, transition, type } from "../design/theme";
import { Button, Label, Segments } from "../ui/Controls";
import { CopyButton, Selectable } from "../ui/Copy";
import { Timeline } from "./Timeline";
import type { Workbench } from "./workbench";

export function Viewer(p: { w: Workbench }) {
  const w = p.w;
  let view:DiffViewRef|undefined;
  function jump(forward:boolean) {
    if (!w.preview().patch || !view) return;
    void (forward?view.nextHunk():view.previousHunk()).catch(e => w.errors.update(errors => ({...errors,Diff:String(e)})));
  }
  keymap.bind("mod+]",() => jump(true),{when:"notEditing"});
  keymap.bind("mod+[",() => jump(false),{when:"notEditing"});
  const options = w.diffOptions;
  const width = signal(800);
  const wide = () => width() >= 740;
  let touched = false, alive = true;
  cleanup(() => { alive = false; });
  function update(next: Preferences) {
    const reload = next.context!==options().context || next.ignore!==options().ignore;
    options.set(next);
    const file = w.active();
    if (reload && file && !file.object) w.showFile(file);
  }
  function save(change: Partial<Preferences>) {
    touched = true;
    update({...options(), ...change});
    void Storage.setItem(storageKey,JSON.stringify(options())).catch(() => {
      if (alive) w.errors.update(e=>({...e,DiffSettings:"Could not save Diff settings"}));
    });
  }
  void Storage.getItem(storageKey).then(raw=>{
    if (alive && !touched && !w.lines()) update(parsePreferences(raw));
  }).catch(()=>{});
  const mode = (v:string) => save({mode:v==="Split"?"Split":"Unified"});
  const height = signal(600);
  const ratio = splitPreference("layout.historyRatio", 0.5, 0.15, 0.85);
  const top = () => Math.max(135,Math.min(height()-154,height()*ratio.value()));
  const pending = () => w.holdDiff() && !w.active() && w.busy().includes("Details");
  let start = 0;
  return <View class="flex-1" onLayout={e => { width.set(e.bounds.size.width); height.set(e.bounds.size.height); }}>
    <View class="overflow-hidden" style={{height:w.filtering() || (!w.active() && !pending())?height():w.full()?0:top()}}>
      <Timeline w={w} />
    </View>
    <If when={pending() && !w.filtering()}>
      <View class="flex-1 items-center justify-center"><Label text="Loading changes…" tone="muted" /></View>
    </If>
    <If when={w.filtering() ? null : w.active()}>{file =>
      <View class="flex-1">
        <If when={!w.full()}>
          <View accessibilityLabel="Resize history" class="hover:bg-black/5 dark:hover:bg-white/10" style={{height:7,cursor:"row-resize",justifyContent:"center"}}
            onTouchStart={e => {ratio.begin(); start=top()-e.pageY;}}
            onTouchMove={e => ratio.move((start+e.pageY)/height())}
            onTouchEnd={() => ratio.save()}>
            <View style={{height:1,backgroundColor:colors().line}} />
          </View>
        </If>
        <View class="flex-row items-center pl-3 pr-1 gap-1 h-10" style={{backgroundColor:colors().toolbar,borderBottomWidth:1,borderColor:colors().line}}>
          <If when={file().source==="commit"} else={<Label text={file().source === "index" ? "Index" : "Local"} size="small" tone="accent" />}>
            <Sha value={file().revision?.sha ?? w.selected()!.sha} label="Copy diff SHA" />
          </If>
          <Label text={file().oldPath ? file().oldPath+" → "+file().path : file().path} bold grow />
          <If when={file().source!=="untracked" && !file().submodule}>
            <Button compact icon="RotateCcwClock" label="File history" action={() => w.follow(file())}/>
          </If>
          <CopyButton label="Copy path" text={file().path} />
          <If when={!file().object}>
            <If when={wide()} else={
              <MenuButton accessibilityLabel="Diff layout" style={{width:28,height:28}} class="items-center justify-center"
                items={["Unified","Split"].map(id=>({id,label:id,checked:options().mode===id}))}
                onSelect={e=>mode(e.id)}>
                <Icon name={options().mode==="Split"?"Columns2":"List"} size={14} color={colors().ink}/>
              </MenuButton>}>
              <View style={{width:138}}><Segments label="Diff layout" options={["Unified","Split"]}
                value={options().mode} change={mode} /></View>
            </If>
          </If>
          <If when={!file().object}>
            <MenuButton accessibilityLabel="Diff options" class="items-center justify-center" style={{width:24,height:28}}
              items={[
                ...((file().source==="index" || file().source==="work") && file().status==="M" ?
                  [{id:"lines",label:"Select changes…",disabled:!w.preview().patch || options().ignore || !!w.writing() || !!w.pending()}] : []),
                {id:"next",label:"Next change  ⌘]"},
                {id:"prev",label:"Previous change  ⌘["},
                ...displayMenu(options()),
                {id:"ignore",label:"Ignore whitespace",checked:options().ignore},
                ...[3,10,30].map(n => ({id:String(n),label:n+" context lines",checked:options().context===n})),
                {id:"reset",label:"Reset Diff settings"},
              ]} onSelect={e => {
                if (e.id==="lines") return w.lines.set(true);
                if (e.id==="next" || e.id==="prev") return jump(e.id==="next");
                if (e.id==="reset") return save(defaults);
                const change = displayChange(e.id,options());
                if (change) return save(change);
                if (e.id==="ignore") return save({ignore:!options().ignore});
                if ([3,10,30].includes(Number(e.id))) save({context:Number(e.id)});
              }}>
              <Icon name="SlidersHorizontal" size={14} color={options().ignore || options().context!==3 ? colors().accent : colors().ink}/>
            </MenuButton>
          </If>
          <Button compact label={w.full()?"Restore":"Maximize"} icon={w.full()?"Minimize2":"Maximize2"}
            action={() => {transition(); w.full.set(!w.full());}} />
          <Button compact label="Close diff" icon="X" action={() => w.showFile(null)} />
        </View>
        <If when={w.preview().text}>
          <Scroll class="flex-1 px-3 py-2"><Selectable>
            <Text style={{fontFamily:"Menlo",fontSize:type.meta,color:colors().ink}}>{w.preview().text}</Text>
          </Selectable></Scroll>
        </If>
        <If when={!w.preview().text}>
        <If when={w.preview().patch} else={<View class="flex-1 items-center justify-center px-4">
          <Label text={w.errors().Diff || w.preview().message || "Loading diff…"} tone="muted" />
        </View>}>
          <DiffView ref={node => {view=node;}} contextLines={options().context} class="flex-1" patch={w.preview().patch}
            styles={diffStyles()} language={file().path} inline={options().inline}
            lineNumbers={options().numbers} highlighting={options().syntax} softWrap={options().wrap}
            fontSize={options().size} lineHeight={options().size+7}
            layout={options().mode==="Split" ? "split" : "unified"}/>
        </If>
        </If>
      </View>
    }</If>
  </View>;
}
