import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { chooseSide, sideSelection, selectionSides } from "../../git/mergeBlocks";
export function MergeActionsExample() {
  const pick = signal(selectionSides(undefined));
  const sides = ["left", "right"] as const;
  const result = () =>
    sideSelection(pick()) ??
    (pick().left === "ignore" && pick().right === "ignore" ? "Base" : "Unresolved");
  return (
    <View class="gap-3">
      <Each of={[...sides]}>
        {(s) => (
          <View class="flex-row items-center gap-3">
            <Label
              grow
              text={s() === "left" ? "Current · enableSearch()" : "Incoming · enablePreview()"}
            />
            <Button
              label={"Accept " + s()}
              selected={pick()[s()] === "accept"}
              action={() => pick.set(chooseSide(pick(), s(), "accept"))}
            />
            <Button
              label={"Ignore " + s()}
              selected={pick()[s()] === "ignore"}
              action={() => pick.set(chooseSide(pick(), s(), "ignore"))}
            />
          </View>
        )}
      </Each>
      <Label bold text={"Result · " + result()} />
      <Label
        mono
        text={[
          pick().left === "accept" ? "enableSearch()" : "",
          pick().right === "accept" ? "enablePreview()" : "",
        ]
          .filter(Boolean)
          .join("  ")}
      />
      <Button label="Reset block" action={() => pick.set(selectionSides(undefined))} />
    </View>
  );
}
