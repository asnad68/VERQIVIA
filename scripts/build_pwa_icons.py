#!/usr/bin/env python3
"""Generate standards-sized VERQIVIA PWA icons with only the Python standard library."""

from __future__ import annotations

import argparse
import math
import struct
import zlib
from pathlib import Path


PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
BACKGROUND = (23, 23, 23)
FOREGROUND = (245, 244, 240)
ACCENT = (102, 198, 154)


def png_chunk(kind: bytes, payload: bytes) -> bytes:
    return (
        struct.pack(">I", len(payload))
        + kind
        + payload
        + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    )


def render_icon(size: int) -> bytes:
    """Render a square, opaque PNG with a centered diamond mark."""
    center = (size - 1) / 2
    radius = size * 0.315
    stroke = size * 0.035
    inner = size * 0.085
    edge_limit = stroke / math.sqrt(2)
    raw = bytearray()

    for y in range(size):
        raw.append(0)  # PNG filter: None
        dy = abs((y + 0.5) - center)
        for x in range(size):
            dx = abs((x + 0.5) - center)
            outline = abs(dx + dy - radius) <= edge_limit
            center_diamond = (dx / inner) + (dy / (inner * 1.35)) <= 1
            color = ACCENT if center_diamond else FOREGROUND if outline else BACKGROUND
            raw.extend(color)

    image_data = zlib.compress(bytes(raw), level=9)
    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (
        PNG_SIGNATURE
        + png_chunk(b"IHDR", header)
        + png_chunk(b"IDAT", image_data)
        + png_chunk(b"IEND", b"")
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", default="site/assets", help="destination for PNG icons")
    args = parser.parse_args()
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    for size in (192, 512):
        target = output_dir / f"verqivia-icon-{size}.png"
        target.write_bytes(render_icon(size))
        print(f"Generated {target} ({size}x{size})")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
