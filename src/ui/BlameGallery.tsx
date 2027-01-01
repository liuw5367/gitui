import { signal, View } from "nsh";
import { pageSize } from "../git/blame";
import { BlameView } from "./BlameView";
import { Label } from "./Controls";
import { SelectControl } from "./Select";
import { defaults } from "./diff/preferences";

const scenes = [
  "Grouped lines",
  "File error",
  "Long author",
  "Large file",
  "Large text",
  "Loading",
  "Page error",
  "Empty",
  "Binary",
];
export function BlameGallery() {
  const scene = signal(scenes[0]),
    notice = signal("");
  return (
    <View class="flex-1">
      <View class="flex-row items-center gap-2 p-2">
        <SelectControl
          label="Blame example"
          width={160}
          value={scene()}
          items={scenes.map((value) => ({ value, title: value }))}
          change={(v) => {
            notice.set("");
            scene.set(v);
          }}
        />
        <Label grow text={notice() || "Select a line or commit"} />
      </View>
      <View class="flex-1 min-h-0">
        <Each of={[scene()]} key={(value) => value}>
          {(value) => <Sample scene={value()} notify={notice.set} />}
        </Each>
      </View>
    </View>
  );
}

function Sample(p: { scene: string; notify: (value: string) => void }) {
  const error = signal("");
  const fileError = signal("");
  let first = true;
  let fail = p.scene === "Page error";
  const lines = Array.from(
    { length: p.scene === "Large file" ? 1200 : 90 },
    (_, i) =>
      "export const value" +
      i +
      " = " +
      i +
      ";" +
      (i % 10 === 0 ? " // " + "long line ".repeat(24) : ""),
  );
  const prefs = p.scene === "Large text" ? { ...defaults, size: 18, spacing: 8 } : defaults;
  return (
    <BlameView
      sha="abc12345"
      path="src/example.ts"
      prefs={() => prefs}
      close={() => p.notify("Preview only")}
      open={(line) => p.notify("Commit " + line.sha.slice(0, 8))}
      fileError={fileError()}
      readFile={(done) => {
        if (first && p.scene === "File error") {
          first = false;
          fileError.set("File unavailable");
          return;
        }
        fileError.set("");
        if (p.scene === "Loading") return;
        done(
          p.scene === "Binary"
            ? { message: "Binary file" }
            : { text: p.scene === "Empty" ? "" : lines.join("\n") },
        );
      }}
      lineError={error()}
      cancelLines={() => {}}
      readLines={async (pages, done) => {
        if (fail) {
          fail = false;
          error.set("Page unavailable");
          return;
        }
        error.set("");
        done(
          pages.map((start) => ({
            start,
            lines: lines.slice(start - 1, start - 1 + pageSize).map((text, i) => {
              const number = start + i,
                group = Math.floor((number - 1) / 7) % 3;
              return {
                number,
                text,
                sha: ["abc12345", "4567abcd", "98765abc"][group].padEnd(40, "0"),
                author:
                  p.scene === "Long author"
                    ? "Alexandra Fernández · Platform Engineering"
                    : ["Alex", "Bob", "Sam"][group],
                time: 1700000000 + group * 86400,
                title: "Update example " + group,
                path: group === 1 ? "src/previous.ts" : undefined,
              };
            }),
          })),
        );
      }}
    />
  );
}
