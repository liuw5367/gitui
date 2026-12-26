"""用临时生成的方形样本核对 macOS ImageIO 返回的真实格式和预览尺寸。"""
import json
from pathlib import Path
import base64
import struct
import subprocess
import tempfile
import zlib
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import ROOT, GIT, TEMP

script=(ROOT/"src/git/imageScript.ts").read_text().split("`")[1]

def chunk(kind,data):
    return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))

with tempfile.TemporaryDirectory(dir=TEMP) as root:
    source=Path(root)/"test.png"
    pixels=(b"\0"+bytes([12,160,150])*32)*32
    png=(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",32,32,8,2,0,0,0))+
         chunk(b"IDAT",zlib.compress(pixels))+chunk(b"IEND",b""))
    source.write_bytes(png)
    for fmt in ["png","jpeg","gif","bmp","tiff","ico","icns","heic","avif","webp","heif"]:
        target=source.with_suffix("."+fmt)
        if fmt=="ico":
            target.write_bytes(struct.pack("<HHHBBBBHHII",0,1,1,32,32,0,0,1,32,len(png),22)+png)
        elif fmt=="icns":
            target.write_bytes(b"icns"+struct.pack(">I",len(png)+16)+b"icp5"+struct.pack(">I",len(png)+8)+png)
        elif fmt=="webp":
            # 单像素无损 WebP，系统 ImageIO 支持解码但不一定提供编码器。
            target.write_bytes(base64.b64decode("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=="))
        elif fmt!="png":
            result=subprocess.run(["sips","-s","format",fmt,str(source),"--out",str(target)],capture_output=True)
            if result.returncode or not target.exists():
                assert fmt in ("webp","heif","avif","heic"),result.stderr
                print(fmt,"encoder unavailable")
                continue
        output=subprocess.check_output(["osascript","-l","JavaScript","-e",script,root,target.name,"","fit",GIT])
        info=json.loads(output)
        print(fmt,info.get("format"),info.get("message"))
        assert info.get("base64") and info["width"]==info["height"]==(1 if fmt=="webp" else 32)
