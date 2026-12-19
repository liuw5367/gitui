import { mount, Text, View } from "nsh";

function App() {
  return <View class="flex-1 items-center justify-center bg-background">
    <Text class="text-foreground">GitUI</Text>
  </View>;
}

mount(App);
