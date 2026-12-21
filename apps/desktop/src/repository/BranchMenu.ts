import { t } from "../settings/i18n";
import { Menu } from "nsh/desktop";
import type { ContextMenuEvent } from "nsh/types";
import type { Action, Target } from "../git/branches";
import type { Workbench } from "./workbench";

export function options(target:Target) {
  const items:{id:Action;label:string}[] = [];
  if (target.kind==="Local" && !target.current) items.push({id:"Switch",label:t("Switch")});
  if (target.kind==="Remotes") items.push({id:"Track",label:t("Checkout tracking branch…")});
  items.push({id:"Create",label:t("New branch from here…")});
  if (target.kind==="Commit") items.push({id:"Cherry-pick",label:t("Cherry-pick…")});
  if (target.kind==="Commit" || target.kind==="Tags") items.push({id:"Detach",label:t("Checkout commit…")});
  if (target.kind==="Local") {
    items.push({id:"Rename",label:t("Rename branch…")});
    if (!target.current) items.push({id:"Delete",label:t("Delete branch…")});
  }
  if (!target.current) items.push({id:"Merge",label:t("Merge into current…")},
    {id:"Rebase",label:t("Rebase current onto…")});
  return items;
}

export function context(w:Workbench,target:Target,e:ContextMenuEvent) {
  if (w.writing() || w.pending()) return;
  const commits = w.history().filter(c=>c.sha===target.sha);
  const picked=w.picked();
  const multiple=picked.length>1 && picked.some(c=>c.sha===target.sha);
  const rewrite=(mode:"Edit message"|"Squash"|"Interactive rebase") => w.rewrite.set({
    mode,head:w.head(),sha:w.headSha(),ref:w.current(),selected:mode==="Squash"?[...picked].reverse():commits
  });
  const action=(id:Action,label:string)=>({label,onSelect:()=>w.request(id,target)});
  const separator={type:"separator"} as const;
  const items=options(target).flatMap(({id,label})=>{
    if(target.kind!=="Commit") return [action(id,label)];
    if(id==="Create") return [action(id,label),action("Tag",t("New tag…")),separator];
    return [action(id,label)];
  });
  void Menu.popup([
    target.kind==="Commit" && commits.length>0 && picked.length>0 && !picked.some(c=>c.sha===target.sha) && {
      label:t("Add to selection"),onSelect:()=>w.select(commits[0],{platform:true,shift:false})
    },
    ...items,
    target.kind==="Commit" && separator,
    target.kind==="Commit" && {label:t("Edit commit message…"),onSelect:()=>rewrite("Edit message")},
    target.kind==="Commit" && multiple && {label:t("Squash commits…"),onSelect:()=>rewrite("Squash")},
    target.kind==="Commit" && {label:t("Interactive rebase…"),onSelect:()=>rewrite("Interactive rebase")},
    target.kind==="Commit" && w.undo()?.sha===target.sha && {label:t("Undo last rewrite…"),onSelect:()=>w.restoring.set(true)},
  ],e.pagePosition).catch(err => w.errors.update(old=>({...old,Menu:String(err)})));
}
