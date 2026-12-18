"""Package the known browser runtime for guest archives."""
from pathlib import Path
import base64
import hashlib
import json
import struct
import zipfile

site = Path(__file__).resolve().parent
if (site / "site").is_dir():
    site /= "site"
inputs = [
    "index.html", "boot.js", "snapshots.js", "snapshot-menu.js", "sw.js", "comms.js", "environment-menu.js", "file-drop.js",
    "guest-archive.js", "browser-restore.js", "tailnet.js", "alpine-8c60aa6.erofs", "LICENSE",
]
runtime = site / "archive-runtime.zip"
with zipfile.ZipFile(runtime, "w", zipfile.ZIP_STORED) as bundle:
    for name in inputs:
        bundle.writestr(zipfile.ZipInfo(name), (site / name).read_bytes())
    for directory in ("terminal", "sdk-v0261211"):
        for file in sorted((site / directory).rglob("*")):
            if file.is_file():
                entry = zipfile.ZipInfo(file.relative_to(site).as_posix())
                bundle.writestr(entry, file.read_bytes())
data = runtime.read_bytes()
digest = hashlib.sha256(data).hexdigest()
encode = lambda value: base64.b64encode(value).decode("ascii")
entries = []
cursor = 0
with zipfile.ZipFile(runtime) as bundle:
    for item in bundle.infolist():
        name_length, extra_length = struct.unpack_from("<HH", data, item.header_offset + 26)
        start = item.header_offset + 30 + name_length + extra_length
        entries.append(dict(path=item.filename, size=item.file_size, prefix=encode(data[cursor:start])))
        cursor = start + item.file_size
layout = dict(entries=entries, tail=encode(data[cursor:]), sha256=digest)
(site / "archive-runtime-layout-manual-snapshot-1.json").write_text(json.dumps(layout, separators=(",", ":")) + "\n")
approved = site / "approved-runtime.sha256"
hashes = approved.read_text().split() if approved.exists() else []
approved.write_text("\n".join(dict.fromkeys([*hashes, digest])) + "\n")
