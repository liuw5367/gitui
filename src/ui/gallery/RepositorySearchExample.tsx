import { SearchPreview } from "../../repository/RepositorySearch";
import { signal, View, computed } from "nsh";
import { Button, Label } from "../Controls";
import { Input } from "nsh-ui";
import { Check } from "../Check";
export function RepositorySearchExample() {
  const query = signal("theme"),
    sensitive = signal(false),
    selected = signal("");
  const normalize = (s: string) => (sensitive() ? s : s.toLowerCase());
  const groups = computed(() =>
    [
      ["App.tsx", "import { Theme } from './theme'", "const app = Theme.dark"],
      ["theme.ts", "export const theme = {}", "export type Theme = typeof theme"],
    ]
      .map(([path, ...lines]) => ({
        path,
        context: lines.map((text, i) => ({ text, line: i + 1 })),
        hits: lines
          .map((text, i) => ({ text, line: i + 1 }))
          .filter((h) => query() && normalize(h.text).includes(normalize(query()))),
      }))
      .filter((g) => g.hits.length),
  );
  const wrap = signal(false);
  const preview = computed(() => {
    const group =
      groups().find((g) => g.hits.some((h) => selected() === g.path + h.line)) ?? groups()[0];
    if (!group) return;
    const hit = group.hits.find((h) => selected() === group.path + h.line) ?? group.hits[0];
    const column = normalize(hit.text).indexOf(normalize(query()));
    return {
      path: group.path,
      line: hit.line,
      column,
      text: group.context.map((row) => row.text).join("\n"),
      context: group.context,
      before: hit.text.slice(0, column),
      match: hit.text.slice(column, column + query().length),
      after: hit.text.slice(column + query().length),
    };
  });
  return (
    <View class="gap-3">
      <Input
        accessibilityLabel="Example repository search"
        value={query()}
        onChange={(e) => query.set(e.value)}
      />
      <Check label="Match case" checked={sensitive()} action={() => sensitive.set(!sensitive())} />
      <If when={!groups().length}>
        <Label tone="muted" text="No results" />
      </If>
      <Each of={groups()}>
        {(g) => (
          <View class="gap-1">
            <Label bold text={g().path + " · " + g().hits.length} />
            <Each of={g().hits}>
              {(h) => (
                <Button
                  label={h().line + "   " + h().text}
                  selected={selected() === g().path + h().line}
                  action={() => selected.set(g().path + h().line)}
                />
              )}
            </Each>
          </View>
        )}
      </Each>
      <If when={preview()}>
        {(hit) => (
          <SearchPreview
            hit={hit()}
            text={hit().text}
            wrap={wrap()}
            toggleWrap={() => wrap.set(!wrap())}
          />
        )}
      </If>
    </View>
  );
}
