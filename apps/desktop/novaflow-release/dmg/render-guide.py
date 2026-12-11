"""Render the Finder guide at standard and Retina resolutions on macOS."""

from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parent
INK = '#19263c'
MUTED = '#52647b'
BLUE = '#2156db'
AMBER = '#a54b04'


def render(scale):
    width, height = 720, 576
    image = Image.new('RGB', (width * scale, height * scale))
    draw = ImageDraw.Draw(image)
    for y in range(image.height):
        blend = y / image.height
        color = tuple(round(top + (bottom - top) * blend) for top, bottom in zip((234, 241, 251), (249, 245, 235)))
        draw.line((0, y, image.width, y), fill=color)

    def rect(box, radius, fill, stroke=None):
        draw.rounded_rectangle(tuple(value * scale for value in box), radius * scale, fill, stroke, scale)

    def text(x, y, label, size, color=INK, bold=False):
        font = ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc', size * scale, index=2 if bold else 0)
        draw.text((x * scale, y * scale), label, font=font, anchor='lm', fill=color)

    def slot(box, stroke, fill):
        rect(box, 13, fill, stroke)

    logo = Image.open(ROOT.parents[1] / 'resources/icon.png').convert('RGBA')
    logo.thumbnail((35 * scale, 35 * scale), Image.Resampling.LANCZOS)
    image.paste(logo, (20 * scale, 9 * scale), logo)
    text(62, 26, 'ArkFlow', 19, bold=True)
    text(170, 27, 'macOS 安装与修复向导 · Setup Guide', 14, MUTED)
    rect((522, 12, 698, 39), 13, '#ffffff', '#c6d2e1')
    text(536, 26, '本机临时签名 · Ad Hoc', 12, MUTED, True)

    rect((20, 53, 700, 235), 17, '#ffffff', '#c7d3e1')
    rect((38, 66, 153, 92), 12, BLUE)
    text(47, 79, 'STEP 1 · 安装', 13, '#ffffff', True)
    text(166, 79, '将 ArkFlow 拖入右侧 Applications 文件夹', 16, bold=True)
    slot((70, 104, 274, 220), '#cbd6e4', '#f7f9fd')
    slot((446, 104, 650, 220), '#a8c7fa', '#eff5ff')
    rect((316, 132, 404, 161), 14, '#edf3ff', '#bad0fa')
    draw.line([(335*scale, 146*scale), (384*scale, 146*scale)], fill=BLUE, width=3*scale)
    draw.line([(375*scale, 138*scale), (384*scale, 146*scale), (375*scale, 154*scale)], fill=BLUE, width=3*scale)
    text(285, 182, '拖入安装 · Drag to Install', 11, BLUE, True)

    rect((20, 247, 700, 319), 14, '#ffffff', '#c7d3e1')
    text(40, 270, '首次打开提示「无法验证开发者」', 15, bold=True)
    text(40, 299, '确认安装包来自官方发布页后，在「系统设置 → 隐私与安全性」中点「仍要打开」。', 13)

    rect((20, 331, 700, 480), 17, '#fff9e9', '#efc55a')
    rect((38, 345, 207, 371), 12, '#c15d05')
    text(48, 358, 'STEP 2 · 损坏提示修复', 13, '#ffffff', True)
    text(40, 393, '打开应用提示「已损坏，无法打开」？', 16, '#713b12', True)
    text(40, 421, '1. 双击右侧 Fix Damaged App，按提示完成修复。', 13)
    text(40, 445, '2. 修复工具被拦截时，到「隐私与安全性」点「仍要打开」。', 13)
    text(40, 466, '3. 修复完成后，从「应用程序」打开 ArkFlow。', 13, AMBER)
    text(440, 406, '→', 22, AMBER, True)
    slot((486, 344, 680, 468), '#e7b248', '#fffdf6')
    return image


if __name__ == '__main__':
    with Image.open(ROOT.parents[1] / 'resources/icon-macos.png') as icon:
        icon.save(ROOT / 'volume.icns', format='ICNS')
    with TemporaryDirectory() as workspace:
        frames = []
        for scale in (1, 2):
            path = Path(workspace) / f'guide-{scale}.tiff'
            render(scale).save(path, dpi=(72 * scale, 72 * scale), compression='tiff_lzw')
            frames.append(path)
        run(['tiffutil', '-cathidpicheck', *frames, '-out', ROOT / 'guide.tiff'], check=True)
