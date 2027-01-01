import { validDateRange } from "../git/history";
import { signal, View } from "nsh";
import { Input } from "nsh/base";
import { DatePicker } from "nsh-ui";
import { formatDate } from "../settings/format";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { dialogField } from "../ui/Dialog";

export function HistoryDates(p: {
  since?: string;
  sideways?: boolean;
  until?: string;
  change: (since: string, until: string) => void;
  popup?: (open: boolean) => void;
  composing?: (active: boolean) => void;
}) {
  const manual = signal(!!p.since !== !!p.until);
  function days(n: number) {
    const d = new Date();
    d.setDate(d.getDate() - n + 1);
    p.change(formatDate(d.getTime() / 1000, true, "Absolute").slice(0, 10), "");
    manual.set(true);
  }
  return (
    <View class="gap-1">
      <View class="flex-row gap-1 items-center">
        <Label grow text={t("Commit date")} size="meta" />
        <Button small labelSize="small" label="7 days" action={() => days(7)} />
        <Button small labelSize="small" label="30 days" action={() => days(30)} />
        <Button
          small
          labelSize="small"
          label="Any date"
          action={() => {
            p.change("", "");
            manual.set(false);
          }}
        />
      </View>
      <View class="flex-row items-center gap-1">
        {/* 弹窗最小宽度跟随输入框，按单月日历宽度布置，右侧留给输入方式。 */}
        <If when={!manual()}>
          <DatePicker
            style={{ width: 222, flexShrink: 1 }}
            size="sm"
            placement={p.sideways ? "left" : "bottom"}
            align={p.sideways ? "center" : "start"}
            range
            accessibilityLabel="Commit date range"
            dateFormat="%Y-%m-%d"
            placeholder={
              p.since || p.until ? (p.since || "…") + " – " + (p.until || "…") : t("Any date")
            }
            value={
              p.since && p.until && validDateRange(p.since, p.until) ? [p.since, p.until] : null
            }
            onOpenChange={(e) => p.popup?.(e.open)}
            onChange={(e) => {
              if (Array.isArray(e.value) && e.value[0] && e.value[1])
                p.change(e.value[0], e.value[1]);
              else if (e.value === null) p.change("", "");
            }}
          />
        </If>
        <If when={manual()}>
          <Input
            class="flex-1"
            accessibilityLabel="Since date"
            placeholder="YYYY-MM-DD"
            value={p.since ?? ""}
            style={dialogField()}
            onCompositionChange={(e) => p.composing?.(e.composing)}
            onChange={(e) => p.change(e.value, p.until ?? "")}
          />
          <Label text="–" />
          <Input
            class="flex-1"
            accessibilityLabel="Until date"
            placeholder="YYYY-MM-DD"
            value={p.until ?? ""}
            style={dialogField()}
            onCompositionChange={(e) => p.composing?.(e.composing)}
            onChange={(e) => p.change(p.since ?? "", e.value)}
          />
        </If>
        <Button
          small
          labelSize="small"
          icon={manual() ? undefined : "Keyboard"}
          label={manual() ? "Pick date range" : "Type dates"}
          action={() => manual.set(!manual())}
        />
      </View>
    </View>
  );
}
