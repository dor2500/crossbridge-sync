import os
import struct
from PIL import Image, ImageDraw, ImageFont

ASSETS_DIR = os.path.join(os.path.dirname(__file__), '..', 'assets')
os.makedirs(ASSETS_DIR, exist_ok=True)


def get_font(size: int, bold: bool = False):
    candidates = [
        'C:/Windows/Fonts/segoeuib.ttf' if bold else 'C:/Windows/Fonts/segoeui.ttf',
        'C:/Windows/Fonts/arialbd.ttf' if bold else 'C:/Windows/Fonts/arial.ttf',
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def draw_logo(size: int = 512) -> Image.Image:
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded dark background
    pad = int(size * 0.04)
    radius = int(size * 0.22)
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=radius,
        fill=(15, 23, 42, 255),
        outline=(56, 189, 248, 90),
        width=max(2, size // 64),
    )

    # Subtle inner glow ring
    cx, cy = size // 2, size // 2
    r_ring = int(size * 0.34)
    draw.ellipse(
        [cx - r_ring, cy - r_ring, cx + r_ring, cy + r_ring],
        outline=(56, 189, 248, 35),
        width=max(2, size // 48),
    )

    # Geometric bridge arch (two parallel cyan arcs + horizontal deck + nodes)
    w_line = max(4, size // 22)
    arch_box = [int(size * 0.20), int(size * 0.25), int(size * 0.80), int(size * 0.78)]
    draw.arc(arch_box, start=180, end=360, fill=(56, 189, 248, 255), width=w_line)

    # Bridge deck
    deck_y = int(size * 0.56)
    draw.line(
        [(int(size * 0.16), deck_y), (int(size * 0.84), deck_y)],
        fill=(224, 242, 254, 255),
        width=max(3, size // 28),
    )

    # Vertical suspension cables
    for frac in (0.35, 0.50, 0.65):
        x = int(size * frac)
        top_y = int(size * (0.28 if frac == 0.50 else 0.34))
        draw.line([(x, top_y), (x, deck_y)], fill=(56, 189, 248, 180), width=max(2, size // 64))

    # Endpoint nodes (left PC & right PC)
    node_r = int(size * 0.065)
    for nx in (int(size * 0.20), int(size * 0.80)):
        draw.ellipse(
            [nx - node_r, deck_y - node_r, nx + node_r, deck_y + node_r],
            fill=(15, 23, 42, 255),
            outline=(56, 189, 248, 255),
            width=max(3, size // 36),
        )

    return img


def save_icns(png_512_path: str, png_256_path: str, icns_path: str):
    with open(png_512_path, 'rb') as f:
        data_512 = f.read()
    with open(png_256_path, 'rb') as f:
        data_256 = f.read()

    chunk_512 = b'ic09' + struct.pack('>I', 8 + len(data_512)) + data_512
    chunk_256 = b'ic08' + struct.pack('>I', 8 + len(data_256)) + data_256
    total_len = 8 + len(chunk_512) + len(chunk_256)
    with open(icns_path, 'wb') as f:
        f.write(b'icns' + struct.pack('>I', total_len) + chunk_512 + chunk_256)


def draw_banner(logo: Image.Image) -> Image.Image:
    W, H = 1280, 640
    img = Image.new('RGBA', (W, H), (15, 23, 42, 255))
    draw = ImageDraw.Draw(img)

    # Subtle grid lines
    for x in range(0, W, 64):
        draw.line([(x, 0), (x, H)], fill=(30, 41, 59, 90), width=1)
    for y in range(0, H, 64):
        draw.line([(0, y), (W, y)], fill=(30, 41, 59, 90), width=1)

    # Top-right cyan glow
    draw.ellipse([780, -140, 1420, 500], fill=(56, 189, 248, 22))
    draw.ellipse([-120, 260, 420, 800], fill=(14, 165, 233, 18))

    # Paste logo
    logo_resized = logo.resize((220, 220), Image.Resampling.LANCZOS)
    img.paste(logo_resized, (110, 210), logo_resized)

    # Text
    font_title = get_font(68, bold=True)
    font_sub = get_font(28, bold=False)
    font_pill = get_font(20, bold=True)

    draw.text((380, 195), 'CrossBridge Sync', font=font_title, fill=(248, 250, 252, 255))
    draw.text(
        (382, 285),
        'Cross-Platform PC-to-PC File & App Migration Tool',
        font=font_sub,
        fill=(148, 163, 184, 255),
    )

    pills = ['LAN TCP + mDNS', 'USB Direct Link', 'SHA-256 Verified', 'Win / macOS / Linux']
    px = 382
    py = 360
    for label in pills:
        bbox = draw.textbbox((0, 0), label, font=font_pill)
        tw = bbox[2] - bbox[0]
        pw = tw + 32
        ph = 44
        draw.rounded_rectangle(
            [px, py, px + pw, py + ph],
            radius=22,
            fill=(30, 41, 59, 230),
            outline=(56, 189, 248, 160),
            width=2,
        )
        draw.text((px + 16, py + 10), label, font=font_pill, fill=(56, 189, 248, 255))
        px += pw + 14

    return img.convert('RGB')


def main():
    logo_512 = draw_logo(512)
    logo_path = os.path.join(ASSETS_DIR, 'logo.png')
    logo_512.save(logo_path, 'PNG')

    logo_256 = logo_512.resize((256, 256), Image.Resampling.LANCZOS)
    tmp_256 = os.path.join(ASSETS_DIR, '_tmp_256.png')
    logo_256.save(tmp_256, 'PNG')

    ico_path = os.path.join(ASSETS_DIR, 'icon.ico')
    logo_512.save(ico_path, format='ICO', sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])

    icns_path = os.path.join(ASSETS_DIR, 'icon.icns')
    save_icns(logo_path, tmp_256, icns_path)
    os.remove(tmp_256)

    banner = draw_banner(logo_512)
    banner.save(os.path.join(ASSETS_DIR, 'banner.png'), 'PNG')
    print('Generated logo.png, icon.ico, icon.icns, banner.png successfully.')


if __name__ == '__main__':
    main()
