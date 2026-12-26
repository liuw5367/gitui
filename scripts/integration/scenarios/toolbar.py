"""变更列表工具栏：新建、拖入、设为活动、重命名与删除，不写入仓库。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(900,600)
await app.type("Repository path","REPO")
await app.press("Open")
await app.waitFor("Changes")
if (app.count("Manage lists") || app.count("Included file actions")) throw Error("Legacy toolbar actions are present")
await app.rightClick("Changes >> nth=1")
await app.chooseMenuItem("Add Changelist…")
await app.waitFor("List name")
await app.type("List name","Rename me")
await app.press("Add")
await app.waitFor("Rename me")
await app.type("Filter files","logo.bin")
await app.waitFor("logo.bin")
await app.drag("logo.bin","Rename me")
await app.waitUntil(()=>Object.entries(app.storage()).some(([k,v])=>k.startsWith("lists.v1:") && JSON.parse(v).assignments.some(([path,id])=>path==="logo.bin" && id!=="default")))
await app.rightClick("Rename me")
await app.chooseMenuItem("Set Active Changelist")
await app.waitUntil(()=>app.texts().some(t=>t.includes("Rename me ·")))
await app.rightClick("Rename me")
await app.waitUntil(()=>app.menu()?.some(item=>item.label==="Rename…"))
await app.chooseMenuItem("Rename…")
await app.waitFor("List name")
await app.clear("List name")
await app.type("List name","Renamed here")
await app.press("Rename")
await app.waitFor("Renamed here")
await app.rightClick("Renamed here")
await app.chooseMenuItem("Edit Description…")
await app.waitFor("Changelist description")
await app.type("Changelist description","Task details")
await app.press("Save")
await app.waitUntil(()=>!app.count("Changelist description"))
await app.type("Draft","Existing draft")
await app.press("Recent messages")
await app.chooseMenuItem("Use changelist description")
await app.waitUntil(()=>app.value("Draft")==="Task details")
await app.press("Recent messages")
await app.chooseMenuItem("Restore draft")
await app.waitUntil(()=>app.value("Draft")==="Existing draft")
await app.rightClick("Renamed here")
await app.chooseMenuItem("Delete Changelist…")
await app.waitFor("Delete")
await app.press("Delete")
await app.waitUntil(()=>!app.count("Renamed here"))
"""


def run(shots=False):
    with Fixture() as f:
        before = f.status()
        index = f.index()
        run_steps(render(STEPS, {"REPO": f.repo}), env=f.env)
        assert f.status() == before
        assert f.index() == index
