import { cleanup, computed, List, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors } from "../../design/theme";
import { Button, fieldStyle, Label } from "../../ui/Controls";
import { Icon } from "../../ui/Icon";
import { chinese as zh } from "../i18n";
import { localFonts, type Font } from "../fonts";

export function FontPicker(p: {
  code: boolean;
  value: string;
  choose: (family: string) => void;
  close: () => void;
}) {
  const query = signal("");
  const fonts = signal<Font[]>([]);
  const error = signal("");
  const loading = signal(true);
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  void localFonts()
    .then((items) => {
      if (alive)
        fonts.set(p.code ? [...items].sort((a, b) => Number(b.mono) - Number(a.mono)) : items);
    })
    .catch((e) => {
      if (alive) error.set(String(e));
    })
    .finally(() => {
      if (alive) loading.set(false);
    });
  const matches = computed(() =>
    fonts().filter((f) => f.label.toLowerCase().includes(query().trim().toLowerCase())),
  );
  return (
    <View class="flex-1 gap-2">
      <View class="flex-row items-center gap-2">
        <Input
          class="flex-1"
          autoFocus
          accessibilityLabel="Search fonts"
          placeholder={zh() ? "搜索本机字体…" : "Search local fonts…"}
          value={query()}
          onChange={(e) => query.set(e.value)}
          style={fieldStyle()}
        />
        <Button label="Cancel" action={p.close} />
      </View>
      <If when={!p.code}>
        <Button label={zh() ? "系统默认" : "System default"} action={() => p.choose("")} />
      </If>
      <If when={!matches().length}>
        <Label
          tone="muted"
          text={error() || (loading() ? "…" : zh() ? "没有匹配字体" : "No matching fonts")}
        />
      </If>
      <List class="flex-1" each={matches()} keyExtractor={(f) => f.family} estimatedItemSize={34}>
        {(f) => (
          <View
            class="flex-row items-center rounded-md px-2 gap-2 hover:bg-black/5 dark:hover:bg-white/10"
            role="button"
            focusable
            accessibilityLabel={"Font " + f().family}
            onPress={() => p.choose(f().family)}
            style={{
              height: 34,
              backgroundColor: p.value === f().family ? colors().selected : undefined,
            }}
          >
            <Label grow text={f().label} />
            <If when={f().mono}>
              <Label size="small" tone="muted" text={zh() ? "等宽" : "Mono"} />
            </If>
            <If when={p.value === f().family}>
              <Icon name="Check" color={colors().accent} />
            </If>
          </View>
        )}
      </List>
    </View>
  );
}
