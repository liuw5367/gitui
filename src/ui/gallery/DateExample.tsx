import { signal, View } from "nsh";
import { Calendar, DatePicker } from "nsh-ui";
import { HistoryDates } from "../../repository/HistoryDates";
import { Label } from "../Controls";

export function DateExample() {
  const dates = signal({ since: "2026-12-10", until: "2026-12-20" });
  return (
    <View class="gap-3">
      <Label bold text="History · Commit date" />
      <HistoryDates
        since={dates().since}
        until={dates().until}
        change={(since, until) => dates.set({ since, until })}
      />
      <Label bold text="DatePicker" />
      <DatePicker
        style={{ width: 250 }}
        accessibilityLabel="Example single date"
        defaultValue="2026-12-10"
        dateFormat="%Y-%m-%d"
      />
      <DatePicker
        style={{ width: 250 }}
        accessibilityLabel="Example date range"
        range
        defaultValue={["2026-12-10", "2026-12-20"]}
        dateFormat="%Y-%m-%d"
      />
      <Label bold text="Calendar" />
      <Calendar size="sm" defaultValue="2026-12-10" />
    </View>
  );
}
