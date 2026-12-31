import { signal, View } from "nsh";
import { Button, Segments } from "../Controls";
import { GitPage } from "../../settings/pages/Git";
import { PerformancePage } from "../../settings/pages/Performance";
import { gitDefaults } from "../../settings/git";
import { historyDefaults } from "../../settings/performance";
export function SettingsExample() {
  const tab = signal("Git"),
    git = signal(gitDefaults),
    perf = signal(historyDefaults);
  return (
    <View class="gap-3">
      <Segments
        label="Sample settings"
        options={["Git", "Performance"]}
        value={tab()}
        change={tab.set}
      />
      <View style={{ height: 400 }}>
        <If when={tab() === "Git"} else={<PerformancePage value={perf()} change={perf.set} />}>
          <GitPage value={git()} change={git.set} />
        </If>
      </View>
      <Button
        label="Restore sample defaults"
        action={() => (tab() === "Git" ? git.set(gitDefaults) : perf.set(historyDefaults))}
      />
    </View>
  );
}
