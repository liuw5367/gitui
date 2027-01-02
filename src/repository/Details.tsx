import { Separator } from "nsh-ui";
import { ExpandableText } from "./ExpandableText";
import { monoFamily } from "../platform";
import { Comparison } from "./Comparison";
import { t, chinese } from "../settings/i18n";
import { childCommits } from "../git/history";
import { MenuTrigger } from "../ui/MenuTrigger";
import { ContainingBranches } from "./ContainingBranches";
import { uiFamily } from "../design/appearance";

import { formatDate } from "../settings/format";
import { Sha } from "../ui/Sha";
import { computed, effect, signal, Scroll, Text, View } from "nsh";
import { colors, focusRing, type } from "../design/theme";
import { MenuButton } from "nsh/base";
import { shortSha } from "../git/parse";
import { CopyButton, Selectable } from "../ui/Copy";
import { Button, Label, iconButtonClass } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Hint } from "../ui/Controls";
import { buttonGroups } from "../ui/menu";
import type { Workbench } from "./workbench";

export function Details(p: { w: Workbench; gutter: number }) {
  const w = p.w;
  const endpoint = (sha: string) => ({ sha, label: shortSha(sha) });
  const parent = (sha: string, i: number) => t("Parent") + " " + (i + 1) + " · " + shortSha(sha);
  const member = signal<boolean | null>(null);
  const branchHint = () =>
    (chinese() ? "当前检出 · " : "Checked out · ") +
    w.head() +
    (member() === null
      ? ""
      : member()
        ? chinese()
          ? " · 包含此提交"
          : " · Contains this commit"
        : chinese()
          ? " · 不包含此提交"
          : " · Does not contain this commit");
  const tags = computed(() =>
    w
      .refs()
      .filter((r) => r.kind === "Tags" && r.sha === w.selected()?.sha)
      .map((r) => r.name)
      .join(", "),
  );
  const expanded = signal("");
  const children = signal<{ sha: string; ids: string[] } | null>(null);
  effect(() => {
    void w.refs();
    void w.selected();
    children.set(null);
  });
  const more = signal(false);
  const toggleMessage = () => more.set(!more());
  const long = signal(false),
    longTitle = signal(false);
  effect(() => {
    void w.selected();
    more.set(false);
    long.set(false);
    longTitle.set(false);
  });
  return (
    <If when={w.selected()}>
      {(commit) => (
        <>
          <If when={!w.range()}>
            <View class="flex-row items-center gap-1">
              <Label
                grow
                bold
                text={t(w.reflogEntry() ? "Reflog Info" : w.selectedStash() ? "Stash" : "Commit")}
              />
              <Button
                compact
                small
                icon="X"
                label="Close commit details"
                action={() => w.leaveCommit()}
              />
            </View>
          </If>
          <If when={w.range()}>{(range) => <Comparison w={w} range={range()} />}</If>
          <If when={!w.range() && w.picked().length > 1}>
            <View class="gap-1">
              <View class="flex-row items-center">
                <Label grow bold text={w.picked().length + (chinese() ? " 个提交" : " commits")} />
                <If when={w.picked().length === 2}>
                  <Button
                    compact
                    tiny
                    icon="GitCompare"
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
              <If when={w.picked().length === 2}>
                <Each of={w.picked().slice().reverse()}>
                  {(c) => (
                    <View
                      class="flex-row items-center gap-1"
                      tooltip={<Hint literal label={c().title} />}
                    >
                      <Label grow size="meta" text={c().title} />
                      <Sha tiny value={c().sha} />
                    </View>
                  )}
                </Each>
              </If>
              <If when={w.picked().length > 2}>
                <Label
                  size="small"
                  tone="muted"
                  text={
                    formatDate(Math.min(...w.picked().map((c) => c.time))) +
                    " – " +
                    formatDate(Math.max(...w.picked().map((c) => c.time)))
                  }
                />
              </If>
            </View>
          </If>
          <If when={w.picked().length < 2 && !w.range()}>
            <Scroll style={{ maxHeight: "34%", flexShrink: 1, marginRight: -p.gutter }}>
              <View class="gap-1" style={{ paddingRight: p.gutter, paddingTop: 4 }}>
                <If when={w.reflogEntry()}>
                  {(entry) => (
                    <Selectable compact>
                      <Label
                        mono
                        size="meta"
                        text={entry().id + " · " + entry().date.slice(0, 19)}
                      />
                      <Label wrap text={entry().message} />
                    </Selectable>
                  )}
                </If>
                <View class="flex-row gap-1">
                  <View class="flex-1" tooltip={<Hint literal label={commit().title} />}>
                    <ExpandableText
                      title
                      text={commit().title}
                      lines={2}
                      expanded={more()}
                      overflow={longTitle.set}
                      showLink={longTitle() && !w.detail().body}
                      toggle={toggleMessage}
                    />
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
                  <ExpandableText
                    text={w.detail().body}
                    lines={3}
                    expanded={more()}
                    overflow={long.set}
                    showLink={longTitle() || long()}
                    toggle={toggleMessage}
                  />
                </If>
                <Selectable compact>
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
                      {(chinese() ? "创作于 " : "Authored ") + formatDate(commit().authored, true)}
                    </Text>
                    <Text
                      style={{
                        fontFamily: uiFamily(),
                        fontSize: type.small,
                        color: colors().muted,
                      }}
                    >
                      {(chinese() ? "提交者 " : "Committed by ") + commit().committer}
                    </Text>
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
            <If when={expanded() === commit().sha}>
              <Selectable compact>
                <Text style={{ fontSize: type.small, fontFamily: monoFamily, color: colors().ink }}>
                  {commit().sha}
                </Text>
              </Selectable>
            </If>
            <If when={!w.selectedStash() && !w.reflogEntry()}>
              <View class="gap-1">
                <If when={tags()}>
                  <View
                    class="flex-row items-center gap-1"
                    style={{ height: 22 }}
                    tooltip={<Hint literal label={tags()} />}
                    testID="commit-tags"
                  >
                    <Icon name="Tag" size={13} color={colors().accent} />
                    <View class="flex-1">
                      <Selectable>
                        <Label text={tags()} size="meta" tone="ink" />
                      </Selectable>
                    </View>
                  </View>
                </If>
                <MenuButton
                  testID="commit-compare"
                  class={iconButtonClass + " gap-1"}
                  style={{ height: 22 }}
                  focusVisibleStyle={focusRing()}
                  tooltip={<Hint literal label={branchHint() + " · " + t("Compare revision")} />}
                  accessibilityLabel="Compare revision"
                  items={buttonGroups(
                    [
                      ...commit().parents.map((id, i) => ({
                        id,
                        label: chinese()
                          ? "与" + parent(id, i) + " 比较"
                          : "Compare with " + parent(id, i),
                      })),
                      ...(w.headSha()
                        ? [
                            {
                              id: "head",
                              label: t("Compare with HEAD"),
                              disabled: w.headSha() === commit().sha,
                            },
                          ]
                        : []),
                      { id: "local", label: t("Compare with Working Tree") },
                      { id: "other", label: t("Compare with Commit…") },
                      { id: "branch", label: t("Compare from Branch or Tag") + "…" },
                    ],
                    [
                      ...commit().parents.map((id, i) => ({
                        id: "jump:" + id,
                        label: (chinese() ? "跳转到" : "Go to ") + parent(id, i),
                      })),
                      { id: "children", label: t("Go to Child Commit") },
                    ],
                  )}
                  onSelect={(e) => {
                    const current = endpoint(commit().sha);
                    if (e.id === "other")
                      return w.askRevision((sha) => {
                        if (w.selected()?.sha === current.sha)
                          w.compare({ from: current, to: endpoint(sha) });
                      });
                    if (e.id.startsWith("jump:")) return w.followCommit(e.id.slice(5));
                    if (e.id === "branch")
                      return w.dialog.set({ compareTo: { sha: current.sha, name: current.label } });
                    if (e.id === "children") {
                      const sha = current.sha;
                      void w.read(
                        "Children",
                        (git) => childCommits(git, sha),
                        (ids) => {
                          if (w.selected()?.sha !== sha) return;
                          if (ids.length === 1) w.followCommit(ids[0]);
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
                >
                  <Icon name="GitCompare" size={13} color={colors().accent} />
                  <Label
                    grow
                    size="meta"
                    bold
                    text={
                      !w.current() && w.head() === "Detached"
                        ? "HEAD · " + shortSha(w.headSha())
                        : w.head()
                    }
                  />
                </MenuButton>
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
                      onSelect={(e) => w.followCommit(e.id)}
                    />
                  </If>
                </If>
              </View>
              <ContainingBranches w={w} membership={(value) => member.set(value)} />
            </If>
            <Separator style={{ marginTop: 4 }} />
          </If>
        </>
      )}
    </If>
  );
}
