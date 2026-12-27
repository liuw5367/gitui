"""隔离系统和用户配置，仅测试本地 Git 的凭据优先级，使用虚构输入且不连接远端。"""
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, ROOT, SYSTEM_PATH, TEMP

source = (ROOT/"src/git/askPass.ts").read_text()
script = source.split("promptScript = String.raw`",1)[1].split("`",1)[0]
# 只替换系统对话框，保留 Git 的参数传递、JXA 执行和隐藏输入选项。
def fill(root, reply, helper=""):
    stub = "({displayDialog:(prompt,opts)=>{" + reply + "}})"
    program = script.replace("Application.currentApplication()", stub)
    env = dict(PATH=SYSTEM_PATH, HOME=root, LC_ALL="C", GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL="/dev/null", GIT_TERMINAL_PROMPT="0",
               )
    fallback = "!/usr/bin/osascript -l JavaScript -e " + shlex.quote(program) + " --"
    return subprocess.run([GIT,"-c","credential.helper="+helper,"-c","credential.helper="+fallback,"credential","fill"],
                          cwd=root, env=env, input="protocol=https\nhost=example.invalid\n\n",
                          text=True,capture_output=True,timeout=10)

with tempfile.TemporaryDirectory(dir=TEMP) as root:
    helper = "!f() { echo username=local; echo password=example; }; f"
    cached = fill(root, 'throw Error("unexpected prompt");', helper)
    assert cached.returncode == 0 and "username=local" in cached.stdout and "password=example" in cached.stdout
    missing = fill(root, 'return {textReturned:opts.hiddenAnswer?"sample value":"tester"};')
    assert missing.returncode == 0 and "username=tester" in missing.stdout and "password=sample value" in missing.stdout, missing.stderr
    partial = fill(root, 'if(!opts.hiddenAnswer) throw Error(); return {textReturned:"example"};', "!echo username=existing")
    assert partial.returncode == 0 and "username=existing" in partial.stdout and "password=example" in partial.stdout
    cancel = fill(root, 'throw Error("cancel");')
    assert cancel.returncode and not cancel.stdout
    print("Git credential helper, username, masked answer and cancellation passed")
