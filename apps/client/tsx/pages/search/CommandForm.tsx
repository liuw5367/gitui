import { cleanup, effect, Scroll, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { AppDialog } from "../../ui/Dialog";
import { AppField } from "../../ui/Field";
import { AppSelect } from "../../ui/Select";
import { CheckRow } from "../../ui/CheckRow";
import { AppText } from "../../ui/Text";

const STASH_FILE_LIST_MAX_HEIGHT = 220;

interface FormField {
  label: string;
  placeholder: string;
  value: string;
}

interface StashFile {
  path: string;
  label: string;
  untracked: boolean;
  checked: boolean;
  disabled: boolean;
}

interface FormSnapshot {
  open: boolean;
  kind: string;
  title: string;
  confirm: string;
  first: FormField;
  second?: FormField | null;
  third?: FormField | null;
  flag?: { label: string; checked: boolean } | null;
  tagPushEnabled: boolean;
  tagPushRemote?: string | null;
  tagPushDisabled: boolean;
  remotes: string[];
  stashFiles: StashFile[];
  stashSelectedCount: number;
  stashSelectedLabel: string;
  stashCanSelectAll: boolean;
  stashCanClear: boolean;
  error?: string | null;
  confirmDisabled: boolean;
  labels: Record<string, string>;
}

/** TSX owner of branch, tag, remote, stash, identity and worktree forms. */
export function CommandForm(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<FormSnapshot | undefined>(undefined);
  const first = signal("");
  const second = signal("");
  const third = signal("");
  const flag = signal(false);
  const tagPushEnabled = signal(false);
  const tagPushRemote = signal("");

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.searchFormSnapshot();
        if (!active || serialized === lastSnapshot) return;
        lastSnapshot = serialized;
        const next = JSON.parse(serialized) as FormSnapshot;
        const previous = snapshot();
        if (!previous?.open || !next.open || previous.kind !== next.kind) {
          first.set(next.first?.value ?? "");
          second.set(next.second?.value ?? "");
          third.set(next.third?.value ?? "");
        } else {
          // User typing is already in the local signal; a native folder picker may update it externally.
          if (first() !== next.first.value) first.set(next.first.value);
          if (second() !== (next.second?.value ?? "")) second.set(next.second?.value ?? "");
          if (third() !== (next.third?.value ?? "")) third.set(next.third?.value ?? "");
        }
        flag.set(next.flag?.checked ?? false);
        tagPushEnabled.set(next.tagPushEnabled);
        tagPushRemote.set(next.tagPushRemote ?? next.remotes[0] ?? "");
        snapshot.set(next);
      } catch {
        // The target repository can close while the native form snapshot is being read.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 180);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  const act = (action: string, value = "", enabled = false) => {
    props.api()?.searchFormAction(action, value, enabled);
  };
  const updateField = (field: "first" | "second" | "third", value: string) => {
    if (field === "first") first.set(value);
    if (field === "second") second.set(value);
    if (field === "third") third.set(value);
    act("field", JSON.stringify({ field, value }));
  };

  return <Each of={[snapshot()?.open ? "open" : "closed"]}>{() => {
    const current = snapshot();
    if (!current?.open) return <View />;

    const structureKey = [
      current.kind,
      current.kind === "new-tag" && Boolean(current.third),
      current.kind === "new-worktree" && Boolean(current.third),
      current.tagPushEnabled,
      current.remotes.join("|"),
    ].join(":");

    return <Each of={[structureKey]}>{() => (
      <AppDialog
        title={current.title}
        width={420}
        dismissable
        closeLabel={current.labels["common.close"]}
        onClose={() => act("cancel")}
        footer={<>
          <AppButton onPress={() => act("cancel")}><AppText size="secondary">{current.labels["common.cancel"]}</AppText></AppButton>
          <Each of={[snapshot()?.confirmDisabled, snapshot()?.confirm]}>{() => {
            const latest = snapshot();
            return <AppButton tone="primary" disabled={latest?.confirmDisabled} onPress={() => act("submit")}><AppText size="secondary">{latest?.confirm ?? current.confirm}</AppText></AppButton>;
          }}</Each>
        </>}
      >
        <View class="w-full flex-col gap-3">
          <AppField
            label={current.first.label}
            placeholder={current.first.placeholder}
            value={first()}
            autoFocus
            class="w-full"
            onChange={(event) => updateField("first", event.value)}
            onSubmit={() => act("submit")}
          />
          {current.kind === "new-worktree" ? <View class="w-full flex-row justify-end">
            <AppButton small onPress={() => act("browse-path")}><AppText size="secondary">{current.labels["worktree.choosePath"] ?? ""}</AppText></AppButton>
          </View> : null}
          {current.second ? <AppField
            label={current.second.label}
            placeholder={current.second.placeholder}
            value={second()}
            class="w-full"
            onChange={(event) => updateField("second", event.value)}
          /> : null}
          {current.kind === "new-worktree" && current.third ? <AppField
            label={current.third.label}
            placeholder={current.third.placeholder}
            value={third()}
            class="w-full"
            onChange={(event) => updateField("third", event.value)}
          /> : null}
          {current.flag ? <CheckRow label={current.flag.label} checked={flag()} onChange={(enabled) => {
            flag.set(enabled);
            act("flag", "", enabled);
          }} /> : null}
          {current.kind === "new-tag" ? <View class="w-full flex-col gap-2">
            <AppText size="secondary" tone="secondary">{current.labels["form.annotatedHelp"]}</AppText>
            {current.third ? <AppField
              label={current.third.label}
              placeholder={current.third.placeholder}
              value={third()}
              class="w-full"
              onChange={(event) => updateField("third", event.value)}
            /> : null}
            <CheckRow label={current.labels["form.pushTagAfter"]} checked={tagPushEnabled()} disabled={current.tagPushDisabled} onChange={(enabled) => {
              tagPushEnabled.set(enabled);
              act("tag-push-toggle", "", enabled);
            }} />
            {current.tagPushEnabled ? <View class="w-full flex-row items-center gap-2">
              <AppText size="secondary" tone="secondary" class="w-24">{current.labels["sync.pushRemote"]}</AppText>
              <AppSelect
                accessibilityLabel={current.labels["sync.pushRemote"]}
                items={current.remotes.map((remote) => ({ value: remote, title: remote }))}
                value={tagPushRemote()}
                onChange={(event) => {
                  const next = event.value ?? "";
                  tagPushRemote.set(next);
                  act("tag-push-remote", next);
                }}
                class="min-w-0 flex-1"
              />
            </View> : null}
          </View> : null}
          {current.kind === "stash-selected-files" ? <View class="w-full flex-col gap-1">
            <View class="w-full flex-row items-center gap-1">
              <AppText size="secondary" tone="secondary" class="min-w-0 flex-1">{snapshot()?.stashSelectedLabel}</AppText>
              <AppButton small tone="ghost" disabled={!current.stashCanSelectAll} onPress={() => act("stash-select-all")}><AppText size="meta">{current.labels["stash.selectAll"]}</AppText></AppButton>
              <AppButton small tone="ghost" disabled={!current.stashCanClear} onPress={() => act("stash-clear")}><AppText size="meta">{current.labels["stash.clearSelection"]}</AppText></AppButton>
            </View>
            {current.stashFiles.length === 0
              ? <View class="w-full h-10 items-center justify-center"><AppText size="secondary" tone="muted">{current.labels["stash.noChangedFiles"]}</AppText></View>
              : <Scroll class="w-full" style={{ maxHeight: STASH_FILE_LIST_MAX_HEIGHT }} contentClass="w-full flex-col">
                <Each of={[snapshot()?.stashFiles.map((file) => `${file.path}:${file.checked}:${file.disabled}`).join("|")]}>{() => {
                  const latestFiles = snapshot()?.stashFiles ?? [];
                  return <View class="w-full flex-col">{latestFiles.map((file) => <CheckRow
                    key={file.path}
                    label={file.label}
                    checked={file.checked}
                    disabled={file.disabled}
                    onChange={(checked) => act("stash-select", file.path, checked)}
                  />)}</View>;
                }}</Each>
              </Scroll>}
          </View> : null}
          <Each of={[snapshot()?.error]}>{() => {
            const error = snapshot()?.error;
            return error ? <AppText size="secondary" tone="danger">{error}</AppText> : <View />;
          }}</Each>
        </View>
      </AppDialog>
    )}</Each>;
  }}</Each>;
}
