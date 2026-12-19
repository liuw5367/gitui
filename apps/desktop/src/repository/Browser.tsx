import { pendingWrite } from "./workbench";
import { Workspace } from "./Workspace";
import { cleanup, keymap, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { colors, type } from "../design/theme";
import { Git } from "../git/executor";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { chooseFolder, discover, recent, remember, type Repository } from "./open";

export function Browser() {
  const current = signal<Repository | null>(null);
  const paths = signal<string[]>([]);
  const picker = signal(false);
  const query = signal("");
  const error = signal("");
  const writing = signal(false);
  const busy = signal(false);
  let pending: Git | undefined;
  let alive = true;
  let generation = 0;
  cleanup(() => { alive = false; generation++; pending?.cancel(); });
  function save(next: string[]) {
    paths.set(next);
    remember(next).catch(() => error.set("Could not save recent repositories"));
  }
  async function activate(path: string) {
    if (writing() || !path || !alive) return;
    const token = ++generation;
    pending?.cancel();
    pending = new Git(path);
    busy.set(true);
    error.set("");
    try {
      const repo = await discover(path, pending);
      const previous=pendingWrite(repo.root);
      if (previous) await previous;
      if (writing() || token !== generation || !alive) return;
      current.set(repo);
      save([repo.root, ...paths().filter(p => p !== repo.root)].slice(0, 20));
      picker.set(false);
      query.set("");
    } catch (e) {
      if (token === generation) error.set(String(e));
    } finally {
      if (token === generation) busy.set(false);
    }
  }
  recent().then(items => {
    if (!alive || generation) return;
    paths.set(items);
    if (items.length) void activate(items[0]);
  }).catch(() => error.set("Unable to read recent repositories"));
  async function browse() {
    if (writing()) return;
    if (current()) picker.set(true);
    const token = ++generation;
    pending?.cancel();
    busy.set(false);
    try {
      const path = await chooseFolder();
      if (token === generation) await activate(path);
    } catch (e) { if (token === generation) error.set(String(e)); }
  }
  function toggle() {
    if (writing() && !picker()) return;
    generation++;
    pending?.cancel();
    busy.set(false);
    query.set("");
    error.set("");
    picker.set(!picker());
  }
  keymap.bind("mod+o", browse);
  keymap.bind("mod+k", toggle);
  keymap.bind("escape", () => { if (picker()) toggle(); });
  const matches = () => paths().filter(p => p.toLowerCase().includes(query().toLowerCase()));
  return <View class="flex-1" style={{ backgroundColor: colors().sidebar }}>
    <Each of={current() ? [current()!] : []}>{repo => <Workspace repo={repo()} switcher={toggle} onWriting={v => writing.set(v)} />}</Each>
    <If when={picker() && current()}><View class="absolute inset-0 bg-black/10" onPress={toggle} /></If>
    <If when={!current() || picker()}>
      <View class="absolute self-center p-5 gap-3 rounded-xl shadow-md"
        style={{ top: 48, width: 470, maxHeight: "82%", backgroundColor: colors().canvas }}>
        <View class="flex-row items-center gap-2">
          <Icon name="FolderGit2" size={22} color={colors().accent} />
          <Label text={current() ? "Switch repository" : "GitUI"} size="heading" bold grow />
          <Button primary icon="FolderOpen" label="Open Repository…" action={browse} />
        </View>
        <View class="flex-row items-center gap-2">
          <Input accessibilityLabel="Repository path" class="flex-1" placeholder="Search or paste an absolute path"
            value={query()} onChange={e => query.set(e.value)}
            onSubmit={() => activate(query().startsWith("/") ? query() : matches()[0])}
            style={{ height: 32, paddingHorizontal: 8, borderRadius: 6, backgroundColor: colors().sidebar,
              color: colors().ink, fontSize: type.body }} />
          <Button label="Open" disabled={!query().startsWith("/") || busy()} action={() => activate(query())} />
        </View>
        <If when={busy()}><Label text="Opening repository…" tone="muted" /></If>
        <If when={error()}><View selectable><Text style={{ color: colors().negative, fontSize: type.meta }}>{error()}</Text></View></If>
        <Label text="Recent repositories" size="meta" bold tone="muted" />
        <If when={!matches().length}><Label text="No recent repositories" tone="muted" /></If>
        <Scroll style={{ flexShrink: 1 }}>
          <Each of={matches()}>{path =>
            <View class="flex-row items-center gap-2">
              <View class="flex-1 py-2 px-2 rounded-md hover:bg-black/5" role="button" onPress={() => activate(path())}>
                <Label text={path().split("/").pop()!} bold />
                <Label text={path()} size="meta" tone="muted"/>
              </View>
              <Button compact icon="X" label="Forget repository" action={() => save(paths().filter(p => p !== path()))} />
            </View>
          }</Each>
        </Scroll>
      </View>
    </If>
  </View>;
}
