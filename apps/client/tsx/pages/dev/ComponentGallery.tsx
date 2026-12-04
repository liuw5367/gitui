import { Scroll, View, effect, signal } from "nsh";
import type { AppContentRef } from "app/native";
import { AppButton } from "../../ui/Button";
import { Badge } from "../../ui/Badge";
import { CheckRow } from "../../ui/CheckRow";
import { AppDialog } from "../../ui/Dialog";
import { AppCard, AppProgress, Banner, EmptyState } from "../../ui/Feedback";
import { AppField } from "../../ui/Field";
import { AppIcon } from "../../ui/Icon";
import { KeyValue, KeyValueGroup } from "../../ui/KeyValue";
import { MenuActionButton } from "../../ui/Menu";
import { Row } from "../../ui/Row";
import { Section } from "../../ui/Section";
import { Segmented } from "../../ui/Segmented";
import { AppSelect } from "../../ui/Select";
import { SettingRow } from "../../ui/SettingRow";
import { AppTable } from "../../ui/Table";
import { Tabs } from "../../ui/Tabs";
import { TextArea } from "../../ui/TextInput";
import { AppTree } from "../../ui/Tree";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

/** TSX component reference page; the app opens it in its independent dev window. */
export function ComponentGallery(props: { api: () => AppContentRef | undefined }) {
  const checked = signal(true);
  const dialogOpen = signal(false);
  const selectedSegment = signal("history");
  const selectedTab = signal("changes");
  const selectedSelect = signal("current");
  effect(() => props.api()?.galleryWindowOpened());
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
        <GallerySection title="Rows and setting controls">
          <View class="flex-col gap-2">
            <Row title="Repository row" subtitle="~/Projects/gitui" leading={<AppIcon name="folder" size={16} tone="muted" />} trailing={<Badge>main</Badge>} selected onPress={() => {}} />
            <SettingRow title="Appearance" description="Choose the color scheme" control={<AppButton small><AppText size="secondary">System</AppText></AppButton>} />
            <View class="flex-row items-center gap-3">
              <AppButton tone="ghost" accessibilityLabel="Search"><AppIcon name="search" size={16} tone="secondary" /></AppButton>
              <MenuActionButton accessibilityLabel="More component actions" items={[{ id: "copy", label: "Copy" }, { id: "rename", label: "Rename" }]} onSelect={() => {}}>
                <AppText size="secondary">Actions</AppText>
              </MenuActionButton>
            </View>
          </View>
        </GallerySection>
        <GallerySection title="Selection controls">
          <View class="flex-col gap-3">
            <Each of={[selectedSegment()]}>{() => <Segmented options={[{ id: "history", label: "History" }, { id: "changes", label: "Changes" }, { id: "refs", label: "Refs" }]} value={selectedSegment()} onChange={selectedSegment.set} />}</Each>
            <Each of={[selectedTab()]}>{() => <Tabs accessibilityLabel="Gallery pages" options={[{ id: "changes", label: "Changes" }, { id: "history", label: "History" }, { id: "refs", label: "Refs" }]} value={selectedTab()} onChange={selectedTab.set} />}</Each>
            <Each of={[selectedSelect()]}>{() => <AppSelect accessibilityLabel="Repository scope" items={[{ value: "current", title: "Current repository" }, { value: "all", title: "All repositories" }]} value={selectedSelect()} onChange={(event) => selectedSelect.set(event.value ?? "current")} />}</Each>
          </View>
        </GallerySection>
        <GallerySection title="Form controls">
          <AppField label="Repository name" defaultValue="gitui" placeholder="Enter a name" />
          <Each of={[checked()]}>{(value) => <CheckRow label="Create a README" checked={value()} onChange={(next) => checked.set(next)} />}</Each>
          <TextArea defaultValue="Commit summary" rows={3} accessibilityLabel="Commit message preview" />
        </GallerySection>
        <GallerySection title="Key-value and empty states">
          <KeyValue label="Current branch" value="main" mono />
          <KeyValueGroup rows={[{ label: "Ahead", value: "2" }, { label: "Behind", value: "0" }]} />
          <EmptyState title="No results" description="Try another filter or clear the current search." icon={<AppIcon name="search" size={20} tone="muted" />} />
        </GallerySection>
        <GallerySection title="Feedback and progress">
          <View class="flex-col gap-2">
            <Banner tone="success" message="Changes saved successfully" icon={<AppIcon name="check" size={16} tone="success" />} />
            <Banner tone="warning" message="Some files need attention" icon={<AppIcon name="info" size={16} tone="warning" />} />
            <AppProgress value={0.64} />
            <AppCard><AppText size="secondary">Content inside a reusable card surface.</AppText></AppCard>
          </View>
        </GallerySection>
        <GallerySection title="Data and navigation">
          <View class="flex-row gap-4" style={{ height: 190 }}>
            <AppTree accessibilityLabel="Example repository files" class="w-56" defaultExpanded={["src"]} defaultSelected="main" items={[{ id: "src", label: "src", children: [{ id: "main", label: "main.rs" }, { id: "lib", label: "lib.rs" }] }, { id: "readme", label: "README.md" }]} />
            <AppTable
              class="min-w-0 flex-1"
              accessibilityLabel="Example commits"
              columns={[{ key: "id", title: "Commit", width: 100 }, { key: "subject", title: "Subject", grow: 1 }, { key: "age", title: "Age", width: 64 }]}
              data={[{ id: "a31c52e", subject: "Add TSX component gallery", age: "2m" }, { id: "a9f210b", subject: "Keep the native window host", age: "1h" }]}
              stripe
            />
          </View>
        </GallerySection>
        <GallerySection title="Page sections">
          <Section title="Reusable section" description="Section headings and supporting text share a consistent hierarchy.">
            <AppText size="secondary">Section content.</AppText>
          </Section>
        </GallerySection>
        <Each of={[dialogOpen()]}>{(open) => open() ? <AppDialog title="Component dialog" dismissable onClose={() => dialogOpen.set(false)} footer={<AppButton tone="primary" onPress={() => dialogOpen.set(false)}><AppText>Done</AppText></AppButton>}><AppText>Dialog content uses the native overlay surface.</AppText></AppDialog> : <View />}</Each>
      </View>
    </Scroll>
  );
}

function GallerySection(props: { title: string; children?: import("nsh").JSX.Element }) {
  return <View class="flex-col gap-3 border-b pb-4" style={{ borderColor: color("line-soft") }}><AppText size="secondary" class="font-semibold">{props.title}</AppText>{props.children}</View>;
}
