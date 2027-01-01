import { mount, signal, View } from "nsh";
import { Button, Label } from "../src/ui/Controls";
import { patchLines } from "../src/ui/diff/PatchLines";

const long = "const longValue = " + "abcdefghij ".repeat(18);
const patch = [
  "diff --git a/file.ts b/file.ts",
  "index 1234567..7654321 100644",
  "--- a/file.ts",
  "+++ b/file.ts",
  "@@ -1,2 +1,2 @@",
  "-" + long,
  "+" + long,
  " context",
  "",
].join("\n");

function Preview() {
  const wrap = signal(false);
  const { Lines, checked } = patchLines(patch);
  return (
    <View class="flex-1 p-3 gap-2">
      <Button label="Toggle wrap" action={() => wrap.set(!wrap())} />
      <Label text={checked().size + " selected"} />
      <Lines wrap={wrap()} />
    </View>
  );
}

mount(Preview);
