import type { DiffViewStyles, MenuButtonItem } from "nsh/base";
import { colors } from "../../design/theme";
import type { Preferences } from "./preferences";

export function diffStyles(): DiffViewStyles {
  const c = colors();
  return {
    lineAdded:{backgroundColor:c.addition}, lineDeleted:{backgroundColor:c.removal},
    wordAdded:{backgroundColor:c.inlineAddition}, wordDeleted:{backgroundColor:c.inlineRemoval},
    lineNumber:{color:c.muted}, lineNumberAdded:{color:c.positive}, lineNumberDeleted:{color:c.negative},
    separator:{backgroundColor:c.sidebar,color:c.muted}, filler:{backgroundColor:c.toolbar},
  };
}

export function displayMenu(p: Preferences): MenuButtonItem[] {
  return [
    {id:"inline",label:"Inline differences",items:["word","char","none"].map((id,i)=>({
      id,label:["Word","Character","None"][i],checked:p.inline===id,
    }))},
    {id:"font",label:"Font size",items:[11,12,13,14,16].map(size=>({
      id:"size"+size,label:size+" pt",checked:size===p.size,
    }))},
    {id:"syntax",label:"Syntax highlighting",checked:p.syntax},
    {id:"numbers",label:"Line numbers",checked:p.numbers},
    {id:"wrap",label:"Soft wrap",checked:p.wrap},
  ];
}

export function displayChange(id:string, p:Preferences):Partial<Preferences> | undefined {
  if (id==="word" || id==="char" || id==="none") return {inline:id};
  if (id==="wrap" || id==="numbers" || id==="syntax") return {[id]:!p[id]};
  if (id.startsWith("size") && [11,12,13,14,16].includes(Number(id.slice(4))))
    return {size:Number(id.slice(4))};
}
