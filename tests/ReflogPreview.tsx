import { mount, View } from "nsh";
import { Workbench } from "../src/repository/workbench";
import { Viewer } from "../src/repository/Viewer";
import { Details } from "../src/repository/Details";

mount(() => {
  const w = new Workbench({ root: "/tmp/reflog-preview", name: "test", version: "" });
  const commit = {
    sha: "a".repeat(40),
    title: "Fix sidebar",
    parents: [],
    author: "Alex",
    email: "a@example.org",
    committer: "Alex",
    authored: 1,
    time: 2,
  };
  const rows = ["checkout: moving to main", "reset: moving to HEAD"].map((message, i) => ({
    id: "HEAD@{" + i + "}",
    message,
    date: "2027-01-02 12:30:00 +0800",
    commit,
  }));
  w.read = async (key, _load, apply) => {
    if (key === "Reflog") apply({ rows, more: false } as never);
    if (key === "Details") apply({ body: "Reflog detail body", files: [] } as never);
  };
  w.showReflog(true);
  return (
    <View class="flex-1 flex-row">
      <View style={{ width: 300 }}>
        <Details w={w} gutter={8} />
      </View>
      <Viewer w={w} />
    </View>
  );
});
