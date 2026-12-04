from pathlib import Path
import runpy
import unittest

from PIL import Image, ImageDraw


terrain_tile = runpy.run_path(str(Path(__file__).resolve().parents[1] /
                                  "scripts/map-terrain-images.py"))["terrain_tile"]


class MinimapTransparency(unittest.TestCase):
    def test_blank_coast_reveals_parchment_but_enclosed_shadows_remain(self):
        tile = Image.new("RGB", (256, 256), (40, 56, 48))
        draw = ImageDraw.Draw(tile)
        draw.rectangle((0, 0, 47, 255), fill=(5, 7, 6))
        draw.rectangle((96, 96, 160, 160), fill=(5, 7, 6))
        mask = terrain_tile(tile).getchannel("A")
        self.assertEqual(mask.getpixel((16, 128)), 0)
        self.assertEqual(mask.getpixel((64, 128)), 255)
        self.assertEqual(mask.getpixel((128, 128)), 255)
        self.assertIsNone(terrain_tile(Image.new("RGB", (256, 256), (5, 7, 6))))
