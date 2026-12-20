import { Hint } from "../ui/Controls";
import { t } from "../settings/i18n";
import { signal, View } from "nsh";
import { MenuButton } from "nsh/base";
import { colors } from "../design/theme";
import { popStash, saveStash, type Stash } from "../git/stash";
import { Button } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";

export function StashActions(p:{w:Workbench}) {
  const w=p.w;
  const choice=signal<{saved:Stash|null}|null>(null);
  const dirty=()=>w.files().some(f=>f.source!=="untracked");
  const blocked=()=>!!w.writing() || !!w.pending() || w.files().some(f=>f.source==="conflict") ||
    w.busy().some(k=>["Changes","Stash","Operation"].includes(k));
  function confirm() {
    const request=choice();
    if (!request || blocked()) return;
    choice.set(null);
    const saved=request.saved;
    void w.write(saved?"Pop stash":"Stash",async git=>{
      if (saved) await popStash(git,saved);
      else await saveStash(git,"Manual");
    });
  }
  return <If when={choice()} else={
    <MenuButton tooltip={<Hint label="Stash actions"/>} accessibilityLabel="Stash actions" disabled={blocked()} style={{width:26,height:28}}
      class="items-center justify-center" items={[
        {id:"manage",label:t("Manage stashes…")},
        {id:"stash",label:t("Stash tracked changes…"),disabled:!dirty()},
        ...(w.stash()?[{id:"summary",label:w.stash()!.title,disabled:true}]:[]),
        {id:"pop",label:t("Pop stash…"),disabled:dirty() || !w.stash()}
      ]} onSelect={e=>{
        if (e.id==="manage") w.stashOpen.set(true);
        else if (e.id==="stash") choice.set({saved:null});
        else if (e.id==="pop" && w.stash()) choice.set({saved:w.stash()});
      }}>
      <Icon name="FolderGit2" color={w.stash()?colors().accent:colors().muted}/>
    </MenuButton>
  }>{request=>
    <View class="flex-row items-center">
      <Button compact icon="X" label="Cancel stash" action={()=>choice.set(null)}/>
      <Button label={request().saved?"Pop stash":"Stash"} disabled={blocked()} action={confirm}/>
    </View>
  }</If>;
}
