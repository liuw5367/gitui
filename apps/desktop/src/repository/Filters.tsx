import { t } from "../settings/i18n";
import { cleanup, computed, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { searchStyle, Button, Label, Segments } from "../ui/Controls";
import { colors } from "../design/theme";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function Filters(p:{w:Workbench;close:()=>void}) {
  const w = p.w;
  cleanup(() => w.cancel("Authors"));
  const tab = signal("Branches");
  const query = signal("");
  const names = signal<string[]>([]);
  const branches = signal(w.branches());
  const authors = signal(w.authors());
  const branch = () => tab()==="Branches";
  const chosen = () => branch()?branches():authors();
  function switchTab(value:string) {
    query.set("");
    tab.set(value);
    if (!branch() && !names().length) void w.read("Authors",async git => {
      const unique = new Set<string>();
      let tail = "";
      await git.run(["log","--all","--no-show-signature","--format=%an <%ae>"],{chunk:text => {
        const lines = (tail+text).split("\n");
        tail = lines.pop()!;
        for (const line of lines) if (line) unique.add(line);
      }});
      if (tail) unique.add(tail);
      return [...unique].sort();
    },list => names.set(list));
  }
  const options = computed(() => {
    const values = branch()?w.refs().filter(r => r.kind!=="Tags").map(r => r.full):names();
    return [...new Set([...values,...chosen()])].filter(value => value.toLowerCase().includes(query().toLowerCase()));
  });
  function toggle(value:string) {
    const next = chosen().includes(value) ? chosen().filter(v => v!==value) : [...chosen(),value];
    if (branch()) branches.set(next); else authors.set(next);
  }
  return <View class="flex-1 px-3 gap-1">
    <View class="flex-row items-center gap-2">
      <View class="flex-1"><Segments label="Filter by" value={tab()} options={["Branches","Authors"]} change={switchTab}/></View>
      <Button label="Clear" action={() => { branches.set([]); authors.set([]); }} />
      <Button primary label="Apply" action={() => {
        w.branches.set(branches()); w.authors.set(authors()); w.loadHistory(); p.close();
      }} />
    </View>
    <Input accessibilityLabel="Filter options" value={query()} onChange={e => query.set(e.value)}
      placeholder={t(branch()?"Find branch":"Find author or email")} style={searchStyle()}/>
    <Label tone="muted" size="small" text={!branch() && w.busy().includes("Authors") ? "Loading authors…" :
      (!branch() && w.errors().Authors) || branches().length+" branches · "+authors().length+" authors"} />
    <List class="flex-1" each={options()} keyExtractor={v=>v} estimatedItemSize={26}>
      {value => <View role="button" accessibilityLabel={"Filter "+value()} class="flex-row items-center gap-2 hover:bg-black/5 dark:hover:bg-white/10"
        style={{height:26}} onPress={() => toggle(value())}>
        <Icon name={chosen().includes(value())?"SquareCheck":"Square"} size={14} color={colors().accent}/>
        <Label text={branch()?value().slice(5):value()} grow size="meta"/>
      </View>}
    </List>
  </View>;
}
