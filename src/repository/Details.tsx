import { t, chinese } from "../settings/i18n";
import { childCommits } from "../git/history";
import { MenuTrigger } from "../ui/MenuTrigger";
import { ContainingBranches } from "./ContainingBranches";
import { uiFamily } from "../design/appearance";

import { formatDate } from "../settings/format";
import { Sha } from "../ui/Sha";
import { effect, signal, Scroll, Text, View } from "nsh";
import { colors, type } from "../design/theme";
import { shortSha } from "../git/parse";
import { CopyButton, Selectable } from "../ui/Copy";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Hint } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function Details(p: { w: Workbench; gutter: number }) {
  const endpoint = (sha: string) => ({ sha, label: shortSha(sha) });
  const expanded = signal("");
  const w = p.w;
  const children = signal<{ sha: string; ids: string[] } | null>(null);
  effect(() => {
    void w.refs();
    void w.selected();
    children.set(null);
  });
  const more = signal("");
  const long = signal(false);
  effect(() => {
    void w.selected();
    more.set("");
  });
  return (
    <If when={w.selected()}>
      {(commit) => (
        <>
          <If when={w.range()}>
            {(range) => (
              <View class="gap-1">
                <View class="flex-row items-center gap-1">
                  <Label grow bold text={range().from?.label ?? t("Working Tree")} size="meta" />
                  <Button
                    compact
                    icon="ArrowDownUp"
                    label="Swap sides"
                    action={() => w.compare({ from: range().to, to: range().from })}
                  />
                  <Label grow bold text={range().to?.label ?? t("Working Tree")} size="meta" />
                </View>
                <View class="flex-row items-center gap-1">
                  <Label
                    grow
                    text={
                      (range().from?.sha.slice(0, 8) ?? t("Local")) +
                      " → " +
                      (range().to?.sha.slice(0, 8) ?? t("Local"))
                    }
                    mono
                    size="small"
                    tone="accent"
                  />
                </View>
                <View class="flex-row items-center gap-1">
                  <View class="flex-1" />
                  <If when={!!range().from && !!range().to}>
                    <Button
                      small
                      labelSize="small"
                      label="Merge base"
                      loading={w.busy().includes("Merge base")}
                      action={() => w.compareBase()}
                    />
                  </If>
                  <Button small labelSize="small" label="Separate" action={() => w.compare(null)} />
                </View>
              </View>
            )}
          </If>
          <If when={!!w.range() && w.picked().length < 2}>
            <ContainingBranches w={w} />
          </If>
          <If when={!w.range() && w.picked().length > 1}>
            <View class="flex-row items-center">
              <Label grow bold text={w.picked().length + (chinese() ? " 个提交" : " commits")} />
              <If when={w.picked().length === 2}>
                <Button
                  label="Compare"
                  action={() =>
                    w.compare({
                      from: endpoint(w.picked()[1].sha),
                      to: endpoint(w.picked()[0].sha),
                    })
                  }
                />
              </If>
            </View>
          </If>
          <If when={w.picked().length < 2 && !w.range()}>
            <Scroll style={{ maxHeight: "34%", flexShrink: 1, marginRight: -p.gutter }}>
              <View style={{ paddingRight: p.gutter }}>
                <View class="flex-row gap-1">
                  <View class="flex-1">
                    <Selectable>
                      <Text
                        style={{
                          fontFamily: uiFamily(),
                          fontSize: type.body,
                          fontWeight: 600,
                          color: colors().ink,
                        }}
                      >
                        {commit().title}
                      </Text>
                    </Selectable>
                  </View>
                  <If when={!w.selectedStash()}>
                    <CopyButton
                      tiny
                      label="Copy commit message"
                      text={commit().title + (w.detail().body ? "\n\n" + w.detail().body : "")}
                    />
                  </If>
                </View>
                <If when={w.detail().body}>
                  <Selectable>
                    <Text
                      style={{
                        fontFamily: uiFamily(),
                        fontSize: type.meta,
                        color: colors().ink,
                        numberOfLines: more() ? undefined : 3,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {w.detail().body}
                    </Text>
                  </Selectable>
                  <View
                    class="absolute"
                    style={{ opacity: 0, left: 0, right: p.gutter, height: 0, overflow: "hidden" }}
                  >
                    <Text
                      style={{
                        fontFamily: uiFamily(),
                        fontSize: type.meta,
                        numberOfLines: 4,
                        flexShrink: 0,
                      }}
                      onTextLayout={(e) => long.set(e.lines.length > 3)}
                    >
                      {w.detail().body}
                    </Text>
                  </View>
                  <If when={long()}>
                    <View class="flex-row">
                      <Button
                        small
                        label={
                          more()
                            ? chinese()
                              ? "收起"
                              : "Show less"
                            : chinese()
                              ? "展开"
                              : "Show more"
                        }
                        action={() => more.set(more() ? "" : commit().sha)}
                      />
                    </View>
                  </If>
                </If>
                <Selectable>
                  <Text
                    style={{ fontFamily: uiFamily(), fontSize: type.meta, color: colors().muted }}
                  >
                    {commit().author + " <" + commit().email + ">"}
                  </Text>
                  <If
                    when={
                      commit().author !== commit().committer || commit().authored !== commit().time
                    }
                  >
                    <Text
                      style={{
                        fontFamily: uiFamily(),
                        fontSize: type.small,
                        color: colors().muted,
                      }}
                    >
                      {(chinese() ? "创作于 " : "Authored ") +
                        formatDate(commit().authored, true) +
                        " · " +
                        (chinese() ? "提交者 " : "Committed by ") +
                        commit().committer}
                    </Text>
                  </If>
                  <If when={w.refs().some((r) => r.kind === "Tags" && r.sha === commit().sha)}>
                    <Label
                      text={w
                        .refs()
                        .filter((r) => r.kind === "Tags" && r.sha === commit().sha)
                        .map((r) => r.name)
                        .join(", ")}
                      size="meta"
                      tone="accent"
                    />
                  </If>
                </Selectable>
              </View>
            </Scroll>
            <View class="flex-row items-center gap-1">
              <Label grow text={formatDate(commit().time, true)} tone="muted" size="small" />
              <Sha
                tiny
                value={commit().sha}
                toggle={() => expanded.set(expanded() === commit().sha ? "" : commit().sha)}
              />
            </View>
            <If when={!w.selectedStash()}>
              <View class="flex-row items-center gap-1">
                <View
                  role="button"
                  accessibilityLabel="Locate checked out revision"
                  tooltip={
                    <Hint label={(chinese() ? "当前检出 · " : "Checked out · ") + w.head()} />
                  }
                  class="flex-row flex-1 items-center gap-1"
                  onPress={() => {
                    if (w.headSha()) w.jump(w.headSha());
                  }}
                >
                  <Icon name="GitBranch" size={13} color={colors().muted} />
                  <Label
                    grow
                    size="meta"
                    bold
                    text={w.head() === "Detached" ? "HEAD · " + shortSha(w.headSha()) : w.head()}
                  />
                </View>
                <If when={children()?.sha === commit().sha}>
                  <If
                    when={!!children()?.ids.length}
                    else={
                      <Label
                        size="small"
                        tone="muted"
                        text={chinese() ? "无子提交" : "No children"}
                      />
                    }
                  >
                    <MenuTrigger
                      small
                      text={t("Children")}
                      accessibilityLabel="Choose child"
                      items={(children()?.ids ?? []).map((id) => ({ id, label: shortSha(id) }))}
                      onSelect={(e) => w.jump(e.id)}
                    />
                  </If>
                </If>
                <MenuTrigger
                  small
                  icon="GitCompare"
                  accessibilityLabel="Compare revision"
                  items={[
                    ...commit().parents.map((id, i) => ({
                      id,
                      label: t("Parent") + " " + (i + 1) + " · " + shortSha(id),
                    })),
                    ...(w.headSha() ? [{ id: "head", label: "HEAD" }] : []),
                    { id: "local", label: t("Working Tree") },
                    { id: "branch", label: t("Compare from branch") + "…" },
                    ...commit().parents.map((id, i) => ({
                      id: "jump:" + id,
                      label:
                        (chinese() ? "跳转到" : "Go to ") +
                        t("Parent") +
                        " " +
                        (i + 1) +
                        " · " +
                        shortSha(id),
                    })),
                    { id: "children", label: t("Children") },
                  ]}
                  onSelect={(e) => {
                    const current = endpoint(commit().sha);
                    if (e.id.startsWith("jump:")) return w.jump(e.id.slice(5));
                    if (e.id === "branch")
                      return w.dialog.set({ compareTo: { sha: current.sha, name: current.label } });
                    if (e.id === "children") {
                      const sha = current.sha;
                      void w.read(
                        "Children",
                        (git) => childCommits(git, sha),
                        (ids) => {
                          if (w.selected()?.sha !== sha) return;
                          if (ids.length === 1) w.jump(ids[0]);
                          else children.set({ sha, ids });
                        },
                      );
                      return;
                    }
                    if (e.id === "local") w.compare({ from: current, to: null });
                    else if (e.id === "head")
                      w.compare({ from: current, to: { sha: w.headSha(), label: "HEAD" } });
                    else w.compare({ from: endpoint(e.id), to: current });
                  }}
                />
              </View>
              <ContainingBranches w={w} />
            </If>
            <If when={expanded() === commit().sha}>
              <Selectable>
                <Text style={{ fontSize: type.small, fontFamily: "Menlo", color: colors().ink }}>
                  {commit().sha}
                </Text>
              </Selectable>
            </If>
          </If>
        </>
      )}
    </If>
  );
}
