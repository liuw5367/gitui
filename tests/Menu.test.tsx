import { expect, test } from "nsh/test";
import { buttonGroups, enabledMenuAction } from "../src/ui/menu";

test("menu commands are checked against the current groups and disabled state", () => {
  const groups = buttonGroups(
    [],
    [{ id: "copy", label: "Copy" }],
    [
      { id: "checked", label: "Show details", checked: true },
      { id: "locked", label: "Locked", disabled: true },
      {
        id: "sub",
        label: "More",
        items: [{ id: "nested", label: "Nested" }],
      },
      {
        id: "disabled-sub",
        label: "Unavailable",
        disabled: true,
        items: [{ id: "hidden", label: "Hidden" }],
      },
    ],
  );
  expect(groups.length).toBe(2);
  expect(enabledMenuAction(groups, "copy")).toBe(true);
  expect(enabledMenuAction(groups, "checked")).toBe(true);
  expect(enabledMenuAction(groups, "nested")).toBe(true);
  expect(enabledMenuAction(groups, "locked")).toBe(false);
  expect(enabledMenuAction(groups, "hidden")).toBe(false);
  expect(enabledMenuAction(groups, "sub")).toBe(false);
  expect(enabledMenuAction(groups, "removed")).toBe(false);
});
