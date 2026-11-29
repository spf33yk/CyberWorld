"""Build the battle idle loops from the shipped character sprites."""

from pathlib import Path

import numpy as np
from PIL import Image


HERO_DIR = Path(__file__).resolve().parents[1] / "assets" / "heroes"
FRAME_COUNT = 32
FRAME_MS = 88

# Upper body, loose hair/cloth, and the held weapon or floating equipment.
LANDMARKS = {
    "male-base": ((91, 49), (81, 23), (54, 104)),
    "male-sword": ((97, 68), (44, 90), (134, 97)),
    "male-gun": ((78, 47), (67, 23), (128, 43)),
    "male-bug": ((96, 62), (37, 56), (134, 99)),
    "male-shadow": ((101, 63), (49, 43), (44, 83)),
    "female-base": ((91, 47), (51, 64), (124, 39)),
    "female-shield": ((90, 53), (47, 63), (130, 66)),
    "female-mech": ((81, 51), (49, 63), (126, 34)),
    "female-bug": ((94, 52), (42, 65), (132, 31)),
    "female-shadow": ((96, 53), (48, 57), (47, 87)),
}


def region(x, y, center, radius):
    cx, cy = center
    rx, ry = radius
    return np.exp(-((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2)


def sample(image, x, y):
    """Interpolate premultiplied pixels without dark or colored fringes."""
    height, width = image.shape[:2]
    x = np.clip(x, 0, width - 1)
    y = np.clip(y, 0, height - 1)
    ix, iy = x.astype(int), y.astype(int)
    jx, jy = np.minimum(ix + 1, width - 1), np.minimum(iy + 1, height - 1)
    fx, fy = (x - ix)[..., None], (y - iy)[..., None]
    upper = image[iy, ix] * (1 - fx) + image[iy, jx] * fx
    lower = image[jy, ix] * (1 - fx) + image[jy, jx] * fx
    return upper * (1 - fy) + lower * fy


def build(name, landmarks):
    image = Image.open(HERO_DIR / f"{name}.png").convert("RGBA")
    source = np.array(image, dtype=np.float32) / 255
    alpha = source[..., 3:4]
    source[..., :3] *= alpha
    y, x = np.indices(source.shape[:2], dtype=np.float32)
    body_at, loose_at, gear_at = landmarks
    # Below y=120 every source pixel remains in place, including both boots.
    free = np.clip((120 - y) / 24, 0, 1)
    body = region(x, y, body_at, (40, 55)) * free
    loose = region(x, y, loose_at, (24, 31)) * free
    gear = region(x, y, gear_at, (25, 36)) * free
    floating = name in {"female-base", "female-mech", "female-bug", "male-bug"}

    frames = []
    for frame in range(FRAME_COUNT):
        phase = 2 * np.pi * frame / FRAME_COUNT
        breath = np.sin(phase)
        weight = np.sin(phase) + 0.24 * np.sin(2 * phase - 0.6)
        lag = np.sin(phase - 0.85)
        gear_shift = np.sin(phase - 0.4)
        dx = 1.45 * weight * body + 2.1 * lag * loose + 1.8 * gear_shift * gear
        dy = 1.25 * breath * body + 1.15 * lag * loose
        dy += (3.2 if floating else 2.0) * gear_shift * gear
        result = sample(source, x - dx, y - dy)
        result[..., :3] /= np.maximum(result[..., 3:4], 1 / 255)
        pixels = np.rint(np.clip(result, 0, 1) * 255).astype(np.uint8)
        frames.append(Image.fromarray(pixels))

    assert frames[0].crop((0, 120, image.width, image.height)).tobytes() == (
        frames[FRAME_COUNT // 3].crop((0, 120, image.width, image.height)).tobytes()
    )
    output = HERO_DIR / "idle" / f"{name}.webp"
    output.parent.mkdir(exist_ok=True)
    frames[0].save(output, save_all=True, append_images=frames[1:], duration=FRAME_MS,
                   loop=0, quality=87, method=4)


if __name__ == "__main__":
    for sprite, points in LANDMARKS.items():
        build(sprite, points)
