import { colors } from "../design/theme";
import type { InputRef } from "nsh/types";
import { cleanup, signal, View } from "nsh";
import { Input, type EditorRef, type EditorSearchResult } from "nsh/base";
import { t } from "../settings/i18n";
import { Button, Label, fieldStyle } from "./Controls";
import { Check } from "./Check";
import { FeedbackContext } from "./Feedback";

export function editorSearch(blocked: () => boolean, readOnly = false) {
  const visible = signal(false),
    query = signal(""),
    replacement = signal(""),
    matchCase = signal(false);
  const stats = signal<EditorSearchResult>({ count: 0 });
  const notify = FeedbackContext();
  const composing = signal(false);
  let input: InputRef | undefined;
  function open() {
    if (!visible()) visible.set(true);
    else {
      input?.focus();
      input?.selectAll();
    }
  }
  let editor: EditorRef | undefined;
  function detach() {
    editor = undefined;
  }
  cleanup(detach);
  function close() {
    visible.set(false);
    editor?.focus();
  }
  const empty = () => !query() || !stats().count;
  function next() {
    if (!empty()) editor?.run("findNext");
  }
  function Bar() {
    return (
      <If when={visible()}>
        <View
          class="px-3 py-2 gap-1.5"
          style={{ borderBottomWidth: 1, borderColor: colors().line }}
        >
          <View class="flex-row items-center gap-1">
            <Input
              autoFocus
              ref={(node) => {
                input = node;
              }}
              onCompositionChange={(e) => composing.set(e.composing)}
              accessibilityLabel="Find text"
              class="flex-1"
              style={fieldStyle()}
              placeholder={t("Find text")}
              value={query()}
              onChange={(e) => query.set(e.value)}
              onSubmit={next}
            />
            <Label
              mono
              size="meta"
              text={(stats().current ?? -1) + 1 + " / " + stats().count}
              tone="muted"
            />
            <Check
              small
              label="Match case"
              checked={matchCase()}
              action={() => matchCase.set(!matchCase())}
            />
            <Button
              compact
              icon="ArrowUp"
              label="Previous match"
              disabled={empty()}
              action={() => editor?.run("findPrevious")}
            />
            <Button compact icon="ArrowDown" label="Next match" disabled={empty()} action={next} />
            <Button compact icon="X" label="Close search" action={close} />
          </View>
          <If when={!readOnly}>
            <View class="flex-row items-center gap-1">
              <Input
                onCompositionChange={(e) => composing.set(e.composing)}
                accessibilityLabel="Replace with"
                class="flex-1"
                style={fieldStyle()}
                placeholder={t("Replace with")}
                value={replacement()}
                onChange={(e) => replacement.set(e.value)}
              />
              <Button
                small
                label="Replace"
                disabled={blocked() || empty() || stats().current == null}
                action={() => editor?.replace(replacement())}
              />
              <Button
                small
                label="Replace all"
                disabled={blocked() || empty()}
                action={() => {
                  void editor?.replaceAll(replacement()).catch((e) => notify(String(e), "error"));
                }}
              />
            </View>
          </If>
        </View>
      </If>
    );
  }
  return {
    open,
    composing,
    visible,
    close,
    Bar,
    detach,
    attach: (node: EditorRef) => {
      editor = node;
    },
    report: (result: EditorSearchResult) => stats.set(result),
    search: () => (visible() ? { query: query(), caseSensitive: matchCase() } : null),
  };
}
