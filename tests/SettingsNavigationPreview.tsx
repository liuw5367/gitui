import { mount, signal, View } from "nsh";
import { colors } from "../src/design/theme";
import { Navigation } from "../src/settings/Navigation";
import { Button, Label } from "../src/ui/Controls";

mount(() => {
  const page = signal("General");
  const disabled = signal(false);
  return (
    <View class="flex-1 flex-row" style={{ backgroundColor: colors().canvas }}>
      <Navigation page={page()} disabled={disabled()} change={page.set} />
      <View class="p-3 gap-3">
        <Label text={"Page: " + page()} />
        <Button label="Toggle navigation" action={() => disabled.update((v) => !v)} />
      </View>
    </View>
  );
});
