import { Favorite } from "./BranchPicker";
import { t } from "../settings/i18n";
import { Sha } from "../ui/Sha";
import { context } from "./BranchMenu";
import { computed, signal, Scroll, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { searchStyle, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { CopyButton } from "../ui/Copy";
import type { Workbench } from "./workbench";

export function Branches(p: { w: Workbench }) {
  const query = signal("");
  const closed = signal<string[]>([]);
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
  const refs=(group:string)=>groups().get(group) ?? [];
  return <View class="flex-1 gap-2">
    <Input accessibilityLabel="Search branches and tags" placeholder={t("Search branches and tags")} value={query()} onChange={e => query.set(e.value)}
      style={searchStyle()} />
    <Scroll class="flex-1">
      <Each of={["Favorites","Recent branches","Local","Remotes","Tags"]}>{group =>
        <If when={refs(group()).length || (!query() && (group()==="Tags" || group()==="Remotes"))}>
          <View role="button" class="flex-row items-center gap-1 py-2" onPress={() => closed.update(old =>
            old.includes(group()) ? old.filter(g => g !== group()) : [...old,group()])}>
            <Icon name={closed().includes(group()) ? "ChevronRight" : "ChevronDown"} color={colors().muted} size={13}/>
            <Label text={t(group())+" · "+refs(group()).length} tone="muted" size="meta" bold />
          </View>
          <If when={query() || !closed().includes(group())}>
            <Each of={refs(group())}>{r =>
              <View onContextMenu={e=>context(p.w,r(),e)} class="flex-row items-center px-1 rounded-md hover:bg-black/5"
                style={{backgroundColor:p.w.target()?.full === r().full ? colors().selected : undefined}}>
                <View class="flex-row items-center flex-1 gap-2 py-1" role="button" onPress={() => p.w.locate(r())}>
                  <Icon name={r().current ? "Check" : r().kind==="Remotes"?"Cloud":r().kind==="Tags"?"Tag":"GitBranch"} color={colors().accent} size={14}/>
                  <View class="flex-1">
                    <Label text={r().name} bold={r().current} />
                    <If when={r().upstream}><Label text={r().upstream+"  "+r().tracking} tone="muted" size="small"/></If>
                  </View>
                </View>
                <If when={r().kind!=="Tags"}><Favorite w={p.w} full={r().full}/></If>
                <CopyButton label={"Copy "+r().name} text={r().name} />
                <Sha value={r().sha} label={"Copy SHA "+r().name} />
              </View>
            }</Each>
          </If>
        </If>
      }</Each>
    </Scroll>
  </View>;
}
