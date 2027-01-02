import { signal, View } from "nsh";
import { Label } from "../Controls";
import { ReflogRow } from "../../repository/Reflog";
import { colors, layout } from "../../design/theme";
import { t } from "../../settings/i18n";

export function ReflogExample() {
  const items = [
    ["checkout: moving to main", "e00c2001", "18:32"],
    ["reset: moving to HEAD~1", "ad9935a8", "18:20"],
    ["commit: restore sidebar", "e00c2001", "18:19"],
  ].map(([message, sha, time], i) => ({
    id: "HEAD@{" + i + "}",
    message,
    date: "2027-01-02 " + time + ":00",
    commit: {
      sha: sha.repeat(5),
      title: i === 1 ? "Update files" : "Restore sidebar",
      parents: [],
      author: "Alex",
      email: "",
      committer: "Alex",
      authored: 0,
      time: 0,
    },
  }));
  const selected = signal(items[0]),
    width = signal(600);
  return (
    <View class="gap-2" onLayout={(e) => width.set(e.bounds.size.width)}>
      <Each of={items}>
        {(entry) => (
          <View
            class="flex-row items-center px-4 gap-3"
            style={{
              height: layout.historyRow,
              backgroundColor: selected() === entry() ? colors().selected : undefined,
            }}
            onPress={() => selected.set(entry())}
          >
            <ReflogRow entry={entry()} width={width()} />
          </View>
        )}
      </Each>
      <Label bold text={t("Reflog Info")} />
      <Label text={selected().id + " · " + selected().date} />
      <Label text={selected().message} />
      <Label text={selected().commit.title} />
    </View>
  );
}
