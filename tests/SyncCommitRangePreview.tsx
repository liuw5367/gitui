import { mount, signal, View } from "nsh";
import { Button } from "../src/ui/Controls";
import { SyncCommitRange } from "../src/repository/SyncCommitRange";

mount(() => {
  const mode = signal("shared");
  return (
    <View class="flex-1 p-4 gap-2">
      <Button label="Shared" action={() => mode.set("shared")} />
      <Button label="Diverged" action={() => mode.set("diverged")} />
      <Button label="Untracked" action={() => mode.set("untracked")} />
      <SyncCommitRange
        tracking={mode() !== "untracked"}
        force={mode() === "diverged"}
        data={{
          counts: mode() === "diverged" ? ["2", "1"] : ["0", "0"],
          tips: mode() === "shared" ? [{ sha: "aaa11111", title: "Shared tip" }] : [],
          outgoing: mode() !== "shared" ? [{ sha: "bbb22222", title: "Local tip" }] : [],
          incoming: mode() === "diverged" ? [{ sha: "ccc33333", title: "Remote tip" }] : [],
        }}
      />
    </View>
  );
});
