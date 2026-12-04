"""Group Factoruide's native Forever minimap tiles into web/desktop map images."""

import argparse
from collections import defaultdict
from io import BytesIO
import json
from pathlib import Path
import struct

from PIL import Image, ImageChops, ImageDraw, ImageOps


ROOT = Path(__file__).resolve().parent.parent
TILES_PER_SIDE = 4
TILE_PIXELS = 256


def terrain_tile(tile: Image.Image):
    # The client paints the edge of its terrain in nearly black RGB. The packed
    # WebPs have no alpha and compression varies that fill by a few levels.
    # Mask broad dark fields touching a tile edge. Enclosed shadows stay intact.
    tile = tile.convert("RGB")
    red, green, blue = tile.resize((32, 32), Image.Resampling.BOX).split()
    brightness = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    low, high = brightness.getextrema()
    if high <= 12:
        return None
    if low <= 12:
        mask = ImageOps.expand(brightness.point(lambda n: 0 if n <= 12 else 255), border=1)
        ImageDraw.floodfill(mask, (0, 0), 128)
        mask = mask.crop((1, 1, 33, 33)).point(lambda n: 0 if n == 128 else 255)
        tile.putalpha(mask.resize(tile.size, Image.Resampling.BILINEAR))
    return tile


def generate(pack: Path) -> None:
    raw = pack.read_bytes()
    if raw[:4] != b"FGMM":
        raise ValueError("Expected a Factoruide FGMM minimap pack")
    data_start = 8 + struct.unpack_from("<I", raw, 4)[0]
    groups = defaultdict(list)
    for world, level, x, y, offset, size in json.loads(raw[8:data_start]):
        if level == 0:
            groups[world, x // TILES_PER_SIDE, y // TILES_PER_SIDE].append((x, y, offset, size))

    out = ROOT / "public/data/forever/minimap"
    coverage = defaultdict(list)
    for (world, gx, gy), records in sorted(groups.items()):
        side = TILE_PIXELS * TILES_PER_SIDE
        # Missing coastal tiles must leave the illustrated map visible underneath.
        image = Image.new("RGBA", (side, side))
        for x, y, offset, size in records:
            start = data_start + offset
            with Image.open(BytesIO(raw[start:start + size])) as tile:
                if tile.size != (TILE_PIXELS, TILE_PIXELS):
                    raise ValueError(f"Unexpected tile dimensions at {world}/{x}/{y}")
                terrain = terrain_tile(tile)
                if terrain is not None:
                    image.paste(terrain, ((x % TILES_PER_SIDE) * TILE_PIXELS,
                                          (y % TILES_PER_SIDE) * TILE_PIXELS))
        directory = out / str(world)
        target = directory / f"{gx}-{gy}.webp"
        if image.getbbox() is None:
            target.unlink(missing_ok=True)
            continue
        directory.mkdir(exist_ok=True, parents=True)
        image.save(target, quality=87, method=4)
        coverage[world].append([gx, gy])

    manifest = ROOT / "src/data/map-terrain.json"
    manifest.write_text(json.dumps({"tilesPerSide": TILES_PER_SIDE, "worlds": coverage},
                                   separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Generated {sum(map(len, coverage.values()))} images from {sum(map(len, groups.values()))} native tiles.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pack", type=Path, help="Factoruide data/maps/forever/minimap.pack")
    generate(parser.parse_args().pack)
