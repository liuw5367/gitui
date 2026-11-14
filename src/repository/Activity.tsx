import { uiFamily } from "../design/appearance";
import { activeCount, t } from "../settings/i18n";
import { effect, Scroll, Text, View } from "nsh";
import { Icon } from "../ui/Icon";
import { StatusLine } from "../ui/StatusLine";
import { colors, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { CopyButton, Selectable } from "../ui/Copy";
import type { Workbench } from "./workbench";

function running(w: Workbench) {
  return w.writing() ? [w.writing(), ...w.busy()] : w.busy();
}

export function StatusBar(p: { w: Workbench }) {
  const w = p.w;
  const error = () => w.errors().Write || Object.values(w.errors()).find(Boolean);
  const message = () =>
    w.writing()
      ? t(w.writing()) + "…"
      : error() ||
        t(w.notice()) ||
        (w.busy().length ? w.busy().map(t).join(" · ") + "…" : t("Ready"));
  effect(() => {
    if (!w.notice()) return;
    const timer = setTimeout(() => w.notice.set(""), 4000);
    return () => clearTimeout(timer);
  });
  return (
    <StatusLine
      message={message()}
      count={running(w).length}
      state={
        w.writing()
          ? "writing"
          : error()
            ? "error"
            : w.notice()
              ? "success"
              : w.busy().length
                ? "reading"
                : "idle"
      }
      cancelPush={w.pushing() ? () => w.pushing()?.cancel() : undefined}
    />
  );
}

export function Activity(p: { w: Workbench; close: () => void }) {
  const w = p.w;
  return (
    <>
      <View class="absolute inset-0 bg-black/10" onPress={p.close} />
      <View
        class="absolute top-11 right-3 gap-2 p-3 rounded-xl shadow-lg"
        style={{
          width: 400,
          height: "72%",
          backgroundColor: colors().canvas,
          borderColor: colors().line,
          borderWidth: 1,
        }}
      >
        <View class="flex-row items-center">
          <Label text={t("Git operations")} bold size="title" grow />
          <Button compact label="Close activity" icon="X" action={p.close} />
        </View>
        <Label
          text={w.repo.version + " · " + activeCount(running(w).length)}
          tone="muted"
          size="meta"
        />
        <Scroll class="flex-1">
          <Each of={running(w)}>
            {(name) => (
              <View class="flex-row items-center gap-2 py-1">
                <Icon name="RefreshCw" size={14} color={colors().accent} />
                <Label text={t(name()) + "…"} tone="accent" size="meta" grow />
              </View>
            )}
          </Each>
          <Each of={Object.entries(w.errors()).filter(([, value]) => value)}>
            {(entry) => (
              <View class="py-2 gap-1">
                <View class="flex-row items-center">
                  <Label text={t(entry()[0])} tone="negative" grow bold />
                  <CopyButton text={entry()[1]} label="Copy error" />
                </View>
                <Selectable>
                  <Text
                    style={{ color: colors().ink, fontFamily: uiFamily(), fontSize: type.meta }}
                  >
                    {entry()[1]}
                  </Text>
                </Selectable>
              </View>
            )}
          </Each>
          <View class="pt-3 pb-1" style={{ borderTopWidth: 1, borderColor: colors().line }}>
            <Label text={t("Recent commands")} bold size="meta" />
          </View>
          <Each of={w.entries()}>
            {(entry) => (
              <View class="flex-row items-center py-1 gap-3">
                <Label text={"git " + entry().operation} size="meta" mono grow />
                <Label text={entry().ms + " ms"} tone="muted" size="meta" />
                <Label
                  text={entry().code === null ? t("Stopped") : t("Exit") + " " + entry().code}
                  size="meta"
                  tone="muted"
                />
              </View>
            )}
          </Each>
        </Scroll>
      </View>
    </>
  );
}
