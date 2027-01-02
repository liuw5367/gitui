import { mount, signal, Text, View } from "nsh";
import { Button, NavigationTabs } from "../src/ui/Controls";

mount(() => {
  const value = signal("Changes");
  const locked = signal(true);
  return (
    <View style={{ width: 320 }}>
      <NavigationTabs
        label="Workspace"
        options={["Changes", "Branches", "Files"]}
        value={value()}
        change={value.set}
        disabled={locked() ? "Branches" : undefined}
        shortcuts={{ Files: "⌘2" }}
        badge={{ item: "Changes", text: "3", hint: "Pending changes", warning: true }}
      />
      <Text>{"Selected: " + value()}</Text>
      <Button label="Enable branches" action={() => locked.set(false)} />
    </View>
  );
});
