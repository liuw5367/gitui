"""隔离系统和用户配置，使用虚构输入和临时回环 HTTPS 服务验证系统 Git。"""
import base64
from http.server import BaseHTTPRequestHandler, HTTPServer
import ssl
from threading import Thread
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
def fill(root, reply, helper="", url=None):
    stub = "({displayDialog:(prompt,opts)=>{" + reply + "}})"
    program = script.replace("Application.currentApplication()", stub)
    env = dict(PATH=SYSTEM_PATH, HOME=root, LC_ALL="C", GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL="/dev/null", GIT_TERMINAL_PROMPT="0",
               )
    fallback = "!/usr/bin/osascript -l JavaScript -e " + shlex.quote(program) + " --"
    args = ["credential", "fill"]
    if url:
        env["GIT_SSL_CAINFO"] = str(Path(root)/"cert.pem")
        args = ["ls-remote", url]
    return subprocess.run([GIT,"-c","credential.helper="+helper,"-c","credential.helper="+fallback,*args],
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

    # 服务仅监听本机。临时证书只对本次 Git 子进程生效，保留证书及主机名验证。
    class Remote(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            expected = "Basic " + base64.b64encode(b"tester:sample value").decode()
            if self.headers.get("Authorization") != expected:
                self.send_response(401)
                self.send_header("WWW-Authenticate", 'Basic realm="test"')
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            if self.path.startswith("/info/refs"):
                self.wfile.write(b"a"*40 + b"\trefs/heads/main\n")
            else:
                self.wfile.write(b"ref: refs/heads/main\n")

    folder = Path(root)
    (folder/"tls.cnf").write_text(
        "[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n"
        "[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1\n"
        "basicConstraints=critical,CA:TRUE\nextendedKeyUsage=serverAuth\n")
    subprocess.run(["/usr/bin/openssl","req","-x509","-newkey","rsa:2048","-nodes",
                    "-config","tls.cnf","-days","1","-keyout","key.pem","-out","cert.pem"],
                   cwd=root,check=True,capture_output=True)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(folder/"cert.pem",folder/"key.pem")
    with HTTPServer(("127.0.0.1",0), Remote) as server:
        server.socket = ctx.wrap_socket(server.socket, server_side=True)
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            url = f"https://127.0.0.1:{server.server_port}/"
            result = fill(root, 'return {textReturned:opts.hiddenAnswer?"sample value":"tester"};', url=url)
            assert result.returncode == 0 and "refs/heads/main" in result.stdout, result.stderr
            cancelled = fill(root, 'throw Error("cancel");', url=url)
            assert cancelled.returncode and "told us to quit" in cancelled.stderr
            assert "sample value" not in result.stdout + result.stderr + cancelled.stderr
        finally:
            server.shutdown()
            worker.join()
    print("Local HTTPS challenge, sign-in and cancellation passed")
