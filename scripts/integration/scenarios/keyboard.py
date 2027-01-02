"""跨工作区、设置、原生菜单和差异查找验证键盘关闭顺序。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(900,600)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitFor("Draft")
await app.type("Draft","Keyboard draft")
await app.keyboard.press("mod+p")
await app.waitFor("Find Action")
await app.type("Find Action","repository")
await app.keyboard.press("escape")
await app.waitUntil(()=>!app.count("Find Action")).catch(e=>{throw Error("Command picker did not close: "+e)})
await app.keyboard.press("x")
await app.waitUntil(()=>app.value("Draft")==="Keyboard draftx").catch(e=>{throw Error("Draft focus was not restored: "+app.value("Draft"))})
await app.keyboard.press("mod+,")
await app.waitFor("Settings pages")
await app.press("Appearance")
await app.press("Interface font")
await app.waitFor("Search fonts")
await app.keyboard.press("escape")
await app.waitUntil(()=>!app.count("Search fonts")).catch(e=>{throw Error("Font picker did not close: "+e)})
await app.waitFor("Settings pages")
await app.keyboard.press("escape")
await app.waitUntil(()=>!app.count("Settings pages")).catch(e=>{throw Error("Settings did not close: "+e)})
await app.waitFor("Draft")
await app.press("Expand all")
await app.rightClick("App.tsx")
await app.waitUntil(()=>!!app.menu()?.some(item=>item.label==="Copy > File Name")).catch(e=>{throw Error("File menu missing: "+JSON.stringify(app.menu()))})
await app.chooseMenuItem("Copy > File Name")
await app.waitUntil(()=>app.clipboard()==="App.tsx").catch(e=>{throw Error("Copy failed: "+app.clipboard())})
if(app.value("Draft")!=="Keyboard draftx") throw Error("Menu changed the draft")
await app.press("App.tsx")
await app.waitFor("Next Change")
await app.setViewport(1140,740)
await app.waitFor("Find in Changes")
await app.press("Find in Changes")
await app.waitFor("Find in Changes")
await app.type("Find in Changes","value")
await app.keyboard.press("escape")
await app.waitUntil(()=>!app.count("Close diff search")).catch(e=>{throw Error("Diff search did not close: "+e)})
await app.waitFor("Next Change")
"""


def run(shots=False):
    with Fixture() as fixture:
        run_steps(render(STEPS, {"ROOT": fixture.repo}, shots), timeout=180000, env=fixture.env)
