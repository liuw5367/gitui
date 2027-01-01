import { mount, Text, token, View } from "nsh";
import { appearance, standard } from "../src/design/appearance";
import { installUiTheme } from "../src/design/uiTheme";
import { Button } from "../src/ui/Controls";

function Preview() {
  installUiTheme();
  return (
    <View class="gap-3">
      <Text>{String(token("card-padding")) + " / " + token("font-sans")}</Text>
      <Text>{String(token("text-control-sm"))}</Text>
      <Button
        label="Compact theme"
        action={() =>
          appearance.set({ ...standard, density: "Compact", size: 16, family: "Menlo" })
        }
      />
      <Button label="Restore theme" action={() => appearance.set(standard)} />
    </View>
  );
}

mount(Preview);
