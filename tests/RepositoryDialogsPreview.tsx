import { mount, View } from "nsh";
import { Workbench } from "../src/repository/workbench";
import { TagDetails } from "../src/repository/TagDetails";
import { RemoteDialog } from "../src/repository/RemotePanel";
import { RevisionDialog } from "../src/repository/RevisionDialog";
import { Button } from "../src/ui/Controls";

mount(() => {
  const w = new Workbench({ root: "/tmp/dialog-preview", name: "test", version: "" });
  return (
    <View class="flex-1 p-4 gap-2">
      <Button
        label="Show tag"
        action={() =>
          w.tagDetails.set({
            name: "v1",
            full: "refs/tags/v1",
            sha: "1234567890abcdef1234567890abcdef12345678",
            kind: "Tags",
            current: false,
            upstream: "",
            tracking: "",
            time: 0,
          })
        }
      />
      <Button
        label="Edit remote"
        action={() =>
          w.remoteDialog.set({
            remote: { name: "origin", fetch: ["https://example.com/repo"], push: [] },
            remove: false,
          })
        }
      />
      <Button label="Compare revisions" action={() => w.compareRevisions()} />
      <If when={w.tagDetails()}>{(tag) => <TagDetails w={w} tag={tag()} />}</If>
      <If when={w.remoteDialog()}>{(request) => <RemoteDialog w={w} request={request()} />}</If>
      <If when={w.revisionDialog()}>{(request) => <RevisionDialog w={w} request={request()} />}</If>
    </View>
  );
});
