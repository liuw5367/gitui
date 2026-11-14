import { shortcut } from "../settings/shortcuts";
import { t } from "../settings/i18n";
import { signal, View } from "nsh";
import { Editor } from "nsh/base";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { applyBlocks, type Conflict } from "../git/conflicts";
import { assemble, type MergeSource, type Selection, type PickSide } from "../git/mergeBlocks";
import type { Workbench } from "./workbench";

export function MergeViewer(p: {
  w: Workbench;
  conflict: Conflict;
  source: MergeSource;
  close: () => void;
}) {
  const { w, conflict, source } = p;
  const path = conflict.file.path;
  const saved = w.mergeDrafts.get(path);
  const stale = signal(!!saved && (saved.text !== source.text || saved.stages !== conflict.stages));
  const draft = stale() ? undefined : saved;
  const index = signal(draft?.index ?? 0);
  const picks = signal<Selection[]>(draft?.picks ?? []);
  const full = signal<string | undefined>(draft?.full);
  function remember() {
    w.mergeDrafts.set(path, {
      text: source.text,
      stages: conflict.stages,
      index: index(),
      picks: picks(),
      full: full(),
    });
  }
  const confirm = signal(false);
  const complete = signal(full() !== undefined);
  const block = () => source.blocks[index()];
  const remaining = () => source.blocks.length - picks().filter(Boolean).length;
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  const rebase = conflict.operation?.kind === "Rebase";
  function move(delta: number) {
    if (!complete() && !stale())
      index.set(Math.min(source.blocks.length - 1, Math.max(0, index() + delta)));
  }
  shortcut("nextConflict", () => move(1));
  shortcut("previousConflict", () => move(-1));
  function choose(value?: Selection) {
    const next = picks().slice();
    next[index()] = value;
    picks.set(next);
    remember();
  }
  function result() {
    if (complete()) return full() ?? assemble(source, picks());
    const selected = picks()[index()];
    if (typeof selected === "object") return selected.text;
    return selected === "Left"
      ? block().left
      : selected === "Right"
        ? block().right
        : selected === "Both"
          ? block().left + block().right
          : source.text.slice(block().start, block().end);
  }
  function apply() {
    if (remaining() || busy() || w.preview().conflict !== conflict) return;
    const selected = picks();
    confirm.set(false);
    const text = full();
    void w.write("Apply result", async (git) => {
      await applyBlocks(git, conflict, selected, text);
      w.mergeDrafts.delete(path);
    });
  }
  function edit(value: string) {
    if (confirm() || busy() || stale() || value === result()) return;
    if (complete()) {
      if (remaining()) return;
      full.set(value);
      remember();
    } else choose({ text: value });
  }
  function pane(title: string, get: () => string, side: "left" | "right" | "result") {
    const center = side === "result";
    function marks() {
      const text = get();
      if (!text || complete()) return [];
      const lines = text.split("\n");
      const line = lines.length - 1;
      const c = colors();
      return [
        {
          range: { start: { line: 0, column: 0 }, end: { line, column: lines[line].length } },
          lineStyle: {
            backgroundColor:
              side === "left"
                ? c.removal
                : side === "right"
                  ? c.addition
                  : picks()[index()]
                    ? c.addition
                    : c.chip,
          },
        },
      ];
    }
    return (
      <View class="flex-1 gap-1" style={{ backgroundColor: colors().sidebar }}>
        <View class="px-2 py-1">
          <Label text={title} bold size="meta" />
        </View>
        <Editor
          class="flex-1"
          accessibilityLabel={title}
          readOnly={!center || busy() || confirm() || (complete() && !!remaining())}
          placeholder={t("Empty")}
          value={get()}
          onChange={(e) => {
            if (center) edit(e.value);
          }}
          decorations={marks()}
          language={path}
          softWrap={w.diffOptions().wrap}
          lineNumbers={w.diffOptions().numbers}
          highlighting={w.diffOptions().syntax}
          fontFamily={w.diffOptions().family}
          fontSize={w.diffOptions().size}
          lineHeight={w.diffOptions().size + w.diffOptions().spacing}
        />
      </View>
    );
  }
  return (
    <If
      when={!stale()}
      else={
        <View class="flex-1 gap-2 p-3">
          <Label text={t("File changed. Previous draft cannot be applied.")} tone="negative" />
          <Button
            label="Discard old draft"
            action={() => {
              w.mergeDrafts.delete(path);
              stale.set(false);
            }}
          />
          <Button label="Whole file" action={p.close} />
        </View>
      }
    >
      <View class="flex-1 gap-1">
        <View class="flex-row items-center px-2 gap-1">
          <Button
            compact
            label="Previous conflict"
            icon="ArrowUp"
            disabled={complete() || index() === 0}
            action={() => index.set(index() - 1)}
          />
          <Label
            text={index() + 1 + " / " + source.blocks.length + " · L" + block().line}
            mono
            size="meta"
          />
          <Button
            compact
            label="Next conflict"
            icon="ArrowDown"
            disabled={complete() || index() === source.blocks.length - 1}
            action={() => index.set(index() + 1)}
          />
          <Label
            grow
            text={remaining() + " unresolved"}
            tone={remaining() ? "modified" : "accent"}
          />
          <Button
            label={complete() ? "Blocks" : "Full result"}
            disabled={confirm() || full() !== undefined}
            action={() => complete.set(!complete())}
          />
          <Button label="Whole file" disabled={confirm()} action={p.close} />
        </View>
        <If
          when={complete()}
          else={
            <View class="flex-row flex-1 gap-1">
              {pane(rebase ? "Rebase base" : "Yours", () => block().left, "left")}
              {pane("Result", result, "result")}
              {pane(rebase ? "Replayed commit" : "Theirs", () => block().right, "right")}
            </View>
          }
        >
          {pane("Full result", result, "result")}
        </If>
        <View
          class="flex-row items-center p-1"
          style={{ gap: confirm() ? 8 : 4, backgroundColor: colors().toolbar }}
        >
          <If
            when={confirm()}
            else={
              <>
                <If when={!complete()}>
                  <Each of={["Left", "Both", "Right"] as PickSide[]}>
                    {(item) => (
                      <Button
                        label={"Take " + item()}
                        primary={picks()[index()] === item()}
                        action={() => choose(item())}
                      />
                    )}
                  </Each>
                  <Button
                    compact
                    label="Reset block"
                    icon="RotateCcwClock"
                    disabled={!picks()[index()]}
                    action={() => choose()}
                  />
                </If>
                <If when={complete() && full() !== undefined}>
                  <Button
                    label="Reset full edits"
                    action={() => {
                      full.set(undefined);
                      remember();
                    }}
                  />
                </If>
                <View class="flex-1" />
                <Button
                  label="Apply result"
                  disabled={busy() || !!remaining()}
                  action={() => {
                    complete.set(true);
                    confirm.set(true);
                  }}
                />
              </>
            }
          >
            <Label grow text={"Replace and stage " + conflict.file.path + "?"} tone="negative" />
            <Button label="Cancel" action={() => confirm.set(false)} />
            <Button primary label="Confirm result" disabled={busy()} action={apply} />
          </If>
        </View>
      </View>
    </If>
  );
}
