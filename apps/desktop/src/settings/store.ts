import { frequency, type Frequency } from "./schedule";
import { signal, Storage } from "nsh";
import { configure, detect, system, type Tools, type Runtime } from "./tools";

export type Settings={updates:Frequency;language:"English"|"中文";date:"Compact"|"Absolute"|"Relative";tools:Tools;roots:string[];repositories:string[]};
export const defaults:Settings={updates:"Weekly",language:"English",date:"Compact",tools:system,roots:[],repositories:[]};
export const settings=signal<Settings>(defaults);
export const settingsError=signal("");
const key="gitui.settings.1";
export async function saveSettings(next:Settings,value:Runtime) {
  await Storage.setItem(key,JSON.stringify(next));
  configure(value);settings.set(next);settingsError.set("");
}
export async function loadSettings() {
  try {
    const raw=await Storage.getItem(key);
    if (raw) {
      const data=JSON.parse(raw);
      const paths=(list:unknown)=>Array.isArray(list)?list.filter(s=>typeof s==="string" && s.startsWith("/")):[];
      settings.set({updates:frequency(data.updates),language:data.language==="中文"?"中文":"English",date:["Absolute","Relative"].includes(data.date)?data.date:"Compact",
        roots:paths(data.roots),repositories:paths(data.repositories),tools:{...system,...data.tools}});

    }
    configure(await detect(settings().tools));
  } catch(e) {settingsError.set(String(e));}
}
