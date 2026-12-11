#!/usr/bin/env python3
"""
Pack downloaded vehicle models into small, self-contained GLB files for the
driver app (public/models/vehicles/). Textures referenced by relative URI are
embedded; every texture is resized to at most 512 px and re-encoded as JPEG
(PNG when it has transparency). Geometry, materials and nodes are unchanged.

Usage: python3 frontend/scripts/vehicles/pack_models.py SRC.glb OUT.glb
Sources and licences: THIRD_PARTY_NOTICES.md ("Vehicle models").
"""
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

MAX = 512


def read_glb(path: Path):
    b = path.read_bytes()
    assert b[:4] == b"glTF", f"{path} is not a GLB"
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20 : 20 + n])
    rest = b[20 + n :]
    bin_ = b""
    if len(rest) >= 8:
        ln, kind = struct.unpack("<I4s", rest[:8])
        if kind == b"BIN\x00":
            bin_ = rest[8 : 8 + ln]
    return j, bin_


def shrink(data: bytes) -> tuple[bytes, str]:
    img = Image.open(io.BytesIO(data))
    img.load()
    alpha = img.mode in ("RGBA", "LA") and img.getextrema()[-1][0] < 255
    img = img.convert("RGBA" if alpha else "RGB")
    if max(img.size) > MAX:
        img.thumbnail((MAX, MAX), Image.LANCZOS)
    out = io.BytesIO()
    if alpha:
        img.save(out, "PNG", optimize=True)
        return out.getvalue(), "image/png"
    img.save(out, "JPEG", quality=84, optimize=True)
    return out.getvalue(), "image/jpeg"


def pack(src: Path, dst: Path) -> None:
    j, bin_ = read_glb(src)
    views = j.get("bufferViews", [])
    image_views = {im["bufferView"]: k for k, im in enumerate(j.get("images", [])) if "bufferView" in im}
    chunks: list[bytes] = []
    for i, v in enumerate(views):
        off = v.get("byteOffset", 0)
        data = bin_[off : off + v["byteLength"]]
        if i in image_views:
            data, mime = shrink(data)
            j["images"][image_views[i]]["mimeType"] = mime
        chunks.append(data)
    for im in j.get("images", []):
        if "uri" in im and not im["uri"].startswith("data:"):
            data, mime = shrink((src.parent / im.pop("uri")).read_bytes())
            im["mimeType"] = mime
            im["bufferView"] = len(views)
            views.append({"buffer": 0})
            chunks.append(data)
    out = b""
    for v, data in zip(views, chunks):
        out += b"\x00" * (-len(out) % 4)
        v["byteOffset"] = len(out)
        v["byteLength"] = len(data)
        out += data
    out += b"\x00" * (-len(out) % 4)
    j["buffers"] = [{"byteLength": len(out)}]
    j["bufferViews"] = views
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    dst.write_bytes(
        b"glTF" + struct.pack("<II", 2, total)
        + struct.pack("<I4s", len(js), b"JSON") + js
        + struct.pack("<I4s", len(out), b"BIN\x00") + out
    )
    print(f"{dst}: {total // 1024} KB")


if __name__ == "__main__":
    pack(Path(sys.argv[1]), Path(sys.argv[2]))
