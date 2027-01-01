import { mount, signal, Text } from "nsh";
import { SearchModes } from "../src/repository/SearchModes";

mount(() => {
  const mode = signal<"Commands" | "Files" | "Text">("Commands");
  return (
    <>
      <SearchModes mode={mode()} change={mode.set} />
      <Text>{"Current mode: " + mode()}</Text>
    </>
  );
});
