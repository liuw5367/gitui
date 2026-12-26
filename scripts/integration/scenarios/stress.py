"""压力场景：连续切换提交与仓库，检查关闭窗口后的清理。"""
from .common import Fixture, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","SMALL")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("Update workspace"))
await app.press("Switch repository")
await app.type("Repository path","LARGE")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("1200") && app.count("Loaded commits 1–200")>0)
await app.press("Switch repository")
await app.waitUntil(()=>app.texts().includes("中文 repo"))
await app.press("中文 repo")
await app.waitUntil(() => app.texts().includes("Changes"))
for (let round = 0; round < 10; round++) {
  for (let i = 0; i < 10; i++) {
    await app.waitUntil(() => app.texts().includes("Update workspace"))
    await app.press(i % 2 ? "Update workspace" : "Initial commit")
    await app.waitUntil(() => app.texts().includes(i % 2 ? "const value = 1;" : "old.txt") && app.texts().includes("const value = 0;"))
  }
  await app.press("Switch repository")
  await app.press("history")
  await app.waitUntil(() => app.texts().includes("1200") && app.count("Loaded commits 1–200")>0)
  await app.press("Switch repository")
  await app.press("中文 repo")
  await app.waitUntil(() => app.texts().includes("Changes"))
}
await app.keyboard.press("mod+shift+d")
await app.waitUntil(()=>app.windowIds().includes("gallery"))
await app.window("main").pressClose()
await app.waitUntil(()=>!app.windowIds().includes("main"))
if(!app.windowIds().includes("gallery")) throw Error("Auxiliary window lost")
"""


def run(shots=False):
    with Fixture(huge=True) as f:
        run_steps(
            STEPS.replace("SMALL", str(f.repo)).replace("LARGE", str(f.huge_repo)),
            env=f.env,
        )
