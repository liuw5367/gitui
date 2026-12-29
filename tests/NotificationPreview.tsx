import { mount, signal, Text, View } from "nsh";
import { Button } from "../src/ui/Controls";
import { Feedback, FeedbackContext } from "../src/ui/Feedback";

function Preview() {
  const notify = FeedbackContext();
  const result = signal("");
  function show(name: string) {
    notify(name, "warning", 10000, {
      label: "Retry",
      run: () => result.update((old) => old + name),
    });
  }
  return (
    <View class="flex-1">
      <Button label="First" action={() => show("old")} />
      <Button label="Second" action={() => show("new")} />
      <Text>{"Result: " + result()}</Text>
    </View>
  );
}
mount(() => <Feedback render={Preview} />);
