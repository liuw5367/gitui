import { Menu } from "nsh/desktop";
import type { ContextMenuEvent } from "nsh/types";
import type { Action, Target } from "../git/branches";
import type { Workbench } from "./workbench";

export function options(target:Target) {
  const items:{id:Action;label:string}[] = [];
  if (target.kind==="Local" && !target.current) items.push({id:"Switch",label:"Switch"});
  if (target.kind==="Remotes") items.push({id:"Track",label:"Checkout tracking branch…"});
  items.push({id:"Create",label:"New branch from here…"});
  if (target.kind==="Commit") items.push({id:"Cherry-pick",label:"Cherry-pick…"});
  if (target.kind==="Commit" || target.kind==="Tags") items.push({id:"Detach",label:"Checkout commit…"});
  if (target.kind==="Local") {
    items.push({id:"Rename",label:"Rename branch…"});
    if (!target.current) items.push({id:"Delete",label:"Delete branch…"});
  }
  if (!target.current) items.push({id:"Merge",label:"Merge into current…"},
    {id:"Rebase",label:"Rebase current onto…"});
  return items;
}

export function context(w:Workbench,target:Target,e:ContextMenuEvent) {
  if (w.writing() || w.pending()) return;
  void Menu.popup(options(target).map(item => ({
    label:item.label,onSelect:()=>w.request(item.id,target)
  })),e.pagePosition).catch(err => w.errors.update(old=>({...old,Menu:String(err)})));
}
