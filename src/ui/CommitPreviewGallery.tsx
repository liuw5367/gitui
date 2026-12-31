import { signal, View } from "nsh";
import { DiffView } from "nsh/base";
import { PreviewRow } from "./PreviewRow";
import { Label, Button } from "./Controls";
import { patch } from "./diff/DiffGallery";
import { diffStyles } from "./diff/display";
export function CommitPreviewGallery() {
  const mode = signal("Initial commit");
  const selected = signal("theme.ts");
  return (
    <View class="gap-3">
      <View class="flex-row gap-2">
        {["Initial commit", "Amend", "Empty", "Loading", "Error"].map((m) => (
          <Button label={m} selected={mode() === m} action={() => mode.set(m)} />
        ))}
      </View>
      <If
        when={mode() === "Initial commit" || mode() === "Amend"}
        else={
          <Label
            text={
              mode() === "Error"
                ? "HEAD or index changed. Refresh and select again."
                : mode() === "Empty"
                  ? "No differences"
                  : "Loading…"
            }
            tone={mode() === "Error" ? "negative" : "muted"}
          />
        }
      >
        <Label text={mode() + " · 2 files · 1 partial · 1 excluded"} />
        <View class="flex-row gap-3" style={{ height: 350 }}>
          <View style={{ width: "33%" }}>
            <PreviewRow
              file={{ path: "theme.ts", source: "commit", status: "M", added: 3, deleted: 2 }}
              kind="Partial"
              included
              current={selected() === "theme.ts"}
              open={() => selected.set("theme.ts")}
            />
            <PreviewRow
              file={{ path: "logo.png", source: "commit", status: "A" }}
              included
              current={selected() === "logo.png"}
              open={() => selected.set("logo.png")}
            />
            <PreviewRow
              file={{ path: "notes.md", source: "work", status: "M" }}
              included={false}
              current={false}
              disabled
              open={() => {}}
            />
          </View>
          <If when={selected() === "theme.ts"} else={<Label text="Binary file · logo.png" />}>
            <DiffView class="flex-1" patch={patch} styles={diffStyles()} language="theme.ts" />
          </If>
        </View>
      </If>
    </View>
  );
}
