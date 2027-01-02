import { useTestStorage } from "../src/settings/storage";
import { mount, View, Storage } from "nsh";
import { Workbench } from "../src/repository/workbench";
import { RepositorySearch } from "../src/repository/RepositorySearch";

useTestStorage(Storage);
mount(() => {
  const w = new Workbench({ root: "/tmp/search-preview", name: "test", version: "" });
  const options = { ...w.searchOptions(), query: "sample" };
  w.searchOptions.set(options);
  const hits = Array.from({ length: 20 }, (_, i) => ({
    path: "example.txt",
    line: i + 1,
    column: 0,
    match: "sample",
    before: "",
    after: "",
    context: [],
  }));
  w.lastSearch = { options, page: 0, results: { hits, limited: false } };
  w.read = async (key, _load, apply) => {
    if (key === "Search preview") apply({ text: hits.map((h) => h.match).join("\n") } as never);
  };
  return (
    <View class="flex-1 gap-2 p-3">
      <RepositorySearch w={w} />
    </View>
  );
});
