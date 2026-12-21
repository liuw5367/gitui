"""校验 NSH 便携包，不启动 Windows 客户端。"""
import hashlib
from pathlib import Path
import sys
import zipfile

archive = Path(sys.argv[1])
with zipfile.ZipFile(archive) as bundle:
    corrupt = bundle.testzip()
    if corrupt:
        raise SystemExit(f"CRC failure: {corrupt}")
    for item in ("GitUI/nsh/bundle.nshc", "GitUI/nsh/app.json", "GitUI/nsh/capabilities.json"):
        if not bundle.getinfo(item).file_size:
            raise SystemExit(f"Empty entry: {item}")
    with bundle.open("GitUI/GitUI.exe") as exe:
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
archive.with_suffix(".zip.sha256").write_text(line + "\n", encoding="ascii")
print(line)
