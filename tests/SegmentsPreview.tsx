import { mount, signal, Text, View } from "nsh";
import { Segments } from "../src/ui/Controls";

mount(() => {
  const value = signal("Changes");
  return (
    <View style={{ width: 320 }}>
      <Segments
        label="Workspace"
        options={["Changes", "Branches", "Files"]}
        value={value()}
        change={value.set}
        disabled="Branches"
        shortcuts={{ Files: "⌘2" }}
        badge={{ item: "Changes", text: "3", hint: "Pending changes", warning: true }}
      />
      <Text>{"Selected: " + value()}</Text>
    </View>
  );
});
