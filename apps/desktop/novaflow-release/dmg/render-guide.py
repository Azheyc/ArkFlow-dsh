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

    logo = Image.open(ROOT.parents[1] / 'resources/icon-macos.png').convert('RGBA')
    logo.thumbnail((35 * scale, 35 * scale), Image.Resampling.LANCZOS)
    image.paste(logo, (20 * scale, 9 * scale), logo)
    text(62, 26, 'NovaFlow', 19, bold=True)
    text(170, 27, 'macOS 安装与修复向导 · Setup Guide', 14, MUTED)
    rect((522, 12, 698, 39), 13, '#ffffff', '#c6d2e1')
    text(536, 26, '本机临时签名 · Ad Hoc', 12, MUTED, True)

    rect((20, 53, 700, 235), 17, '#ffffff', '#c7d3e1')
    rect((38, 66, 153, 92), 12, BLUE)
    text(47, 79, 'STEP 1 · 安装', 13, '#ffffff', True)
    text(166, 79, '将 NovaFlow 拖入右侧 Applications 文件夹', 16, bold=True)
    slot((70, 104, 274, 220), '#cbd6e4', '#f7f9fd')
    slot((446, 104, 650, 220), '#a8c7fa', '#eff5ff')
    rect((316, 132, 404, 161), 14, '#edf3ff', '#bad0fa')
    draw.line([(335*scale, 146*scale), (384*scale, 146*scale)], fill=BLUE, width=3*scale)
    draw.line([(375*scale, 138*scale), (384*scale, 146*scale), (375*scale, 154*scale)], fill=BLUE, width=3*scale)
    text(285, 182, '拖入安装 · Drag to Install', 11, BLUE, True)

    rect((20, 247, 700, 396), 17, '#fff9e9', '#efc55a')
    rect((38, 261, 207, 287), 12, '#c15d05')
    text(48, 274, 'STEP 2 · 损坏提示修复', 13, '#ffffff', True)
    text(220, 274, '遇到 macOS 拦截时使用', 13, AMBER, True)
    text(40, 311, '打开应用提示「已损坏，无法打开」？', 17, '#713b12', True)
    text(40, 336, 'If macOS says the app is damaged and cannot be opened:', 12, AMBER)
    rect((38, 351, 447, 382), 9, '#ffffff', '#f1d397')
    text(49, 366, '双击右侧修复工具 · Double-click to repair', 13, AMBER, True)
    text(410, 365, '→', 22, AMBER, True)
    slot((468, 260, 668, 386), '#e7b248', '#fffdf6')

    rect((20, 409, 700, 469), 12, '#fdfefe', '#d5dfea')
    rect((38, 427, 62, 451), 6, '#e6efff')
    text(47, 439, 'i', 15, BLUE, True)
    text(73, 430, '为什么会提示“已损坏”？', 13, bold=True)
    text(254, 430, '此版本使用临时签名，macOS 可能会拦截从网上下载的应用。', 12, MUTED)
    text(73, 452, '修复工具会验证已安装的 NovaFlow，按需修复签名并移除其下载隔离标记。', 12, MUTED)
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
