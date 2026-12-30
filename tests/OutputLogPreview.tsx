import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { Feedback } from "../src/ui/Feedback";
import { OutputLog } from "../src/repository/OutputLog";
import { Workbench } from "../src/repository/workbench";

const w = new Workbench({ root: "/test", name: "test", version: "git version 2" });
w.operations.set([
  {
    id: 1,
    at: 0,
    label: "Merge",
    state: "Failed",
    duration: 200,
    commands: [{ id: 1, at: 0, command: "git merge topic", ms: 200, code: 1, stderr: "Conflict" }],
  },
]);

mount(() => (
  <Window id="main" title="Git Console" open>
    <Feedback
      render={() => <OutputLog w={w} close={() => {}} maximized={false} resize={() => {}} />}
    />
  </Window>
));
