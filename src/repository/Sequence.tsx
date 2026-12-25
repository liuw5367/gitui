import { t } from "../settings/i18n";
import { List, View } from "nsh";
import { colors } from "../design/theme";
import { shortSha } from "../git/parse";
import type { Row, Step } from "../git/rewrite";
import { SelectControl, Button, Label } from "../ui/Controls";

export function Sequence(p: { rows: Row[]; change: (rows: Row[]) => void }) {
  function change(row: Row, step: Step) {
    p.change(p.rows.map((r) => (r.commit.sha === row.commit.sha ? { ...r, step } : r)));
  }
  function move(row: Row, delta: number) {
    const items = [...p.rows];
    const index = items.findIndex((r) => r.commit.sha === row.commit.sha);
    if (index < 0 || !items[index + delta]) return;
    items.splice(index, 1);
    items.splice(index + delta, 0, row);
    p.change(items);
  }
  return (
    <View class="gap-1">
      <Label text={t("Replay order · oldest first")} tone="muted" size="meta" />
      <List
        style={{
          height: Math.min(170, p.rows.length * 34),
          backgroundColor: colors().sidebar,
          borderRadius: 7,
        }}
        each={p.rows}
        estimatedItemSize={34}
        keyExtractor={(r) => r.commit.sha}
      >
        {(row) => (
          <View class="flex-row items-center gap-2 px-1" style={{ height: 34 }}>
            <SelectControl
              label={"Action " + row().commit.title}
              compact
              width={92}
              value={row().step}
              tone={row().step === "drop" ? "negative" : "ink"}
              items={["pick", "squash", "fixup", "drop"].map((value) => ({ value, title: value }))}
              change={(value) => change(row(), value as Step)}
            />
            <Label text={shortSha(row().commit.sha)} mono size="small" tone="muted" />
            <Label text={row().commit.title} grow size="meta" />
            <Button
              compact
              label={"Earlier " + row().commit.title}
              icon="ArrowUp"
              disabled={row().commit.sha === p.rows[0]?.commit.sha}
              action={() => move(row(), -1)}
            />
            <Button
              compact
              label={"Later " + row().commit.title}
              icon="ArrowDown"
              disabled={row().commit.sha === p.rows.at(-1)?.commit.sha}
              action={() => move(row(), 1)}
            />
          </View>
        )}
      </List>
      <Label
        size="small"
        tone="muted"
        text={t("Squash joins messages. Fixup keeps the previous message. Drop removes a commit.")}
      />
    </View>
  );
}
