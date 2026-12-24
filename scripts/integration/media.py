"""原生文件预览回归，仅使用独立的临时工作树。"""
import os
from pathlib import Path
import subprocess
import tempfile

os.chdir(Path(__file__).resolve().parents[2])
env=dict(os.environ,GIT_CONFIG_GLOBAL="/dev/null",GIT_CONFIG_NOSYSTEM="1",GIT_ALLOW_PROTOCOL="")
def git(*args):
    subprocess.run(["/usr/bin/git",*args],cwd=repo,env=env,check=True)

def drive(actions):
    start=f"""
await app.setViewport(1140,740)
await app.type("Repository path","{repo}")
await app.press("Open")
await app.waitUntil(()=>app.texts().includes("Changes") && app.texts().includes("Seed"))
"""
    subprocess.run(["/opt/homebrew/bin/nsh","test","--target","macos","tests/DesktopPreview.tsx"],
                   input=start+actions,text=True,env=env,check=True)

with tempfile.TemporaryDirectory(dir="/private/tmp",prefix="gitui-media-") as folder:
    repo=Path(folder)
    git("init","-qb","main")
    git("config","user.name","Test")
    git("config","user.email","test@example.com")
    (repo/"run.sh").write_text("echo hello\n")
    (repo/"empty").touch()
    (repo/"data.bin").write_bytes(bytes(range(128)))
    git("add",".")
    git("commit","-qm","Seed")
    (repo/"run.sh").chmod(0o755)
    (repo/"empty").unlink()
    (repo/"data.bin").write_bytes(bytes(range(256)))
    (repo/"blank").touch()
    (repo/"shortcut.png").symlink_to("run.sh")
    drive("""
await app.waitUntil(()=>app.texts().includes("shortcut.png"))
await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.wait(150)
await app.press("run.sh")
await app.waitUntil(()=>app.texts().includes("Mode · 100644 → 100755"))
await app.wait(150)
await app.press("empty")
await app.waitUntil(()=>app.texts().includes("Empty file · deleted"))
await app.wait(150)
await app.press("data.bin")
await app.waitUntil(()=>app.texts().includes("Index · 128 B → Working Tree · 256 B"))
await app.wait(150)
await app.press("blank")
await app.waitUntil(()=>app.texts().includes("Empty file · added"))
await app.wait(150)
await app.press("shortcut.png")
await app.waitUntil(()=>app.texts().includes("Symbolic link · target"))
""")

    # 直接构造测试 PNG 的二进制块，使用三种尺寸区分 HEAD、Index 和工作区。
    import struct
    import zlib
    def png(width,height,color):
        def chunk(kind,data):
            return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
        rows=b"".join(b"\0"+b"".join(bytes(color if (x//24+y//24)%2 else (225,230,239)) for x in range(width)) for y in range(height))
        return (b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",width,height,8,2,0,0,0))+
                chunk(b"IDAT",zlib.compress(rows))+chunk(b"IEND",b""))
    Path("files.local/shots").mkdir(parents=True,exist_ok=True)
    image=repo/"图 sample.png"
    image.write_bytes(png(240,144,(81,108,176)))
    git("add",image.name)
    git("commit","-qm","Illustration")
    image.write_bytes(png(288,192,(64,158,126)))
    git("add",image.name)
    image.write_bytes(png(384,240,(213,116,72)))
    (repo/"binary.dat").write_bytes(b"binary\0content")
    (repo/"huge-text.txt").write_text(("0123456789"*100+"\n")*2200)
    (repo/"invalid.png").write_bytes(b"not an image")
    with (repo/"huge.png").open("wb") as oversized:
        oversized.truncate(4194305)
    before=(repo/".git/index").read_bytes()
    drive("""
await app.waitUntil(()=>app.texts().includes("图 sample.png"))
await app.press("图 sample.png")
await app.waitUntil(()=>app.texts().includes("240 × 144") && app.texts().includes("384 × 240"))
await app.wait(400)
await app.screenshot("files.local/shots/image-work.png")
await app.press("Staging")
await app.waitFor("Git Staging Area")
await app.press("图 sample.png")
await app.waitUntil(()=>app.texts().includes("288 × 192") && app.texts().includes("384 × 240"))
await app.wait(400)
await app.screenshot("files.local/shots/image-staged.png")
await app.press("Actual size")
await app.press("Zoom in")
await app.waitUntil(()=>app.texts().includes("150%"))
await app.press("Fit")
await app.press("binary.dat")
await app.waitUntil(()=>app.texts().includes("Binary file"))
await app.waitFor("Reveal in Finder")
await app.waitFor("Open with default app")
await app.press("huge-text.txt")
await app.waitUntil(()=>app.texts().includes("Diff exceeds preview limit"))
await app.waitFor("Open with default app")
await app.press("invalid.png")
await app.waitUntil(()=>app.texts().includes("Invalid image"))
await app.waitFor("Open with default app")
await app.press("huge.png")
await app.waitUntil(()=>app.texts().includes("Image exceeds 4 MiB"))
await app.press("Illustration")
await app.waitUntil(()=>app.texts().includes("240 × 144"))
await app.press("Repository tree")
await app.waitUntil(()=>app.texts().includes("Repository files"))
await app.press("图 sample.png")
await app.waitUntil(()=>app.texts().includes("240 × 144"))
""")
    assert before==(repo/".git/index").read_bytes()
    (repo/"large.png").write_bytes(png(1600,900,(50,120,200)))
    (repo/"wide.png").write_bytes(png(16385,1,(50,120,200)))
    drive("""
await app.press("large.png")
await app.waitUntil(()=>app.texts().includes("1600 × 900"))
await app.press("Actual size")
await app.waitUntil(()=>app.texts().includes("100%"))
await app.press("Fit")
await app.waitUntil(()=>app.texts().includes("Auto") && app.texts().includes("1600 × 900"))
await app.press("wide.png")
await app.waitUntil(()=>app.texts().includes("Image dimensions exceed preview limit"))
""")
