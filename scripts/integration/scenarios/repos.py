"""多仓库切换：草稿隔离、历史分页、提交搜索与分支定位。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Update workspace"))
await app.type("Draft","draft one")
await app.press("Expand all")
await app.waitFor("new-file.txt")
await app.press("new-file.txt")
await app.waitFor("untracked")
await app.press("Switch repository")
await app.waitFor("Repository actions")
const results = app.layout("id:repository-results")
const actions = app.layout("Repository actions")
const gutter = results && actions ? results.x + results.width - actions.x - actions.width : 0
if (gutter < 16 || gutter > 18) throw Error("Repository actions button needs scrollbar space: "+JSON.stringify({results,actions,gutter}))
await app.type("Repository path","BIG")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("1200") && app.count("Loaded commits 1–200")>0)
if (app.value("Draft")) throw Error("draft crossed repositories")
await app.rightClick("Change 1199")
await app.chooseMenuItem("Check Out Detached HEAD")
await app.waitUntil(()=>app.texts().includes("Detached") && app.count("Current HEAD")===1)
await app.scroll("id:history-list",5200)
await app.waitUntil(() => app.texts().includes("1200") && app.count("Loaded commits 1–400")>0)
await app.type("Search commits","Change 123")
await app.waitUntil(() => app.texts().includes("Change 123"))
await app.press("Change 123")
await app.waitUntil(() => app.texts().includes("Empty commit"))
await app.press("Switch branch")
await app.type("Find branch","older")
await app.press("Locate in history")
await app.waitUntil(()=>app.texts().includes("Change 701") && app.texts().includes("Change 700") && app.texts().includes("Change 699"))
await app.press("Switch repository")
await app.type("Repository path","EMPTY")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("main · no commits"))
if(app.value("Search commits") || app.texts().includes("Change 123")) throw Error("History crossed repositories")
await app.press("Switch repository")
await app.waitUntil(()=>app.texts().includes("中文 repo"))
await app.press("中文 repo")
await app.waitUntil(() => app.texts().includes("Changes"))
await app.waitUntil(() => app.value("Draft") === "draft one")
await app.waitFor("untracked")
await app.press("Branches")
await app.waitFor("feature")
await app.press("Local/feature")
await app.waitUntil(()=>app.count("Locate refs/heads/feature/test")>0)
await app.press("Switch repository")
await app.type("Repository path","EMPTY")
await app.press("Open")
await app.waitFor("main · no commits")
await app.press("Switch repository")
await app.press("中文 repo")
await app.waitFor("Changes")
await app.press("Branches")
await app.waitUntil(()=>app.count("Locate refs/heads/feature/test")>0)
"""


def run(shots=False):
    with Fixture(huge=True, empty=True) as f:
        run_steps(
            render(STEPS, {"ROOT": f.repo, "BIG": f.huge_repo, "EMPTY": f.empty_repo}, shots),
            env=f.env,
        )


def search(shots=False):
    with Fixture() as f:
        run_steps(render("""
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Update workspace")
await app.press("Switch repository")
await app.waitFor("±4")
SHOT palette-repositories
if(app.count("Refresh repository status") || app.count("Repository status")) throw Error("Unexpected repository filters")
await app.press("Add favorite")
await app.waitFor("Remove favorite")
await app.keyboard.press("Escape")
await app.press("Switch branch")
await app.type("Find branch","topic/new")
await app.waitFor("Create matching branch")
await app.keyboard.press("Enter")
await app.waitUntil(()=>app.value("Branch name")==="topic/new")
await app.setViewport(760,480)
await app.waitFor("Switch to new branch")
for (const label of ["Cancel", "Create >> nth=" + (app.count("Create") - 1)]) {
  const r = app.layout(label)
  if (!r || r.hidden || r.clipped || r.y < 0 || r.y + r.height > 480)
    throw Error("Branch confirmation action is not reachable: " + JSON.stringify({label,r}))
}
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("Branch name"))
await app.setViewport(1140,740)
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
const tabs = app.layout("id:search-modes")!;
const inputGap = app.layout("Find Action")!.y - (tabs.y + tabs.height);
const paletteHeight = () => {
  const find = (nodes, chain) => {
    for (const n of nodes) {
      const next = [...chain, n];
      if (n.testID === "search-modes") return next.find(x => x.frame.y === 54)!.frame.height;
      const hit = find(n.children || [], next);
      if (hit !== undefined) return hit;
    }
  };
  return find(app.layoutTree(), []);
};
const palette = paletteHeight();
await app.press("id:palette-backdrop", {"position": {"x": 570, "y": 600}})
await app.waitUntil(()=>!app.count("id:search-modes"))
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
SHOT palette-actions
const itemHeight = app.layout("id:active-search-result")!.height;
await app.type("Find Action","App")
await app.press("id:search-modes >> Files")
await app.waitFor("Find file by name")
if(app.layout("Find file by name")!.y - (tabs.y + tabs.height) !== inputGap) throw Error("Files input gap differs from Commands")
if(paletteHeight() !== palette) throw Error("Files palette height differs from Commands")
await app.waitFor("Open src/shell/App.tsx")
if(app.layout("id:active-search-result")!.height !== itemHeight) throw Error("Files item height differs from Commands")
await app.waitUntil(()=>app.value("Find file by name")==="App")
await app.clear("Find file by name")
SHOT palette-files
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
await app.press("Text")
await app.waitFor("Search in Repository")
if(app.layout("Search in Repository")!.y - (tabs.y + tabs.height) !== inputGap) throw Error("Text input gap differs from Commands")
if(paletteHeight() !== palette) throw Error("Text palette height differs from Commands")
await app.type("Search in Repository","extr")
await app.compose("Search in Repository","pin")
await app.wait(500)
if(app.count("id:active-search-result")) throw Error("Search ran during composition")
await app.compose("Search in Repository","")
await app.clear("Search in Repository")
await app.type("Search in Repository","extra")
await app.waitFor("src/shell/App.tsx:2")
await app.press("src/shell/App.tsx:2")
await app.waitFor("Search in Repository")
SHOT palette-text
await app.keyboard.press("Enter")
await app.waitFor("id:editor-surface")
await app.waitFor("Ln 2, Col 12")
await app.keyboard.press("mod+shift+f")
await app.waitFor("src/shell/App.tsx:2")
await app.clear("Search in Repository")
await app.wait(450)
if(app.count("id:active-search-result")) throw Error("Cleared search kept results")
await app.type("Search in Repository","Panel")
await app.waitFor("No results")
await app.press("Include untracked")
await app.waitFor("src/shell/Panel.tsx:1")
await app.type("Relative folder","missing")
await app.waitFor("No results")
await app.clear("Relative folder")
await app.waitFor("src/shell/Panel.tsx:1")
await app.clear("Search in Repository")
await app.type("Search in Repository","extra")
await app.keyboard.press("Escape")
await app.wait(500)
await app.keyboard.press("mod+shift+f")
await app.waitFor("Search in Repository")
if(app.count("id:active-search-result")) throw Error("Closed search published a delayed result")
""", {"ROOT":f.repo}, shots),env=f.env)

def search_preview(shots=False):
    with Fixture(scroll=True) as f:
        run_steps(render("""
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Update workspace")
await app.keyboard.press("mod+shift+f")
await app.waitFor("Search in Repository")
await app.type("Search in Repository","999")
await app.waitFor("scroll.ts:6")
await app.wait(300)
const visible = () => app.texts("id:search-preview-editor").join(" ");
if(!visible().includes("const value5 = 999;")) throw Error("First hit is not revealed in preview")
await app.press("scroll.ts:276")
await app.wait(300)
if(!visible().includes("const value275 = 999;")) throw Error("Switching hits in the same file did not scroll preview")
await app.press("scroll.ts:6")
await app.wait(300)
if(!visible().includes("const value5 = 999;")) throw Error("Returning to an earlier hit did not scroll preview")
""", {"ROOT":f.repo}, shots),env=f.env)

def search_resize(shots=False):
    with Fixture(scroll=True) as f:
        run_steps(render("""
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Update workspace")
const panel = () => {
  const walk = (nodes, chain) => {
    for (const n of nodes) {
      const next = [...chain, n];
      if (n.testID === "search-modes") return next.find(x => x.frame.y === 54)!.frame;
      const hit = walk(n.children || [], next);
      if (hit) return hit;
    }
  };
  return walk(app.layoutTree(), []);
};
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
const before = panel();
await app.drag("Resize search panel", {x: 100, y: 80})
const after = panel();
if(after.width !== before.width + 100 || after.height !== before.height + 80) throw Error("Resize handle did not expand search panel")
await app.press("id:search-modes >> Files")
await app.waitFor("Find file by name")
if(panel().width !== after.width || panel().height !== after.height) throw Error("Files mode changed resized panel")
await app.press("Text")
await app.waitFor("Search in Repository")
if(panel().width !== after.width || panel().height !== after.height) throw Error("Text mode changed resized panel")
await app.keyboard.press("Escape")
await app.waitUntil(()=>!app.count("id:search-modes"))
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
if(panel().width !== after.width || panel().height !== after.height) throw Error("Reopening search panel did not keep size")
""", {"ROOT":f.repo}, shots),env=f.env)

def arrows(shots=False):
    with Fixture() as f:
        f.file.write_text("""import { Theme } from "./theme";

export function renderPanel() {
  const theme = Theme.current();
  const title = theme.name;
  return title;
}
""")
        run_steps(render("""
await app.setViewport(760,480)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Update workspace")
const move = async (field: string, text: string) => {
  await app.waitFor("id:active-search-result")
  const start = app.layout("id:active-search-result")!.y
  await app.keyboard.press("ArrowDown")
  await app.waitUntil(()=>app.layout("id:active-search-result")!.y > start)
  await app.keyboard.press("ArrowUp")
  await app.waitUntil(()=>app.layout("id:active-search-result")!.y === start)
  await app.keyboard.press("x")
  await app.waitUntil(()=>app.value(field)===text+"x")
  await app.keyboard.press("Backspace")
}
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
await move("Find Action","")
await app.keyboard.press("mod+o")
await app.waitFor("Open src/shell/App.tsx")
await move("Find file by name","")
await app.keyboard.press("mod+shift+f")
await app.type("Search in Repository","const")
await app.keyboard.press("Enter")
await app.waitFor("src/shell/App.tsx:5")
await app.waitFor("4:3")
await move("Search in Repository","const")
await app.type("File extension","tsx")
await app.waitFor("src/shell/App.tsx:5")
await app.keyboard.press("ArrowDown")
await app.waitFor("5:3")
await app.waitFor("  return title;")
SHOT palette-arrows
await app.keyboard.press("Enter")
await app.waitFor("Ln 5, Col 8")
""", {"ROOT": f.repo}, shots), env=f.env)
