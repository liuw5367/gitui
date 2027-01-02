import { CopyButton, Selectable } from "../ui/Copy";
import { Scroll, Text, token, View } from "nsh";
import { Input } from "nsh/base";
import { colors, layout, type } from "../design/theme";
import { Button, Label, NavigationTabs } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { statusLabel, statusTone } from "../ui/files/appearance";
import type { Workspace, Change } from "./model";

function Files(p: { files: Change[]; title: string; model: Workspace }) {
  return (
    <View class="gap-0.5 pb-4">
      <View class="flex-row items-center px-2 pb-1">
        <Label text={p.title} bold tone="muted" size="meta" grow />
        <Label text={String(p.files.length)} tone="muted" size="small" />
      </View>
      <Each of={p.files}>
        {(file) => (
          <View
            role="button"
            onPress={() => p.model.showFile(file())}
            class="flex-row items-center gap-2 px-2 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
            style={{ backgroundColor: file() === p.model.file() ? colors().selected : undefined }}
          >
            <Icon name="FileCode" size={15} color={colors().muted} />
            <Label text={file().path.split("/").pop()!} grow />
            <Label
              text={statusLabel(file().status)}
              bold
              size="small"
              tone={statusTone(file().status)}
            />
          </View>
        )}
      </Each>
    </View>
  );
}

export function Sidebar(p: { model: Workspace }) {
  const w = p.model;
  return (
    <View
      class="px-3 py-3 gap-4"
      style={{
        width: layout.sidebar,
        backgroundColor: colors().canvas,
        borderRightWidth: 1,
        borderColor: colors().line,
      }}
    >
      <NavigationTabs
        label="Workspace"
        options={["Changes", "Branches", "Commit"]}
        value={w.tab()}
        disabled={w.selected() === null ? "Commit" : undefined}
        change={w.showTab}
      />
      <If when={w.tab() === "Changes"}>
        <Scroll class="flex-1">
          <Files title="Unstaged" model={w} files={w.changes.filter((f) => !f.staged)} />
          <Files title="Staged" model={w} files={w.changes.filter((f) => f.staged)} />
        </Scroll>
        <View class="gap-2">
          <Input
            accessibilityLabel="Draft"
            multiline
            placeholder="Commit message"
            value={w.draft()}
            onChange={(e) => w.draft.set(e.value)}
            style={{
              height: 82,
              padding: 9,
              borderRadius: token("input-radius"),
              backgroundColor: colors().canvas,
              borderWidth: 1,
              borderColor: colors().line,
              color: colors().ink,
              fontSize: type.body,
            }}
          />
          <Button label={"Commit to " + w.repo.branch} primary disabled action={() => {}} />
        </View>
      </If>
      <If when={w.tab() === "Branches"}>
        <Scroll class="flex-1">
          <Each of={w.branches}>
            {(branch, i) => (
              <View>
                <If when={i() === 0 || i() === 3}>
                  <View class="px-2 py-2">
                    <Label text={i() === 0 ? "Local" : "Remotes"} tone="muted" bold size="meta" />
                  </View>
                </If>
                <View
                  class="flex-row items-center gap-2 px-2 h-8 rounded-md hover:bg-black/5"
                  role="button"
                  style={{
                    backgroundColor:
                      w.selected() === branch().index ? colors().selected : undefined,
                  }}
                  onPress={() => w.select(branch().index, true)}
                >
                  <Icon name="GitBranch" color={colors().muted} />
                  <Label text={branch().name} grow />
                  <If when={i() === 0}>
                    <Icon name="Check" color={colors().accent} />
                  </If>
                </View>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
      <If when={w.tab() === "Commit"}>
        <Scroll class="flex-1">
          <View class="px-2 pb-3">
            <Selectable>
              <Text style={{ color: colors().ink, fontSize: type.body, fontWeight: 600 }}>
                {w.commit().title}
              </Text>
              <Label text={w.commit().author + " · " + w.commit().date} size="meta" tone="muted" />
            </Selectable>
            <View class="flex-row items-center">
              <Label text={w.commit().sha.slice(0, 8)} mono size="meta" tone="accent" />
              <CopyButton label="Copy Commit Hash" text={w.commit().sha} />
            </View>
          </View>
          <Files title="Changed files" model={w} files={w.commit().files} />
        </Scroll>
      </If>
    </View>
  );
}
