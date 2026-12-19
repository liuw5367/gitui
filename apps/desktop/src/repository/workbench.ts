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
  groups(): Group[] {
    const names = {work:"Unstaged",index:"Staged",conflict:"Conflicts",untracked:"Unversioned Files"};
    return Object.entries(names).map(([source,title]) =>
      ({ title, files:this.files().filter(f => f.source === source) }));
  }
  showFile(file: Change | null) {
    this.active.set(file);
  }
  refresh() {
    this.cancel("Statistics");
    void this.read("Changes", changes, rows => {
      this.files.set(rows);
      void this.read("Statistics", git => statistics(git,rows), files => this.files.set(files));
    });
    void this.read("Head", git => git.run(["rev-parse","--abbrev-ref","HEAD"]), value => this.head.set(value.trim()));
  }
}
