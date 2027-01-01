import { mount, signal, View } from "nsh";
import { SelectControl } from "../src/ui/Select";

mount(() => {
  const value = signal("feature/new");
  return (
    <View class="gap-2">
      <SelectControl
        label="Target branch"
        value={value()}
        items={[{ value: "main", title: "main" }]}
        change={value.set}
      />
    </View>
  );
});
