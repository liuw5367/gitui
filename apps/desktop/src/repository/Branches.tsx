import { RemotePanel } from "./RemotePanel";
import { stashMenu } from "./StashManager";
import { Favorite } from "./BranchPicker";
import { t } from "../settings/i18n";
import { refRows } from "./refTree";
import { context } from "./BranchMenu";
import { computed, signal, Scroll, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { searchStyle, Hint, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function Branches(p: { w: Workbench; gutter:number }) {
  const query = signal("");
  const closed = signal(new Set<string>());
  const searching=()=>!!query().trim();
  function toggle(id:string) {
    if(searching()) return;
    const next=new Set(closed());
    if(next.has(id)) next.delete(id); else next.add(id);
    closed.set(next);
  }
  const groups=computed(()=>{
    const term=query().trim().toLowerCase();
    const matches=p.w.refs().filter(r=>r.name.toLowerCase().includes(term));
    const byId=new Map(matches.map(r=>[r.full,r]));
    const ordered=(ids:string[])=>ids.flatMap(id=>byId.get(id) ?? []);
    return new Map([
      ["Favorites",ordered(p.w.favorites())],
      ["Recent branches",ordered(p.w.recentBranches())],
      ...["Local","Remotes","Tags"].map(kind=>[kind,matches.filter(r=>r.kind===kind)] as const),
    ]);
  });
  const stashes=()=>p.w.stashes().filter(row=>row.title.toLowerCase().includes(query().trim().toLowerCase()));
  const refs=(group:string)=>groups().get(group) ?? [];
  return <View class="flex-1 gap-2">
    <Input accessibilityLabel="Search branches and tags" placeholder={t("Search branches and tags")} value={query()} onChange={e => query.set(e.value)}
      style={searchStyle()} />
    <Scroll class="flex-1" style={{marginRight:-p.gutter}}>
      <View style={{paddingRight:p.gutter}}>
      <Each of={["Favorites","Recent branches","Local","Remotes","Tags"]}>{group =>
        <If when={refs(group()).length || (!query() && (group()==="Tags" || group()==="Remotes"))}>
          <View role="button" class="flex-row items-center gap-1 py-2" onPress={()=>toggle(group())}>
            <Icon name={!searching() && closed().has(group()) ? "ChevronRight" : "ChevronDown"} color={colors().muted} size={13}/>
            <Label text={t(group())+" · "+refs(group()).length} tone="muted" size="meta" bold />
          </View>
          <If when={searching() || !closed().has(group())}>
            <Each of={refRows(refs(group()),closed(),group(),searching())}>{row=>
              <View style={{paddingLeft:Math.min(row().depth,8)*12}}>
                <If when={row().path}>{path=>
                  <View role="button" focusable accessibilityLabel={path()} onPress={()=>toggle(path())}
                    class="flex-row items-center gap-1 px-1 py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10">
                    <Icon name={!searching() && closed().has(path())?"ChevronRight":"ChevronDown"} color={colors().muted} size={12}/>
                    <Icon name="Folder" color={colors().muted} size={14}/>
                    <Label text={row().name} grow/>
                  </View>
                }</If>
                <If when={row().ref}>{r=>
                  <View onContextMenu={e=>context(p.w,r(),e)} class="flex-row items-center px-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
                    style={{backgroundColor:p.w.target()?.full===r().full?colors().selected:undefined}}>
                    <View class="flex-row items-center flex-1 gap-2 py-1" role="button" focusable
                      accessibilityLabel={"Locate "+r().full} tooltip={<Hint label={r().name}/>} onPress={()=>p.w.locate(r())}>
                      <Icon name={r().current?"Check":r().kind==="Remotes"?"Cloud":r().kind==="Tags"?"Tag":"GitBranch"} color={colors().accent} size={14}/>
                      <View class="flex-1">
                        <Label text={row().name} bold={r().current}/>
                        <If when={r().upstream}><Label text={r().upstream+"  "+r().tracking} tone="muted" size="small"/></If>
                      </View>
                    </View>
                    <If when={r().kind!=="Tags"}><Favorite w={p.w} full={r().full}/></If>
                  </View>
                }</If>
              </View>
            }</Each>
          </If>
        </If>
      }</Each>
      <If when={stashes().length || !searching()}>
        <View role="button" class="flex-row items-center gap-1 py-2" onPress={()=>toggle("Stashes")}>
          <Icon name={closed().has("Stashes") && !searching()?"ChevronRight":"ChevronDown"} color={colors().muted} size={13}/>
          <Label text={t("Stashes")+" · "+stashes().length} tone="muted" size="meta" bold/>
        </View>
        <If when={searching() || !closed().has("Stashes")}>
          <Each of={stashes()}>{stash=><View role="button" accessibilityLabel={"View stash "+stash().index} focusable
            onPress={()=>p.w.inspectStash(stash())} onContextMenu={e=>stashMenu(p.w,stash(),e)}
            class="flex-row gap-2 items-center px-1 py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10">
            <Icon name="FolderGit2" size={14} color={colors().accent}/>
            <Label text={"stash@{"+stash().index+"} · "+stash().title} size="meta" grow/>
          </View>}</Each>
        </If>
      </If>
      <RemotePanel w={p.w} query={query()}/>
      </View>
    </Scroll>
  </View>;
}
