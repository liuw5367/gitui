import { VersionView, versionActions } from "./VersionView";
import { Filters } from "./Filters";
import { Hint } from "../ui/Controls";
import { shortcut, shortcutLabel } from "../settings/shortcuts";
import { saveCodeStyle } from "../settings/code";
import { t } from "../settings/i18n";
import { EditorOptions } from "./EditorOptions";
import { ConflictViewer } from "./ConflictViewer";
import { ImagePreview } from "../ui/diff/ImagePreview";
import { diffActions } from "./DiffActions";
import { shortSha } from "../git/parse";
import { splitPreference } from "../ui/split";
import { Sha } from "../ui/Sha";
import { Icon } from "../ui/Icon";
import { diffStyles, displayMenu, displayChange } from "../ui/diff/display";
import { defaults, type Preferences } from "../ui/diff/preferences";
import { ChangeStats } from "../ui/files/ChangeStats";
import { navigation } from "../ui/diff/navigation";
import { cleanup, effect, untracked, signal, View } from "nsh";
import { DiffView, Editor, MenuButton } from "nsh/base";
import { colors, transition } from "../design/theme";
import { Button, Label, Segments } from "../ui/Controls";
import { CopyButton } from "../ui/Copy";
import { Timeline } from "./Timeline";
import type { Workbench } from "./workbench";

export function Viewer(p: { w: Workbench }) {
  const width = signal(800);
  const height = signal(600);
  const ratio = splitPreference("layout.historyRatio", 0.5, 0.15, 0.85);
  const top = () => Math.max(135,Math.min(height()-154,height()*ratio.value()));
  const pending = () => p.w.holdDiff() && !p.w.active() && p.w.busy().includes("Details");
  return <View class="flex-1" onLayout={e => { width.set(e.bounds.size.width); height.set(e.bounds.size.height); }}>
    <View class="overflow-hidden" style={{height:(!p.w.active() && !pending())?height():p.w.full()?0:top()}}>
      <Timeline w={p.w} />
    </View>
    <Each of={[p.w]}>{item=><Preview w={item()} width={width} height={height} ratio={ratio} top={top} />}</Each>
    <Each of={p.w.version()?[p.w.version()!]:[]}>{item=><VersionView w={p.w} request={item()}/>}</Each>
  </View>;
}

function Preview(p:{w:Workbench;width:()=>number;height:()=>number;top:()=>number;ratio:ReturnType<typeof splitPreference>}) {
  const {width,height,ratio,top}=p;
  const w = p.w;
  const actions=diffActions(w);
  const ActionBar=actions.Bar;
  const nav = navigation(message => w.errors.update(errors => ({...errors,Diff:message})));
  effect(()=>{ if (!w.preview().patch) { nav.reset(); actions.reset(); } });
  function jump(forward:boolean) {
    if (!w.version() && w.preview().patch && !w.filtering() && !w.lines()) void nav.jump(forward);
  }
  shortcut("next",() => jump(true),{when:"notEditing"});
  shortcut("previous",() => jump(false),{when:"notEditing"});
  const options = w.diffOptions;
  const wide = () => width() >= 740;
  let previous=options(), alive=true;
  cleanup(()=>{alive=false;});
  effect(()=>{
    const next=options();
    const reload=next.context!==previous.context || next.ignore!==previous.ignore;
    previous=next;
    untracked(()=>{
      const file=w.active();
      if (file && !file.object && (reload || (next===defaults && w.expandedDiff()))) w.showFile(file);
    });
  });
  function save(change: Partial<Preferences>) {
    void saveCodeStyle(change===defaults ? defaults : {...options(), ...change}).catch(()=>{
      if (alive) w.errors.update(e=>({...e,DiffSettings:"Could not save Diff settings"}));
    });
  }
  const mode = (v:string) => save({mode:v==="Split"?"Split":"Unified"});
  const pending = () => w.holdDiff() && !w.active() && w.busy().includes("Details");
  function sides() {
    const file=w.active();
    const revision=file?.revision ?? w.selected();
    if (file?.source==="commit" && revision) {
      const parent=revision.parents[0];
      return [parent?shortSha(parent):"Empty",shortSha(revision.sha)];
    }
    if (file?.source==="index") return [w.headSha()?"HEAD":"Empty","Index"];
    return [file?.source==="untracked"?"Empty":"Index","Working Tree"];
  }
  let start = 0;
  return <>
    <If when={pending()}>
      <View class="flex-1 items-center justify-center"><Label text={t("Loading changes…")} tone="muted" /></View>
    </If>
    <If when={w.active()}>{file =>
      <View class="flex-1">
        <If when={!w.full()}>
          <View accessibilityLabel="Resize history" class="hover:bg-black/5 dark:hover:bg-white/10" hitSlop={{top:3,bottom:3}} style={{height:1,cursor:"row-resize",justifyContent:"center"}}
            onTouchStart={e => {ratio.begin(); start=top()-e.pageY;}}
            onTouchMove={e => ratio.move((start+e.pageY)/height())}
            onTouchEnd={() => ratio.save()}>
            <View style={{height:1,backgroundColor:colors().line}} />
          </View>
        </If>
        <View class="flex-row items-center pl-3 pr-1 gap-1 h-10" style={{backgroundColor:colors().toolbar,borderBottomWidth:1,borderColor:colors().line}}>
          <If when={file().source==="commit"} else={<Label text={t(file().source === "index" ? "Index" : "Local")} size="small" tone="accent" />}>
            <Sha value={file().revision?.sha ?? w.selected()!.sha} label="Copy diff SHA" />
          </If>
          <Label text={file().oldPath ? file().oldPath+" → "+file().path : file().path} bold grow />
          <If when={file().source!=="untracked" && !file().submodule}>
            <Button compact icon="RotateCcwClock" label="File history" action={() => w.follow(file())}/>
          </If>
          <If when={file().source==="commit" && !file().submodule}>
            <MenuButton accessibilityLabel="File versions" tooltip={<Hint label="File versions"/>}
              style={{width:26,height:28}} class="items-center justify-center"
              items={versionActions.map(id=>({id,label:t(id)}))} onSelect={e=>w.inspectVersion(file(),e.id)}>
              <Icon name="Ellipsis" color={colors().ink}/>
            </MenuButton>
          </If>
          <CopyButton label="Copy path" text={file().path} />
          <If when={w.preview().patch && nav.stats().hunks}>
            <If when={wide()}><ChangeStats summary added={nav.stats().added} deleted={nav.stats().deleted}/></If>
            <If when={width()>=600}>
              <Button compact label="Previous change" icon="ArrowUp" action={()=>jump(false)} />
              <Label text={(nav.current()===null?"–":String(nav.current()!+1))+" / "+nav.stats().hunks}
                size="small" mono tone="muted" />
              <Button compact label="Next change" icon="ArrowDown" action={()=>jump(true)} />
            </If>
          </If>
          <If when={file().source!=="conflict" && !file().object && !w.preview().media}>
            <If when={wide()} else={
              <MenuButton tooltip={<Hint label="Diff layout"/>} accessibilityLabel="Diff layout" style={{width:28,height:28}} class="items-center justify-center"
                items={["Unified","Split"].map(id=>({id,label:t(id),checked:options().mode===id}))}
                onSelect={e=>mode(e.id)}>
                <Icon name={options().mode==="Split"?"Columns2":"List"} size={14} color={colors().ink}/>
              </MenuButton>}>
              <View style={{width:138}}><Segments label="Diff layout" options={["Unified","Split"]}
                value={options().mode} change={mode} /></View>
            </If>
          </If>
          <If when={file().source!=="conflict" && !file().object && !w.preview().media}>
            <MenuButton tooltip={<Hint label="Diff options"/>} accessibilityLabel="Diff options" class="items-center justify-center" style={{width:24,height:28}}
              items={[
                {id:"navigation",label:"",inline:true,items:[
                ...((file().source==="index" || file().source==="work") && file().status==="M" ?
                  [{id:"lines",label:t("Select changes…"),disabled:w.expandedDiff() || !w.preview().patch || options().ignore || !!w.writing() || !!w.pending()}] : []),
                {id:"next",label:t("Next change")+"  "+shortcutLabel("next")},
                {id:"prev",label:t("Previous change")+"  "+shortcutLabel("previous")},
                ]},
                {id:"display",label:"",inline:true,items:displayMenu(options())},
                {id:"context",label:"",inline:true,items:[
                {id:"ignore",label:t("Ignore whitespace"),checked:options().ignore},
                ...[3,10,30].map(n => ({id:String(n),label:n+" "+t("context lines"),checked:!w.expandedDiff() && options().context===n})),
                {id:"expand",label:t("Full file"),checked:w.expandedDiff(),disabled:!w.preview().patch && !w.expandedDiff()},
                ]},
                {id:"reset",label:t("Reset Diff settings")},
              ]} onSelect={e => {
                if (e.id==="lines") return w.lines.set(true);
                if (e.id==="next" || e.id==="prev") return jump(e.id==="next");
                if (e.id==="expand") return w.showFile(file(),true);
                if (e.id==="reset") return save(defaults);
                const change = displayChange(e.id,options());
                if (change) return save(change);
                if (e.id==="ignore") return save({ignore:!options().ignore});
                if ([3,10,30].includes(Number(e.id))) {
                  if (w.expandedDiff() && options().context===Number(e.id)) w.showFile(file());
                  else save({context:Number(e.id)});
                }
              }}>
              <Icon name="SlidersHorizontal" size={14} color={w.expandedDiff() || options().ignore || options().context!==3 ? colors().accent : colors().ink}/>
            </MenuButton>
          </If>
          <If when={file().source==="conflict" || !!w.preview().text}><EditorOptions w={w}/></If>
          <Button compact label={w.full()?"Restore":"Maximize"} icon={w.full()?"Minimize2":"Maximize2"}
            action={() => {transition(); w.full.set(!w.full());}} />
          <Button compact label="Close diff" icon="X" action={() => w.showFile(null)} />
        </View>
        <If when={w.preview().info}>{info=>
          <View class="px-3 py-1" style={{backgroundColor:colors().sidebar}}>
            <Label text={info()} tone="muted" mono size="meta" />
          </View>
        }</If>
        <If when={w.preview().text}>
          {/* 字号变化后重建只读原生视图，让语法着色按新字体重新排版。 */}
          <Each of={[options().size]}>{size=><Editor class="flex-1" readOnly language={file().path} value={w.preview().text}
            fontFamily={options().family} fontSize={size()} lineHeight={size()+options().spacing}
            lineNumbers={options().numbers} highlighting={options().syntax} softWrap={options().wrap}/>}</Each>
        </If>
        <If when={w.preview().conflict}>{conflict=><ConflictViewer w={w} conflict={conflict()}/>}</If>
        <If when={w.preview().media}>{files=><ImagePreview files={files()} initial={w.preview().zoom ?? -1} reload={zoom=>w.showFile(file(),false,zoom)} />}</If>
        <If when={!w.preview().conflict && !w.preview().text && !w.preview().media}>
        <If when={w.preview().patch} else={<View class="flex-1 items-center justify-center px-4">
          <Label text={w.errors().Diff || t(w.preview().message || "Loading diff…")} tone={w.errors().Diff?"negative":"muted"} />
        </View>}>
          <If when={options().mode==="Split"}>
            <View class="flex-row items-center px-2" style={{height:21,backgroundColor:colors().sidebar}}>
              <Label text={t(sides()[0])} size="small" tone="muted" grow />
              <Label text={t(sides()[1])} size="small" tone="muted" grow />
            </View>
          </If>
          <View class="flex-1 flex-row">
          <Each of={[options().size]}>{size=><DiffView accessibilityLabel="Code diff" selectLineOnPress onLineSelectionChange={e=>actions.line(e.range)}
            renderHunkActions={h=><If when={actions.regular()}>
              <View role="button" accessibilityLabel={"Select change "+(h.index+1)}
                class="items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10"
                tooltip={<Hint label="Change actions"/>} style={{width:21,height:18}} onPress={()=>actions.hunk(h)}>
                <Icon name="Ellipsis" size={14} color={colors().accent}/>
              </View>
            </If>}
            ref={node => {actions.attach(node); nav.attach(node,JSON.stringify([file().source,file().path,
              file().revision?.sha ?? w.selected()?.sha]));}}
            onScroll={e=>nav.scroll(e.offset.y,e.size.height,e.contentSize.height)} contextLines={w.expandedDiff()?2097152:options().context} class="flex-1" patch={w.preview().patch}
            styles={diffStyles()} language={file().path} inline={options().inline}
            lineNumbers={options().numbers} highlighting={options().syntax} softWrap={options().wrap}
            fontFamily={options().family} fontSize={size()} lineHeight={size()+options().spacing}
            layout={options().mode==="Split" ? "split" : "unified"}/>}</Each>
          <View style={{width:9,backgroundColor:colors().toolbar}}>
            <Each of={nav.marks()}>{mark =>
              <View role="button" tooltip={<Hint label="Jump to change"/>} accessibilityLabel={"Jump to change "+(mark().index+1)}
                onPress={()=>nav.go(mark().index)} class="absolute"
                style={{top:mark().top,width:9,height:mark().height,backgroundColor:colors()[mark().tone],
                  opacity:nav.current()===mark().index?1:0.55}} />
            }</Each>
          </View>
          </View>
          <ActionBar />
        </If>
        </If>
      </View>
    }</If>
    {/* 筛选弹层覆盖列表和差异，不卸载原生视图，保留滚动位置和导航状态。 */}
    <If when={w.filtering()}>
      <View class="absolute inset-0" onPress={()=>w.filtering.set(false)}/>
      <Filters w={w} width={width()} height={height()} close={()=>w.filtering.set(false)}/>
    </If>
  </>;
}
