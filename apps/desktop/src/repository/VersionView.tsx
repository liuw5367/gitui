import { cleanup, signal, View } from "nsh";
import { DiffView } from "nsh/base";
import { colors } from "../design/theme";
import { shortSha } from "../git/parse";
import { readPreview } from "../git/previewLimit";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { diffStyles } from "../ui/diff/display";
import type { Workbench } from "./workbench";

export const versionActions=["Compare with Local"];
type Request=NonNullable<ReturnType<Workbench["version"]>>;
export function VersionView(p:{w:Workbench;request:Request}) {
  const w=p.w;
  const {file,revision,mode}=p.request;
  const options=w.diffOptions;
  const patch=signal("");
  const caption=signal(shortSha(revision.sha)+" → "+t("Working Tree"));
  const close=()=>w.version.set(null);
  cleanup(()=>w.cancel("Version"));
  const flags=["--no-ext-diff","--no-textconv","--no-color","--no-renames","-U"+options().context];
  function compare(args:string[]) {
    patch.set("");
    void w.read("Version",git=>readPreview(git,["diff",...flags,...args]),result=>{
      patch.set(result.text ?? "");
      if(result.message) w.errors.update(e=>({...e,Version:t(result.message!)}));
    });
  }
  compare([revision.sha,"--",file.path]);
  return <View class="absolute inset-0" style={{backgroundColor:colors().canvas}}>
    <View class="flex-row items-center px-3 gap-2 h-10" style={{backgroundColor:colors().toolbar}}>
      <Label text={t(mode)} bold/>
      <Label text={file.path} grow/>
      <Button label="Close versions" compact icon="X" action={close}/>
    </View>
    <View class="px-3 py-2"><Label text={caption()} tone="accent" mono size="meta"/></View>
    <If when={patch()} else={<View class="flex-1 items-center justify-center">
      <Label text={w.errors().Version || t(w.busy().includes("Version")?"Loading…":"No differences")} tone={w.errors().Version?"negative":"muted"}/>
    </View>}>
      <DiffView class="flex-1" patch={patch()} styles={diffStyles()} language={file.path} inline={options().inline}
        lineNumbers={options().numbers} highlighting={options().syntax} softWrap={options().wrap}
        fontFamily={options().family} fontSize={options().size} lineHeight={options().size+options().spacing}
        layout={options().mode==="Split"?"split":"unified"}/>
    </If>
  </View>;
}
