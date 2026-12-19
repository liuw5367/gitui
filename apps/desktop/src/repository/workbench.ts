import { references, type Ref } from "../git/refs";
import { defaults, loadLists, reconcile, saveLists } from "./changelists";
import { signal } from "nsh";
import { changes, statistics } from "../git/changes";
import type { Change } from "../git/parse";
import { Session } from "./session";
import type { Group } from "../ui/files/tree";

export class Workbench extends Session {
  files = signal<Change[]>([]);
  active = signal<Change | null>(null);
  tab = signal("Changes");
  sidebar = signal(true);
  head = signal("");
  refs = signal<Ref[]>([]);
  target = signal<Ref | null>(null);
  locate(ref: Ref) {
    this.target.set(ref);
    this.showFile(null);
  }
  lists = signal(defaults());
  setMode(staging: boolean) {
    this.lists.set({...this.lists(), staging});
    this.persist();
  }
  private persist() {
    void saveLists(this.repo.root, this.lists()).catch(() =>
      this.errors.update(old => ({...old, Storage:"Could not save changelists"})));
  }
  groups(): Group[] {
    const names = {work:"Unstaged",index:"Staged",conflict:"Conflicts",untracked:"Unversioned Files"};
    const state = this.lists();
    if (!state.staging) {
      const owners = new Map(state.assignments);
      const tracked = this.files().filter(f => f.source === "work" || f.source === "index");
      return [
        { title:names.conflict, files:this.files().filter(f => f.source === "conflict") },
        ...state.lists.map(list => ({title:list.title, files:tracked.filter(f => (owners.get(f.path) ?? "default") === list.id)})),
        { title:names.untracked, files:this.files().filter(f => f.source === "untracked") },
      ];
    }
    return Object.entries(names).map(([source,title]) =>
      ({ title, files:this.files().filter(f => f.source === source) }));
  }
  showFile(file: Change | null) {
    this.active.set(file);
  }
  refresh() {
    this.cancel("Statistics");
    void this.read("Changes", async git => Promise.all([changes(git), loadLists(this.repo.root)]), ([rows, lists]) => {
      this.lists.set(reconcile(lists, rows));
      this.persist();
      this.files.set(rows);
      void this.read("Statistics", git => statistics(git,rows), files => this.files.set(files));
    });
    void this.read("Branches", references, value => {
      this.head.set(value.head);
      this.refs.set(value.refs);
    });
  }
}
