import { cleanup, signal, Storage } from "nsh";
import { Input } from "nsh/base";
import { colors, type } from "../design/theme";
import type { Workbench } from "./workbench";

// 仅保存应用草稿，不执行提交。目录、分组组成稳定键，快速切换时不能把迟到结果写给其他分组。
export function Draft(p: { w: Workbench; group: string }) {
  const key = "draft.v1:" + JSON.stringify([p.w.repo.root, p.group]);
  const text = signal("");
  let dirty = false;
  let edited = false;
  let timer: number | undefined;
  let closed = false;
  function failed() {
    if (!closed) p.w.errors.update(old => ({...old, Draft:"Draft storage unavailable"}));
  }
  function flush() {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    const save = text() ? Storage.setItem(key,text()) : Storage.removeItem(key);
    void save.catch(failed);
  }
  void Storage.getItem(key).then(value => {
    if (!closed && !edited && value) text.set(value);
  }).catch(failed);
  cleanup(() => { flush(); closed = true; });
  return <Input multiline accessibilityLabel="Draft" placeholder="Commit message" value={text()}
    onBlur={flush} onChange={e => {
      text.set(e.value);
      edited = true;
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(flush,300);
    }}
    style={{height:64,padding:8,borderRadius:6,backgroundColor:colors().canvas,
      borderWidth:1,borderColor:colors().line,color:colors().ink,fontSize:type.body}} />;
}
