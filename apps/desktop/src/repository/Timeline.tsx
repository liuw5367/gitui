import { t } from "../settings/i18n";
import { settings } from "../settings/store";
import { formatDate } from "../settings/format";
import { context } from "./BranchMenu";
import { graph } from "../git/graph";
import { Graph } from "../ui/Graph";
import { ShortSha } from "../ui/Sha";
import { cleanup, computed, effect, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import type { ListRef } from "nsh/types";
import { colors, glyph, layout, type } from "../design/theme";
import { searchStyle, Label, Button } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function Timeline(p: {w: Workbench}) {
  const w = p.w;
  const multi = signal(false);
  function openFilter(tab:string) {
    w.filterTab.set(tab);
    w.filtering.set(true);
  }
  const wide = signal(true);
  const dateWidth=()=>Math.ceil((settings().date==="Absolute"?145:85)*type.meta/12);
  const shaWidth=()=>Math.ceil(58*type.small/11);
  let ref: ListRef | undefined;
  let delay: number | undefined;
  cleanup(() => { clearTimeout(delay); ref=undefined; });
  const showGraph = () => !w.fileScope() && !w.search() && !w.authors().length && w.tab()!=="Branches";
  const picked = computed(()=>new Set(w.picked().map(item=>item.sha)));
  const lanes = computed(() => graph(showGraph()?w.history():[]));
  const graphWidth = computed(() => Math.min(wide()?100:48,16+12*Math.max(0,...Array.from(lanes().values(),l => l.column))));
  const badges = computed(() => {
    const map = new Map<string,string>();
    for (const r of w.refs()) if (r.current || !map.has(r.sha)) map.set(r.sha,r.name);
    return map;
  });
  effect(() => {
    const target = w.target();
    if (!target || w.tab() !== "Branches") return;
    const index = w.history().findIndex(c => c.sha === target.sha);
    if (index >= 0) {
      const timer = setTimeout(() => ref?.scrollToIndex({index,viewPosition:0.35,animated:false}),40);
      return () => clearTimeout(timer);
    }
  });
  function move(delta: number, shift:boolean) {
    const current=w.history().findIndex(c => c.sha === w.selected()?.sha);
    const last=w.history().length-1;
    const i=current<0?(delta>1?last:0):Math.max(0,Math.min(last,current+delta));
    if (i===current) return;
    if (w.history()[i]) {
      w.select(w.history()[i],{platform:false,shift});
      ref?.scrollToIndex({index:i,viewPosition:0.5,animated:false});
    }
  }
  return <View class="flex-1" onLayout={e => wide.set(e.bounds.size.width > 670)}>
    <View class="flex-row items-center px-3 gap-2 h-11">
      <If when={w.fileScope()} else={<Label text={t("History")} size="title" bold />}>{scope =>
        <View class="flex-row items-center" style={{maxWidth:wide()?240:145}}>
          <Label text={scope().path} size="meta" bold tone="accent"/>
          <Button label="Exit file history" compact icon="X" action={() => w.follow(null)}/>
        </View>
      }</If>
      <Label text={w.busy().includes("History") ? t("Loading…") : w.range()} tone="muted" size="meta" grow />
      <Button label="Select commits" compact icon="SquareCheck" primary={multi()} action={() => multi.set(!multi())}/>
      <If when={!w.fileScope()}>
      <Each of={["Branches","Authors"]}>{tab=>{
        const count=()=>tab()==="Branches"?w.branches().length:w.authors().length;
        return <View role="button" focusable accessibilityLabel={"Filter "+tab()} onPress={()=>openFilter(tab())}
          class="flex-row items-center gap-1 px-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
          style={{height:layout.button,backgroundColor:count()?colors().selected:undefined}}>
          <Label text={t(tab())+(count() && wide()?" "+count():"")} size="meta" tone={count()?"accent":"ink"}/>
          <Icon name="ChevronDown" size={11} color={colors().muted}/>
        </View>;
      }}</Each>
      </If>
      <If when={!w.fileScope()}><View class="flex-row items-center px-2 gap-1 rounded-md" style={{backgroundColor:colors().sidebar}}>
        <Icon name="Search" color={colors().muted} size={glyph.small}/>
        <Input accessibilityLabel="Search commits" value={w.search()} placeholder={t(wide()?"Message or SHA":"Search commits")}
          onChange={e => {
            w.search.set(e.value);
            w.cancel("History");
            w.more.set(false);
            clearTimeout(delay);
            delay = setTimeout(() => w.loadHistory(),240);
          }} style={searchStyle(wide()?190:104)} />
      </View></If>
    </View>
    <View class="flex-1" style={{flexDirection:"column"}}>
    <View class="flex-row items-center h-7 px-4 gap-3" style={{backgroundColor:colors().toolbar,borderTopWidth:1,borderBottomWidth:1,borderColor:colors().line}}>
      <Label text={t("Commit")} tone="muted" size="meta" grow />
      <If when={wide()}><View style={{ width:105 }}><Label text={t("Author")} size="meta" tone="muted"/></View></If>
      <View style={{width:dateWidth()}}><Label text={t("Date")} size="meta" tone="muted"/></View>
      <View style={{width:shaWidth()}}><Label text={t("SHA")} size="meta" tone="muted"/></View>
    </View>
    <If when={!w.history().length && !w.busy().includes("History")}>
      <View class="items-center py-8"><Label text={w.errors().History || t("No matching commits")} tone="muted"/></View>
    </If>
    <If when={w.start()}>
      <View class="flex-row justify-center">
        <Button label="Latest" action={() => w.loadHistory()} />
        <Button label="Load newer" action={() => w.loadHistory(false,true)} />
      </View>
    </If>
    <List class="flex-1" maintainVisibleContentPosition={{}} each={w.history()} estimatedItemSize={layout.historyRow} keyExtractor={item => item.sha}
      ref={node => {ref=node;}} onLoadMore={() => w.loadHistory(true)} loadMoreThreshold={1}
      onKeyDown={e => {
        if(w.filtering()) return;
        const step=e.key==="ArrowUp"?-1:e.key==="ArrowDown"?1:e.key==="Home"?-w.history().length:e.key==="End"?w.history().length:0;
        if(step) move(step,e.modifiers.shift); }}>
      {c => <View class="flex-row items-center px-4 gap-3 hover:bg-black/5 dark:hover:bg-white/10"
        style={{height:layout.historyRow,backgroundColor:(picked().size ? picked().has(c().sha) : w.selected()?.sha === c().sha) ? colors().selected : undefined}}
        onContextMenu={e=>context(w,{kind:"Commit",name:c().title,sha:c().sha,current:false},e)}
        role="button" focusable onPress={e => w.select(c(),{platform:multi() || e.modifiers.platform,shift:e.modifiers.shift})}>
        <If when={showGraph() && lanes().get(c().sha) && lanes().get(c().sha)!.column*12+12 <= graphWidth()}
          else={<Icon name={c().parents.length > 1 ? "GitMerge":"GitCommitHorizontal"} color={colors().accent} />}>
          <Graph row={lanes().get(c().sha)!} width={graphWidth()} />
        </If>
        <If when={wide() && badges().has(c().sha)}>
          <View class="rounded px-1 py-0.5" style={{maxWidth:120,backgroundColor:colors().selected}}>
            <Label text={badges().get(c().sha)!} tone="accent" size="small" bold />
          </View>
        </If>
        <Label text={c().title || "(no subject)"} size="meta" grow />
        <If when={wide()}><View style={{width:105}}><Label text={c().author} size="meta" tone="muted"/></View></If>
        <View style={{width:dateWidth()}}><Label text={formatDate(c().time)} size="meta" tone="muted"/></View>
        <View style={{width:shaWidth()}}><ShortSha value={c().sha} /></View>
      </View>}
    </List>
    <If when={w.more()}><Button label="Load more" action={() => w.loadHistory(true)} /></If>
    </View>
  </View>;
}
