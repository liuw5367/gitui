"""创建超过十万次提交的隔离仓库，验证深页定位、筛选恢复和跨版本比较。"""
import subprocess
import tempfile
import time
from pathlib import Path
from scenarios.common import ENV, run_steps
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, TEMP

with tempfile.TemporaryDirectory(dir=TEMP) as root:
    def git(*args, data=None):
        return subprocess.run([GIT, *args], cwd=root, text=True, env=ENV,
                              input=data, check=True, stdout=subprocess.PIPE).stdout.strip()

    git("init", "-qb", "main")
    count = 100001

    def records():
        for i in range(count):
            title = f"Record {i:06d}"
            change = ""
            if i in (0, 50000, 100000):
                change = f"M 100644 inline tracked.txt\ndata {len(title)}\n{title}\n"
            yield (f"commit refs/heads/main\ncommitter Test <fixture@example.invalid> {1650000000+i} +0000\n"
                   f"data {len(title)}\n{title}\n{change}\n")
        yield "done\n"

    git("fast-import", "--quiet", data="".join(records()))
    git("read-tree", "--reset", "-u", "HEAD")
    deep = git("rev-parse", "HEAD~90050")
    git("branch", "deep", deep)
    git("update-ref", "--stdin", data="".join(
        f"create refs/{kind}/group/ref-{i:03d} HEAD~{i*500}\n"
        for kind in ("heads", "tags") for i in range(100)))
    assert git("rev-list", "--count", "--all") == str(count)
    for name, args in [
        ("contains", ["for-each-ref", "--contains="+deep, "--sort=refname", "--sort=-committerdate", "--format=%(refname)", "refs/heads", "refs/remotes"]),
        ("search", ["rev-list", "--count", "--fixed-strings", "--grep=Record 099", "--all"]),
        ("deep page", ["log", "--topo-order", "--skip=90000", "--max-count=201", "--format=%H", "--all"]),
    ]:
        start = time.monotonic()
        result = git(*args)
        print(name, round((time.monotonic()-start)*1000), "ms", flush=True)
        if name == "contains":
            assert len(result.splitlines()) == 102 and result.splitlines()[0] == "refs/heads/group/ref-000"
        elif name == "search":
            assert result == "1000"
        else:
            assert result.splitlines()[50] == deep

    run_steps("""
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("100001") && app.count("Loaded commits 1–200")>0,{timeout:15000})
await app.waitFor("Collapse linear history")
await app.press("Collapse linear history")
await app.waitUntil(()=>app.texts().includes("12 commits") && !app.texts().includes("Record 099999"))
await app.press("12 commits >> nth=0")
await app.waitUntil(()=>app.texts().includes("Record 099999"))
await app.press("Expand linear history")
await app.waitUntil(()=>!app.texts().includes("12 commits"))
await app.press("Collapse linear history")
await app.waitUntil(()=>app.texts().includes("12 commits"))
await app.press("id:history-list >> Record 100000")
await app.waitFor("Compare revision")
await app.keyboard.press("ArrowDown")
await app.waitUntil(()=>app.texts().includes("Record 099999") && app.texts().includes("Record 099998"))
await app.press("Expand linear history")
await app.waitUntil(()=>!app.texts().includes("12 commits"))
await app.press("Changes")
for(const range of ["1–400","1–600","201–800","401–1000"]){
  await app.scroll("id:history-list",5600)
  await app.wait(450)
  if(!app.count("Loaded commits "+range)) await app.scroll("id:history-list",5600)
  await app.waitUntil(()=>!!app.count("Loaded commits "+range))
}
await app.scroll("id:history-list",-17000)
await app.waitUntil(()=>!!app.count("Loaded commits 201–800")||!!app.count("Loaded commits 1–600"))
await app.press("Branches")
await app.press("Locate refs/heads/deep")
await app.waitUntil(()=>app.texts().includes("Record 009950"),{timeout:15000})
await app.press("Record 009950")
await app.waitFor("Show more (102)")
await app.keyboard.press("mod+r")
await app.waitUntil(()=>app.texts().includes("100001") && !!app.count("Refresh"),{timeout:15000})
if(!app.count("Loaded commits 90001–90200") || !app.count("Compare revision") || !app.texts().includes("Record 009950")) throw Error("Deep selection lost on refresh")
await app.press("Show more (102)")
await app.waitFor("Show less")
await app.waitUntil(()=>app.texts().some(v=>v.startsWith("group/ref-000, main, group/ref-001") && v.endsWith("deep")))
await app.press("Compare revision")
await app.chooseMenuItem("Compare with HEAD")
await app.waitUntil(()=>app.texts().includes("Record 000000") && app.texts().includes("Record 100000"))
await app.press("Exit comparison")
await app.waitFor("Compare revision")
await app.press("Go to HEAD")
await app.waitUntil(()=>app.texts().includes("Record 100000") && !!app.count("Loaded commits 1–200"),{timeout:15000})
await app.press("History back")
await app.waitUntil(()=>app.texts().includes("Record 009950") && !!app.count("Loaded commits 90001–90200") && !!app.layout("Compare revision"),{timeout:15000})
await app.type("Search commits","Missing")
await app.clear("Search commits")
await app.type("Search commits","Record 099")
await app.waitUntil(()=>app.texts().includes("1000") && app.texts().includes("Record 099999"),{timeout:15000})
if(app.count("Collapse linear history"))throw Error("Search results must not be folded")
await app.press("Record 099999")
await app.waitFor("Compare revision")
await app.press("Go to HEAD")
await app.waitUntil(()=>app.texts().includes("Record 100000") && app.texts().includes("100001"),{timeout:15000})
await app.press("History back")
await app.waitUntil(()=>app.value("Search commits")==="Record 099" && app.texts().includes("1000") && !!app.layout("Compare revision"),{timeout:15000})
await app.press("History forward")
await app.waitUntil(()=>app.texts().includes("Record 100000") && app.texts().includes("100001"),{timeout:15000})
""".replace("ROOT",root),env=ENV)
    assert not git("status", "--porcelain")
