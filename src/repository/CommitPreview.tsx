import { List, token, View } from "nsh";
import { colors } from "../design/theme";
import { shortSha, type Commit } from "../git/parse";
import { Label } from "../ui/Controls";

export function CommitPreview(p: {
  rows: Pick<Commit, "sha" | "title">[];
  target?: { sha: string; name: string };
}) {
  return (
    <List
      accessibilityLabel="Commits in operation"
      each={p.rows}
      keyExtractor={(row) => row.sha}
      estimatedItemSize={25}
      style={{
        height: Math.min(150, p.rows.length * 25),
        flexShrink: 1,
        backgroundColor: colors().sidebar,
        borderRadius: token("radius"),
      }}
    >
      {(row) => (
        <View class="flex-row items-center gap-2 px-2" style={{ height: 25 }}>
          <Label text={shortSha(row().sha)} mono tone="muted" size="small" />
          <Label
            text={p.target?.sha === row().sha ? p.target.name + " · " + row().title : row().title}
            grow
            size="meta"
          />
        </View>
      )}
    </List>
  );
}
