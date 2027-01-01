import { Scroll, token, View } from "nsh";
import { Card, CardContent } from "nsh-ui";
import { Label, Segments } from "../../ui/Controls";
import { pageCounts, pageSizes, type Performance } from "../performance";
import { chinese as zh } from "../i18n";

export function PerformancePage(p: { value: Performance; change: (v: Performance) => void }) {
  const patch = (v: Partial<Performance>) => p.change({ ...p.value, ...v });
  return (
    <Scroll class="flex-1" style={{ marginRight: -20 }}>
      <View class="gap-3" style={{ paddingRight: 20 }}>
        <Card>
          <CardContent style={{ gap: token("card-gap") }}>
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
          </CardContent>
        </Card>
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
