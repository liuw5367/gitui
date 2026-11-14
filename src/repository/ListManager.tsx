import { t } from "../settings/i18n";
import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../design/theme";
import { Icon } from "../ui/Icon";
import { fieldStyle, Button, Label } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function ListManager(p: { w: Workbench; gutter: number; close: () => void }) {
  const w = p.w;
  const name = signal("");
  const id = signal(w.lists().active);
  const selected = () => w.lists().lists.find((list) => list.id === id());
  const valid = () =>
    name().trim() &&
    !["Conflicts", "Unversioned Files", ...w.lists().lists.map((l) => l.title)].some(
      (t) => t.toLowerCase() === name().trim().toLowerCase(),
    );
  const rename = () => id() !== "default" && !!selected() && !!valid();
  const paths = () =>
    w.checked().size ? w.included().map((f) => f.path) : w.active() ? [w.active()!.path] : [];
  function change(action: string) {
    const state = w.lists();
    const title = name().trim();
    if (action === "Create" || action === "Rename") {
      if (!valid() || (action === "Rename" && !rename())) return;
      if (action === "Create") {
        id.set(String(Date.now()));
        w.updateLists({ ...state, lists: [...state.lists, { id: id(), title }] });
      } else
        w.updateLists({
          ...state,
          lists: state.lists.map((l) => (l.id === id() ? { ...l, title } : l)),
        });
      name.set("");
      return;
    }
    // 改变活动组时固定所有已有路径，只有新改动自动进入活动组。
    const owners = new Map(state.assignments);
    for (const f of w.files())
      if (f.source !== "untracked" && !owners.has(f.path)) owners.set(f.path, "default");
    if (action === "Move") {
      w.moveFiles(paths(), id());
      p.close();
      return;
    }
    if (action === "Delete" && id() !== "default") {
      for (const [path, owner] of owners) if (owner === id()) owners.set(path, "default");
      w.updateLists({
        ...state,
        assignments: [...owners],
        lists: state.lists.filter((l) => l.id !== id()),
        active: state.active === id() ? "default" : state.active,
      });
    } else
      w.updateLists({
        ...state,
        assignments: [...owners],
        active: action === "Activate" ? id() : state.active,
      });
    p.close();
  }
  return (
    <Scroll class="flex-1" style={{ marginRight: -p.gutter }}>
      <View class="gap-3" style={{ paddingRight: p.gutter }}>
        <View class="gap-1 p-1 rounded-md" style={{ backgroundColor: colors().canvas }}>
          <Each of={w.lists().lists}>
            {(item) => (
              <View
                role="button"
                accessibilityLabel={"Select changelist " + item().title}
                onPress={() => {
                  id.set(item().id);
                  name.set("");
                }}
                class="flex-row items-center gap-2 px-2 py-1 rounded-md"
                style={{ backgroundColor: item().id === id() ? colors().selected : undefined }}
              >
                <Icon
                  name={item().id === id() ? "Check" : "List"}
                  size={13}
                  color={item().id === id() ? colors().accent : colors().muted}
                />
                <Label
                  grow
                  text={
                    item().id === "default" && item().title === "Default Changelist"
                      ? t(item().title)
                      : item().title
                  }
                />
                <If when={w.lists().active === item().id}>
                  <Label text={t("Active")} tone="accent" />
                </If>
              </View>
            )}
          </Each>
        </View>
        <View class="gap-1">
          <Label text={t("List name")} size="meta" tone="muted" />
          <Input
            accessibilityLabel="List name"
            placeholder={t("New name")}
            value={name()}
            onChange={(e) => name.set(e.value)}
            style={fieldStyle("canvas")}
          />
          <View class="flex-row gap-1">
            <Button small label="Create" disabled={!valid()} action={() => change("Create")} />
            <Button small label="Rename" disabled={!rename()} action={() => change("Rename")} />
            <Button
              small
              label="Delete"
              disabled={id() === "default"}
              action={() => change("Delete")}
            />
          </View>
        </View>
        <View class="gap-1 pt-2" style={{ borderTopWidth: 1, borderColor: colors().line }}>
          <Button
            label="Set active"
            disabled={id() === w.lists().active}
            action={() => change("Activate")}
          />
          <Button
            label={w.checked().size ? "Move checked here" : "Move selected here"}
            disabled={!paths().length || w.active()?.source === "conflict"}
            action={() => change("Move")}
          />
          <Label text={t("Deleting a list returns files to Default.")} size="small" tone="muted" />
        </View>
      </View>
    </Scroll>
  );
}
