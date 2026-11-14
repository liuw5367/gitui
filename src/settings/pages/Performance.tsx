import { Scroll, View } from "nsh";
import { colors } from "../../design/theme";
import { Label, Segments } from "../../ui/Controls";
import { pageCounts, pageSizes, type Performance } from "../performance";
import { chinese as zh } from "../i18n";

export function PerformancePage(p: { value: Performance; change: (v: Performance) => void }) {
  const patch = (v: Partial<Performance>) => p.change({ ...p.value, ...v });
  return (
    <Scroll class="flex-1">
      <View class="gap-3">
        <View class="rounded-lg p-3 gap-3" style={{ backgroundColor: colors().canvas }}>
          <View class="flex-row items-center">
            <Label grow text={zh() ? "每页提交数" : "Commits per page"} />
            <View style={{ width: 200 }}>
              <Segments
                label="History page size"
                options={pageSizes.map(String)}
                value={String(p.value.pageSize)}
                change={(v) => patch({ pageSize: Number(v) })}
              />
            </View>
          </View>
          <View class="flex-row items-center">
            <Label grow text={zh() ? "历史保留页数" : "Pages kept in memory"} />
            <View style={{ width: 200 }}>
              <Segments
                label="History page limit"
                options={pageCounts.map(String)}
                value={String(p.value.pages)}
                change={(v) => patch({ pages: Number(v) })}
              />
            </View>
          </View>
          <Label
            tone="muted"
            size="meta"
            text={
              (zh() ? "历史窗口最多保留 " : "History window · up to ") +
              p.value.pages * p.value.pageSize +
              (zh() ? " 条提交" : " commits")
            }
          />
        </View>
        <View
          class="flex-row items-center rounded-lg p-3"
          style={{ backgroundColor: colors().canvas }}
        >
          <Label grow text={zh() ? "统计工作区文件增删行数" : "Working tree line counts"} />
          <View style={{ width: 132 }}>
            <Segments
              label="Working tree statistics"
              options={["Off", "On"]}
              value={p.value.statistics ? "On" : "Off"}
              change={(v) => patch({ statistics: v === "On" })}
            />
          </View>
        </View>
        <Label
          tone="muted"
          size="meta"
          text={
            zh()
              ? "下次刷新仓库时生效。减少保留页数可降低历史数据占用。"
              : "Applies on refresh. Keeping fewer pages reduces history memory use."
          }
        />
      </View>
    </Scroll>
  );
}
