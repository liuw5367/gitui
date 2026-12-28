import { MenuTrigger } from "../ui/MenuTrigger";
import { t } from "../settings/i18n";
import { computed, View } from "nsh";
import type { Change } from "../git/parse";
import { shortcut, shortcutLabel } from "../settings/shortcuts";
import { Button, Label } from "../ui/Controls";
import { identity } from "../ui/files/tree";

export function FileNavigation(p: {
  files: Change[];
  current: Change | null;
  open: (file: Change) => void;
  enabled: boolean;
  last?: boolean;
  narrow?: boolean;
  history?: () => void;
  find?: () => void;
  samePath?: boolean;
}) {
  const index = computed(() => {
    const file = p.current;
    return file
      ? p.files.findIndex((f) =>
          p.samePath ? f.path === file.path : identity(f) === identity(file),
        )
      : -1;
  });
  const can = (step: number) => p.enabled && index() >= 0 && !!p.files[index() + step];
  function move(step: number) {
    if (can(step)) p.open(p.files[index() + step]);
  }
  shortcut(
    "previousFile",
    () => move(-1),
    { when: "notEditing" },
    () => can(-1),
  );
  shortcut(
    "nextFile",
    () => move(1),
    { when: "notEditing" },
    () => can(1),
  );
  return (
    <If when={index() >= 0 && p.files.length > 1}>
      <If
        when={p.narrow}
        else={
          <View class="flex-row items-center mx-3 gap-1" style={{ flexShrink: 0 }}>
            <Button
              compact
              tiny
              icon="ArrowLeft"
              label="Previous File"
              shortcut={shortcutLabel("previousFile")}
              disabled={!can(-1)}
              action={() => move(-1)}
            />
            <Label size="meta" text={index() + 1 + " / " + p.files.length} />
            <Button
              compact
              tiny
              icon="ArrowRight"
              label="Next File"
              shortcut={shortcutLabel("nextFile")}
              selected={p.last && can(1)}
              disabled={!can(1)}
              action={() => move(1)}
            />
          </View>
        }
      >
        <MenuTrigger
          small
          text={index() + 1 + "/" + p.files.length}
          accessibilityLabel="Navigate files"
          items={[
            { id: "prev", label: t("Previous File"), disabled: !can(-1) },
            { id: "next", label: t("Next File"), disabled: !can(1) },
            ...(p.find ? [{ id: "find", label: t("Find in Changes") }] : []),
            ...(p.history ? [{ id: "history", label: t("Show File History") }] : []),
          ]}
          onSelect={(e) =>
            e.id === "find"
              ? p.find?.()
              : e.id === "history"
                ? p.history?.()
                : move(e.id === "prev" ? -1 : 1)
          }
        />
      </If>
    </If>
  );
}
