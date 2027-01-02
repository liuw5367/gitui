"""真实工作区在窗口尺寸、外观和密度变化时的布局检查。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("src/shell"))
await app.press("Expand all")
await app.press("App.tsx")
await app.waitFor("Next Change")
for (const density of ["Compact","Default","Relaxed"]) {
  await app.keyboard.press("mod+,")
  await app.press("Appearance")
  await app.press(density)
  await app.press("Close")
  for (const scheme of ["light","dark"]) {
    await app.setColorScheme(scheme)
    for (const [width,height] of [[760,480],[1140,740]]) {
      await app.setViewport(width,height)
      await app.waitUntil(()=>!!app.layout("Switch repository") && !!app.layout("Next Change"))
      for (const label of ["Switch repository","Switch branch","Previous Change","Next Change"]) {
        const r=app.layout(label)
        if (!r || r.hidden || r.clipped || r.x < 0 || r.y < 0 ||
            r.x+r.width > width+1 || r.y+r.height > height+1)
          throw Error(JSON.stringify({density,scheme,width,height,label,layout:r}))
      }
      const path=app.layout("Copy path: src/shell/App.tsx")
      if (!path || path.hidden || path.clipped || path.width < 80)
        throw Error("Diff path is too narrow: "+JSON.stringify({density,scheme,width,height,path}))
    }
  }
}
await app.setViewport(760,480)
await app.setColorScheme("light")
await app.wait(250)
SHOT appearance-workspace-narrow-light
await app.setViewport(1140,740)
await app.setColorScheme("dark")
await app.wait(250)
SHOT appearance-workspace-dark
await app.keyboard.press("mod+,")
await app.press("Appearance")
await app.press("16")
await app.press("Close")
for (const width of [760, 1030, 1050, 1160]) {
  await app.setViewport(width, 740)
  await app.wait(250)
  const compact = !!app.layout("Diff options")
  const wrap = app.layout("Soft Wrap on") || app.layout("Soft Wrap off")
  if (!compact && !wrap) throw Error("Diff options are unavailable at " + width)
  for (const label of ["Next Change", "Maximize", "Close diff", compact ? "Diff options" :
    (app.layout("Soft Wrap on") ? "Soft Wrap on" : "Soft Wrap off")]) {
    const r = app.layout(label)
    if (!r || r.hidden || r.clipped || r.x < 0 || r.y < 0 || r.x+r.width > width+1 || r.y+r.height > 741)
      throw Error(JSON.stringify({width, label, layout:r}))
  }
}
await app.setViewport(760, 480)
await app.wait(250)
await app.press("Maximize")
await app.waitFor("Restore")
await app.press("Restore")
await app.waitFor("Maximize")
await app.press("Close diff")
await app.waitUntil(()=>!app.layout("Close diff")).catch(e=>{throw Error("Diff did not close: "+e)})
await app.press("App.tsx")
await app.waitFor("Diff options")
await app.press("Diff options")
await app.waitUntil(()=>app.menu()?.some(item=>item.label==="Soft Wrap off" || item.label==="Soft Wrap on"))
  .catch(e=>{throw Error("Diff options menu missing: "+JSON.stringify(app.menu())+" "+e)})
await app.chooseMenuItem(app.menu().some(item=>item.label==="Soft Wrap off") ? "Soft Wrap off" : "Soft Wrap on")
await app.waitUntil(()=>!app.menu()?.length).catch(e=>{throw Error("Diff options menu did not close: "+e)})
"""


def run(shots=False):
    with Fixture() as fixture:
        run_steps(render(STEPS, {"ROOT": fixture.repo}, shots), timeout=240000, env=fixture.env)
