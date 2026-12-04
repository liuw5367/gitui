import { Scroll, View, signal } from "nsh";
import { AppButton } from "../../ui/Button";
import { Badge } from "../../ui/Badge";
import { CheckRow } from "../../ui/CheckRow";
import { AppDialog } from "../../ui/Dialog";
import { EmptyState } from "../../ui/Feedback";
import { AppField } from "../../ui/Field";
import { AppIcon } from "../../ui/Icon";
import { KeyValue } from "../../ui/KeyValue";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

/** TSX component reference page; the app opens it in its independent dev window. */
export function ComponentGallery() {
  const checked = signal(true);
  const dialogOpen = signal(false);
  return (
    <Scroll class="min-h-0 flex-1" contentStyle={{ padding: 20 }}>
      <View class="flex-col gap-5" style={{ maxWidth: 920 }}>
        <View class="flex-row items-center gap-3 border-b pb-3" style={{ borderColor: color("line") }}>
          <AppText size="title" class="flex-1 font-semibold">UI Components</AppText>
          <AppButton tone="ghost" onPress={() => dialogOpen.set(true)}><AppText>Dialog preview</AppText></AppButton>
        </View>
        <GallerySection title="Typography and icons">
          <View class="flex-row items-center gap-4">
            <AppText size="title">Title</AppText>
            <AppText size="secondary">Secondary</AppText>
            <AppText size="meta" tone="muted">Metadata</AppText>
            <AppIcon name="branch" size={16} tone="branch" />
            <AppIcon name="check" size={16} tone="success" />
          </View>
        </GallerySection>
        <GallerySection title="Buttons and badges">
          <View class="flex-row flex-wrap items-center gap-2">
            <AppButton tone="primary"><AppText tone="secondary">Primary</AppText></AppButton>
            <AppButton><AppText>Secondary</AppText></AppButton>
            <AppButton tone="ghost"><AppText>Ghost</AppText></AppButton>
            <AppButton tone="danger"><AppText tone="secondary">Danger</AppText></AppButton>
            <AppButton busy><AppText>Busy</AppText></AppButton>
            <Badge>main</Badge><Badge tone="success">Open</Badge><Badge tone="warning">Ahead</Badge>
          </View>
        </GallerySection>
        <GallerySection title="Form controls">
          <AppField label="Repository name" defaultValue="gitui" placeholder="Enter a name" />
          <Each of={[checked()]}>{(value) => <CheckRow label="Create a README" checked={value()} onChange={(next) => checked.set(next)} />}</Each>
        </GallerySection>
        <GallerySection title="Key-value and empty states">
          <KeyValue label="Current branch" value="main" mono />
          <EmptyState title="No results" description="Try another filter or clear the current search." icon={<AppIcon name="search" size={20} tone="muted" />} />
        </GallerySection>
        <Each of={[dialogOpen()]}>{(open) => open() ? <AppDialog title="Component dialog" dismissable onClose={() => dialogOpen.set(false)} footer={<AppButton tone="primary" onPress={() => dialogOpen.set(false)}><AppText>Done</AppText></AppButton>}><AppText>Dialog content uses the native overlay surface.</AppText></AppDialog> : <View />}</Each>
      </View>
    </Scroll>
  );
}

function GallerySection(props: { title: string; children?: import("nsh").JSX.Element }) {
  return <View class="flex-col gap-3 border-b pb-4" style={{ borderColor: color("line-soft") }}><AppText size="secondary" class="font-semibold">{props.title}</AppText>{props.children}</View>;
}
