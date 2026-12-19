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
  const commits = w.history().filter(c=>c.sha===target.sha);
  const picked=w.picked();
  const multiple=picked.length>1 && picked.some(c=>c.sha===target.sha);
  const rewrite=(mode:"Edit message"|"Squash"|"Interactive rebase") => w.rewrite.set({
    mode,head:w.head(),sha:w.headSha(),ref:w.current(),selected:mode==="Squash"?[...picked].reverse():commits
  });
  void Menu.popup([
    target.kind==="Commit" && {label:"Edit commit message…",onSelect:()=>rewrite("Edit message")},
    target.kind==="Commit" && multiple && {label:"Squash commits…",onSelect:()=>rewrite("Squash")},
    target.kind==="Commit" && {label:"Interactive rebase…",onSelect:()=>rewrite("Interactive rebase")},
    target.kind==="Commit" && w.undo()?.sha===target.sha && {label:"Undo last rewrite…",onSelect:()=>w.restoring.set(true)},
    ...options(target).map(item => ({
    label:item.label,onSelect:()=>w.request(item.id,target)
  }))],e.pagePosition).catch(err => w.errors.update(old=>({...old,Menu:String(err)})));
}
