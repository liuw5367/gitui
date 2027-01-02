import base from "../theme.json";
import { Window } from "nsh/desktop";
import { colors } from "../src/design/theme";
import { effect, signal, setTheme, mount, Text, token, View } from "nsh";
import { appearance, standard } from "../src/design/appearance";
import { installUiTheme, uiTheme } from "../src/design/uiTheme";
import { Button } from "../src/ui/Controls";

function Preview() {
  installUiTheme();
  const other = signal("");
  function Secondary() {
    effect(() => {
      other.set(token("primary").slice(0, 7).toLowerCase());
    });
    return <Text>Secondary</Text>;
  }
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
      <Button
        label="Show window"
        action={() => Window.open(Secondary, { id: "secondary", title: "Secondary" })}
      />
      <Button
        label="Purple"
        action={() => setTheme(uiTheme({ ...standard, systemAccent: true }, "#aa44dd"))}
      />
      <Button label="Restore theme" action={() => appearance.set(standard)} />
      <Button
        label="Alternate theme"
        action={() =>
          setTheme({
            cssVars: {
              ...base.cssVars,
              light: { ...base.cssVars.light, background: "oklch(1 0 0)", primary: "#aa44dd" },
              dark: { ...base.cssVars.dark, primary: "#aa44dd" },
            },
          })
        }
      />
      <Button label="Reset accent" action={() => setTheme(null)} />
      <Text>
        {[colors().accent, colors().focusRing, token("button-link-foreground").slice(0, 7), other()]
          .join(" ")
          .toLowerCase()}
      </Text>
      <Text>{[colors().canvas, colors().selected, colors().positive].join(" ").toLowerCase()}</Text>
    </View>
  );
}

mount(Preview);
