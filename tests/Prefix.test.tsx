import { test, expect } from "nsh/test";
import { withPrefix } from "../src/repository/commitPrefix";
test("prefix insertion, replacement and removal preserve scope and body", () => {
  expect(withPrefix("", "feat")).toBe("feat: ");
  expect(withPrefix("feat(api)!: 中文\r\n\r\nfix: body", "fix")).toBe(
    "fix(api)!: 中文\r\n\r\nfix: body",
  );
  expect(withPrefix("feat: hi", "feat")).toBe("feat: hi");
  expect(withPrefix("feat: hi", "")).toBe("hi");
  expect(withPrefix("custom: hi", "fix")).toBe("fix: custom: hi");
  expect(withPrefix("[#27] hi", "docs")).toBe("docs: [#27] hi");
});
