"""校验 NSH 便携包，不启动 Windows 客户端。"""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

config = json.loads(Path("nsh.json").read_text(encoding="utf-8"))
name = config["name"]
archive = Path(sys.argv[1])
with zipfile.ZipFile(archive) as bundle:
    corrupt = bundle.testzip()
    if corrupt:
        raise SystemExit(f"CRC failure: {corrupt}")
    for item in (f"{name}/nsh/bundle.nshc", f"{name}/nsh/app.json", f"{name}/nsh/capabilities.json"):
        if not bundle.getinfo(item).file_size:
            raise SystemExit(f"Empty entry: {item}")
    for asset in ("LICENSE", "THIRD_PARTY_NOTICES.md", "licenses/NSH-APACHE-2.0.txt",
                 "licenses/portable-pty-MIT.txt", "licenses/async-channel-MIT.txt", "licenses/encoding_rs.txt",
                 "src/ui/LUCIDE-LICENSE"):
        # Windows 检出时可能转换换行，跨平台复验时按文本比较。
        if bundle.read(f"{name}/nsh/assets/" + asset).decode().splitlines() != Path(asset).read_text(encoding="utf-8").splitlines():
            raise SystemExit("Incorrect license: " + asset)
    app = json.loads(bundle.read(f"{name}/nsh/app.json"))
    if any(app.get(key) != config[key] for key in ("id", "version")):
        raise SystemExit("Windows archive does not match nsh.json")
    # Windows 直接调用 PATH 中的 git。缺少进程、选目录或重启权限的包不应发布。
    permissions = json.loads(bundle.read(f"{name}/nsh/capabilities.json"))
    for program in ("git", "powershell.exe"):
        if program not in permissions.get("process", {}).get("execute", []):
            raise SystemExit("Windows archive cannot run " + program)
    for capability in ("application", "picker", "homeDir"):
        if permissions.get(capability) is not True:
            raise SystemExit("Missing Windows capability: " + capability)
    with bundle.open(f"{name}/{name}.exe") as exe:
        header = exe.read(64)
        if header[:2] != b"MZ":
            raise SystemExit("Not a PE executable")
        exe.seek(int.from_bytes(header[60:64], "little"))
        # PE 签名之后的机器码 0x8664 代表 AMD64。
        if exe.read(6) != b"PE\0\0\x64\x86":
            raise SystemExit("Expected Windows x64")
with archive.open("rb") as file:
    digest = hashlib.sha256()
    for chunk in iter(lambda: file.read(1024 * 1024), b""):
        digest.update(chunk)
line = f"{digest.hexdigest()}  {archive.name}"
# 固定使用 LF，避免 Ubuntu 上的 shasum 将 Windows 回车符当作文件名的一部分。
archive.with_suffix(".zip.sha256").write_bytes((line + "\n").encode("ascii"))
print(line)
