import { cleanup, effect, Scroll, signal, View } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { CheckRow } from "../../ui/CheckRow";
import { AppDialog } from "../../ui/Dialog";
import { AppSelect } from "../../ui/Select";
import { AppText } from "../../ui/Text";

interface BranchDeleteDialog {
  tabId: number;
  name: string;
  force: boolean;
  error: string | null;
  title: string;
  message: string;
  confirmLabel: string;
  remoteLabel: string;
  hasRemote: boolean;
  remoteDefault: boolean;
  submitLabel: string;
}

interface DeleteTagDialog {
  tabId: number;
  name: string;
}

interface PushTagDialog {
  tabId: number;
  name: string;
  remotes: string[];
  defaultRemote: string;
  tagExists: boolean;
}

interface RefDialogsSnapshot {
  labels: Record<string, string>;
  pushTag: PushTagDialog | null;
  deleteBranch: BranchDeleteDialog | null;
  deleteTag: DeleteTagDialog | null;
}

interface TagDeleteInfo {
  key: string;
  localTarget: string | null;
  error: string | null;
  message: string;
  remotes: { value: string; label: string }[];
}

function keyFor(tabId: number, name: string) {
  return `${tabId}:${name}`;
}

/** TSX owner of the Refs confirmation dialogs; all writes stay in RefsCommands. */
export function RefDialogs(props: { api: () => AppContentRef | undefined }) {
  const state = signal<RefDialogsSnapshot | undefined>(undefined);
  const tagInfo = signal<TagDeleteInfo | undefined>(undefined);
  const pushRemote = signal("");
  const selectedTagRemotes = signal<string[]>([]);
  const branchConfirmed = signal(false);
  const branchRemoteAlso = signal(false);

  effect(() => {
    let active = true;
    let loading = false;
    let lastSnapshot = "";
    let pushKey = "";
    let branchKey = "";
    let tagKey = "";
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      loading = true;
      try {
        const serialized = await api.refsDialogsSnapshot();
        const next = JSON.parse(serialized) as RefDialogsSnapshot;
        if (!active) return;
        if (serialized !== lastSnapshot) {
          lastSnapshot = serialized;
          state.set(next);
        }

        const nextPushKey = next.pushTag ? keyFor(next.pushTag.tabId, next.pushTag.name) : "";
        if (nextPushKey !== pushKey) {
          pushKey = nextPushKey;
          pushRemote.set(next.pushTag?.defaultRemote ?? "");
        }

        const branch = next.deleteBranch;
        const nextBranchKey = branch ? `${keyFor(branch.tabId, branch.name)}:${branch.force}:${branch.error ?? ""}` : "";
        if (nextBranchKey !== branchKey) {
          branchKey = nextBranchKey;
          branchConfirmed.set(false);
          branchRemoteAlso.set(Boolean(branch?.remoteDefault && branch.hasRemote));
        }

        const nextTagKey = next.deleteTag ? keyFor(next.deleteTag.tabId, next.deleteTag.name) : "";
        if (nextTagKey !== tagKey) {
          tagKey = nextTagKey;
          selectedTagRemotes.set([]);
          if (next.deleteTag) {
            tagInfo.set(undefined);
            const raw = await api.refsDialogTagInfo(next.deleteTag.tabId, next.deleteTag.name);
            if (active && tagKey === nextTagKey) {
              tagInfo.set({ key: nextTagKey, ...(JSON.parse(raw) as Omit<TagDeleteInfo, "key">) });
            }
          } else {
            tagInfo.set(undefined);
          }
        }
      } catch {
        // A closing tab can invalidate a dialog snapshot while it is being resolved.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 300);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return <Each of={[state()]}>{() => {
    const current = state();
    if (!current) return <View />;
    const labels = current.labels;
    const send = (action: string, value = "") => props.api()?.refsDialogsAction(action, value);
    const push = current.pushTag;
    const branch = current.deleteBranch;
    const dropTag = current.deleteTag;
    const loadedTagInfo = tagInfo();
    const currentTagInfo = dropTag && loadedTagInfo?.key === keyFor(dropTag.tabId, dropTag.name)
      ? loadedTagInfo
      : undefined;

    return (
      <>
        {push ? <AppDialog
          title={labels["tag.pushTag"]}
          width={420}
          dismissable
          onClose={() => send("cancel-push-tag")}
          closeLabel={labels["common.close"]}
          footer={
            <>
              <AppButton tone="secondary" onPress={() => send("cancel-push-tag")}><AppText>{labels["common.cancel"]}</AppText></AppButton>
              <AppButton tone="primary" disabled={!push.tagExists || !push.remotes.includes(pushRemote())} onPress={() => send("confirm-push-tag", JSON.stringify({ remote: pushRemote() }))}><AppText>{labels["sync.push"]}</AppText></AppButton>
            </>
          }
        >
          <View class="flex-col gap-3">
            <AppText size="secondary" tone="muted">{labels["form.name"]}</AppText>
            <AppText class="min-w-0">{push.name}</AppText>
            <AppText size="secondary" tone="muted">{labels["sync.pushRemote"]}</AppText>
            <AppSelect
              accessibilityLabel={labels["sync.pushRemote"]}
              items={push.remotes.map((remote) => ({ value: remote, title: remote }))}
              value={pushRemote()}
              onChange={(event) => pushRemote.set(event.value ?? "")}
            />
          </View>
        </AppDialog> : null}

        {branch ? <AppDialog
          title={branch.title}
          width={440}
          dismissable
          onClose={() => send("cancel-delete-branch")}
          closeLabel={labels["common.close"]}
          footer={
            <>
              <AppButton tone="secondary" onPress={() => send("cancel-delete-branch")}><AppText>{branch.error && !branch.force ? labels["common.close"] : labels["common.cancel"]}</AppText></AppButton>
              {!branch.error || branch.force ? <AppButton tone="danger" disabled={!branchConfirmed()} onPress={() => send("confirm-delete-branch", JSON.stringify({ remoteAlso: branchRemoteAlso() }))}><AppText>{branch.submitLabel}</AppText></AppButton> : null}
            </>
          }
        >
          <View class="flex-col gap-3">
            <AppText>{branch.message}</AppText>
            {branch.error && !branch.force ? <AppText tone="danger">{branch.error}</AppText> : null}
            {!branch.error || branch.force ? <>
              <CheckRow label={branch.confirmLabel} checked={branchConfirmed()} onChange={branchConfirmed.set} />
              <CheckRow label={branch.remoteLabel} checked={branchRemoteAlso()} disabled={!branch.hasRemote} onChange={branchRemoteAlso.set} />
            </> : null}
          </View>
        </AppDialog> : null}

        {dropTag ? <AppDialog
          title={labels["confirm.dropTagTitle"]}
          width={440}
          height={currentTagInfo?.error ? 210 : 440}
          dismissable
          onClose={() => send("cancel-delete-tag")}
          closeLabel={labels["common.close"]}
          footer={
            currentTagInfo?.error
              ? <AppButton tone="secondary" onPress={() => send("cancel-delete-tag")}><AppText>{labels["common.close"]}</AppText></AppButton>
              : <>
                <AppButton tone="secondary" onPress={() => send("cancel-delete-tag")}><AppText>{labels["common.cancel"]}</AppText></AppButton>
                <AppButton tone="danger" disabled={!currentTagInfo || (!currentTagInfo.localTarget && selectedTagRemotes().length === 0)} onPress={() => send("confirm-delete-tag", JSON.stringify({ localTarget: currentTagInfo?.localTarget ?? null, remotes: selectedTagRemotes() }))}><AppText>{labels["confirm.deleteAction"]}</AppText></AppButton>
              </>
          }
        >
          {!currentTagInfo
            ? <AppText size="secondary" tone="muted">{labels["common.loading"]}</AppText>
            : currentTagInfo.error
              ? <AppText tone="danger">{currentTagInfo.error}</AppText>
              : <View class="min-h-0 flex-1 flex-col gap-3">
                <AppText>{currentTagInfo.message}</AppText>
                <Scroll class="min-h-0 flex-1" contentClass="flex-col">
                  {currentTagInfo.remotes.map((remote) => <CheckRow
                    label={remote.label}
                    checked={selectedTagRemotes().includes(remote.value)}
                    onChange={(checked) => selectedTagRemotes.set(checked
                      ? [...selectedTagRemotes(), remote.value]
                      : selectedTagRemotes().filter((name) => name !== remote.value))}
                  />)}
                </Scroll>
              </View>}
        </AppDialog> : null}
      </>
    );
  }}</Each>;
}
