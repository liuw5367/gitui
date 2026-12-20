import { Hint } from "../ui/Controls";
import { t } from "../settings/i18n";
import { View } from "nsh";
import { MenuButton } from "nsh/base";
import { changeFiles } from "../git/write";
import type { Change } from "../git/parse";
import { colors } from "../design/theme";
import { Icon } from "../ui/Icon";
import { Button, Label } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function FileActions(p: { w: Workbench }) {
  const w = p.w;
  const pending = w.discard;
  function execute(action: string, files: Change[]) {
    pending.set([]);
    void w.write(action, async git => { await changeFiles(git,files,action); });
  }
  return <>
    <MenuButton tooltip={<Hint label="Checked file actions"/>} accessibilityLabel="Checked file actions" disabled={w.files().some(f=>f.source==="conflict") || !w.checked().size || !!w.writing()}
      style={{width:26,height:28}} class="items-center justify-center"
      items={[
        {id:"Stage",label:t("Stage"),disabled:w.included().some(f => f.source==="index")},
        {id:"Unstage",label:t("Unstage"),disabled:w.included().some(f => f.source!=="index")},
        {id:"Ignore",label:t("Add to .gitignore"),disabled:w.included().some(f => f.source!=="untracked")},
        {id:"Discard",label:t("Discard unstaged changes…"),destructive:true,
          disabled:w.included().some(f => f.source!=="work" || !["M","D","T"].includes(f.status))},
      ]} onSelect={e => e.id==="Discard" ? pending.set(w.included()) : execute(e.id,w.included())}>
      <Icon name="Ellipsis" color={w.checked().size ? colors().ink : colors().muted} />
    </MenuButton>
  </>;
}

export function ConfirmDiscard(p: { w: Workbench }) {
  const pending = p.w.discard;
  return <If when={pending().length}>
      <View class="p-3 justify-center gap-2" style={{backgroundColor:colors().canvas,zIndex:10}}>
        <Label text={"Discard "+pending().length+" unstaged changes?"} bold tone="negative" />
        <Label text={pending()[0]?.path ?? ""} />
        <Label text={t("Cannot be undone.")} />
        <Button label="Cancel" action={() => pending.set([])} />
        <Button label="Discard changes" action={() => {
          const files = pending();
          pending.set([]);
          void p.w.write("Discard",async git => { await changeFiles(git,files,"Discard"); });
        }} />
      </View>
    </If>;
}
