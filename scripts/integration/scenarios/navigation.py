"""差异导航：300 行样例中的展开、定位第六处修改与上下文切换。"""
from .common import Fixture, render, run_steps

STEPS = """
await app.setViewport(1140,740)
await app.type("Repository path","ROOT")
await app.press("Open")
await app.waitUntil(() => app.texts().includes("scroll.ts"))
await app.press("scroll.ts")
await app.waitUntil(() => app.texts().some(t => t.endsWith(" / 10")))
await app.press("Next change")
await app.press("Diff options")
await app.chooseMenuItem("Full file")
await app.waitUntil(() => app.texts().includes("const value20 = 20;"))
await app.wait(400)
await app.press("Jump to change 6")
await app.waitUntil(() => app.texts().includes("6 / 10"))
await app.wait(250)
SHOT diff-navigation
await app.press("Diff options")
await app.chooseMenuItem("3 context lines")
await app.waitUntil(() => app.texts().includes("6 / 10"))
await app.press("Close diff")
"""


def run(shots=False):
    with Fixture(scroll=True) as f:
        run_steps(render(STEPS, {"ROOT": f.repo}, shots), env=f.env)
