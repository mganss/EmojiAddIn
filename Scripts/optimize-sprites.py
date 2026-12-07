"""Losslessly shrink the JoyPixels sprite sheets of the Thunderbird add-on.

Each PNG sprite is re-encoded as lossless WebP when it fits within WebP's
16383 px dimension limit and comes out smaller; otherwise it is re-saved as an
optimized PNG if that is smaller. Every result is decoded and compared
pixel-for-pixel against the original before it replaces it. The sprite CSS is
updated to reference the new file names.

Run after updating the JoyPixels sprites:  python Scripts/optimize-sprites.py
Requires Pillow (pip install pillow).
"""
import io
import os
import sys

from PIL import Image

WEBP_MAX = 16383
SPRITES = os.path.join(os.path.dirname(__file__), '..', 'thunderbird', 'emoji@ganss.org',
                       'chrome', 'content', 'sprites')
CSS = 'joypixels-sprite-32.min.css'


def encode(im, fmt):
    buf = io.BytesIO()
    if fmt == 'WEBP':
        im.save(buf, 'WEBP', lossless=True, quality=100, method=6, exact=True)
    else:
        im.save(buf, 'PNG', optimize=True)
    data = buf.getvalue()
    back = Image.open(io.BytesIO(data)).convert(im.mode)
    if back.size != im.size or back.tobytes() != im.tobytes():
        raise RuntimeError(f'{fmt} round-trip is not lossless')
    return data


def main(folder):
    css_path = os.path.join(folder, CSS)
    with open(css_path, encoding='utf-8') as f:
        css = f.read()
    before = after = 0

    for name in sorted(os.listdir(folder)):
        if not name.endswith('.png'):
            continue
        path = os.path.join(folder, name)
        with open(path, 'rb') as f:
            orig = f.read()
        im = Image.open(io.BytesIO(orig))
        im.load()

        best_name, best = name, orig
        if max(im.size) <= WEBP_MAX:
            webp = encode(im, 'WEBP')
            if len(webp) < len(best):
                best_name, best = name[:-4] + '.webp', webp
        if best_name == name:
            png = encode(im, 'PNG')
            if len(png) < len(best):
                best = png

        before += len(orig)
        after += len(best)
        print(f'{name:42} {len(orig):>9} -> {best_name:43} {len(best):>9}')

        if best is orig:
            continue
        with open(os.path.join(folder, best_name), 'wb') as f:
            f.write(best)
        if best_name != name:
            os.remove(path)
            css = css.replace(f'url({name})', f'url({best_name})')

    with open(css_path, 'w', encoding='utf-8', newline='') as f:
        f.write(css)
    print(f'total {before} -> {after} bytes')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else SPRITES)
