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
import { ChangeStats } from "../ui/files/ChangeStats";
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
  const sum = (key: "added" | "deleted") => w.detail().files.reduce((n, f) => n + (f[key] ?? 0), 0);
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
                  <ChangeStats summary added={sum("added")} deleted={sum("deleted")} />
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
                  <If when={w.detail().body}>
                    <Text
                      style={{ fontFamily: uiFamily(), fontSize: type.meta, color: colors().ink }}
                    >
                      {w.detail().body}
                    </Text>
                  </If>
                  <Text
                    style={{ fontFamily: uiFamily(), fontSize: type.meta, color: colors().muted }}
                  >
                    {commit().author + " <" + commit().email + ">"}
                  </Text>
                  <Label text={formatDate(commit().authored, true)} tone="muted" size="small" />
                  <If
                    when={
                      commit().author !== commit().committer || commit().authored !== commit().time
                    }
                  >
                    <Label
                      text={commit().committer + " · " + formatDate(commit().time, true)}
                      size="small"
                    />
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
            <If when={!w.selectedStash()}>
              <View class="flex-row items-center gap-1">
                <Label text={chinese() ? "父提交" : "Parents"} tone="muted" size="small" />
                <If when={!commit().parents.length}>
                  <Label text="—" tone="muted" />
                </If>
                <Each of={commit().parents.slice(0, 2)}>
                  {(id) => (
                    <Button
                      small
                      labelSize="small"
                      label={shortSha(id())}
                      action={() => w.jump(id())}
                    />
                  )}
                </Each>
                <If when={commit().parents.length > 2}>
                  <MenuTrigger
                    small
                    accessibilityLabel="All parents"
                    items={commit().parents.map((id) => ({ id, label: shortSha(id) }))}
                    onSelect={(e) => w.jump(e.id)}
                  />
                </If>
                <View class="flex-1" />
                <If
                  when={children()?.sha === commit().sha}
                  else={
                    <Button
                      small
                      labelSize="small"
                      label="Children"
                      loading={w.busy().includes("Children")}
                      action={() => {
                        const sha = commit().sha;
                        void w.read(
                          "Children",
                          (git) => childCommits(git, sha),
                          (ids) => {
                            if (w.selected()?.sha !== sha) return;
                            if (ids.length === 1) w.jump(ids[0]);
                            else children.set({ sha, ids });
                          },
                        );
                      }}
                    />
                  }
                >
                  <If
                    when={!!children()?.ids.length}
                    else={<Label size="small" text={chinese() ? "无子提交" : "No children"} />}
                  >
                    <MenuTrigger
                      small
                      text={chinese() ? "子提交" : "Children"}
                      accessibilityLabel="Choose child"
                      items={(children()?.ids ?? []).map((id) => ({ id, label: shortSha(id) }))}
                      onSelect={(e) => w.jump(e.id)}
                    />
                  </If>
                </If>
              </View>
            </If>
            <If when={!w.selectedStash()}>
              <ContainingBranches w={w} />
            </If>
            <View class="flex-row items-center gap-1">
              <If when={!w.selectedStash()}>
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
                  ]}
                  onSelect={(e) => {
                    const current = endpoint(commit().sha);
                    if (e.id === "local") w.compare({ from: current, to: null });
                    else if (e.id === "head")
                      w.compare({ from: current, to: { sha: w.headSha(), label: "HEAD" } });
                    else w.compare({ from: endpoint(e.id), to: current });
                  }}
                />
              </If>
              <Sha
                value={commit().sha}
                toggle={() => expanded.set(expanded() === commit().sha ? "" : commit().sha)}
              />
              <View class="flex-1" />
              <If when={!w.selectedStash() && !w.range()}>
                <CopyButton
                  tiny
                  label="Copy commit message"
                  text={commit().title + (w.detail().body ? "\n\n" + w.detail().body : "")}
                />
              </If>
              <If when={!w.tree()}>
                <ChangeStats summary added={sum("added")} deleted={sum("deleted")} />
              </If>
            </View>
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
