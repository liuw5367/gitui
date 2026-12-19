import { openGallery } from "./src/ui/Gallery";
import { keymap } from "nsh";
import { mount, View } from "nsh";
import { colors } from "./src/design/theme";
import { Label } from "./src/ui/Controls";

function App() {
  keymap.bind("mod+shift+d", openGallery);
  return <View class="flex-1 items-center justify-center" style={{ backgroundColor: colors().canvas }}>
    <Label text="GitUI" size="heading" bold />
  </View>;
}
mount(App);
