import { colorScheme, mount, setColorScheme, Storage, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { appearance } from "../src/design/appearance";
import { installUiTheme } from "../src/design/uiTheme";
import { SettingsPanel } from "../src/settings/SettingsPanel";
import { settingsOpen } from "../src/settings/shortcuts";
import { defaults, settings } from "../src/settings/store";
import { useTestStorage } from "../src/settings/storage";
import { Button } from "../src/ui/Controls";
import { openGallery } from "../src/ui/Gallery";

useTestStorage(Storage);
settings.set({ ...defaults, scheme: "light" });
setColorScheme("light");

mount(() => {
  installUiTheme();
  return (
    <Window id="main" title="Overlap" defaultSize={{ width: 900, height: 680 }}>
      <View class="flex-1 p-4 gap-3">
        <Button label="Open test gallery" action={openGallery} />
        <Button label="Open test settings" action={() => settingsOpen.set(true)} />
        <Button
          label="Apply external appearance"
          action={() => appearance.set({ ...appearance(), density: "Relaxed" })}
        />
        <Text>
          {[
            `Runtime ${appearance().density}`,
            `Saved ${settings().appearance.density}`,
            settings().scheme,
            colorScheme(),
          ].join(" · ")}
        </Text>
        <If when={settingsOpen()}>
          <SettingsPanel close={() => settingsOpen.set(false)} open={() => {}} />
        </If>
      </View>
    </Window>
  );
});
