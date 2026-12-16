"""Write store graphics using the existing iOS icon and the current Android launcher art."""
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[3]
dest = Path('store-media')
dest.mkdir(exist_ok=True)
apple = Image.open(root / 'assets-src/kori/icon-1024.png').convert('RGBA')
base = Image.new('RGBA', apple.size, 'white')
base.alpha_composite(apple)
base.convert('RGB').save(dest / 'apple-icon-1024.png')

icon_path = root / 'native/worker/android/app/src/main/res/drawable-nodpi/koretail.png'
Image.open(icon_path).convert('RGBA').save(dest / 'play-icon-512.png')
banner = Image.new('RGB', (1024, 500), 'white')
icon = Image.open(icon_path).convert('RGBA').resize((440, 440), Image.Resampling.LANCZOS)
banner.paste(icon, (554, 30), icon)
draw = ImageDraw.Draw(banner)
with TemporaryDirectory() as tmp:
    for name, source in [('brand', 'public/fonts/koretail-sans-variable.woff2'),
                         ('body', 'public/worker-preview/fonts/PretendardVariable.woff2')]:
        font = TTFont(root / source)
        font.flavor = None
        font.save(Path(tmp) / (name + '.ttf'))

    def face(name, size, weight):
        result = ImageFont.truetype(str(Path(tmp) / (name + '.ttf')), size)
        result.set_variation_by_axes([weight if axis['name'] == b'Weight' else axis['default']
                                      for axis in result.get_variation_axes()])
        return result

    draw.text((61, 74), 'KORETAIL', font=face('brand', 39, 700), fill='#174b84')
    draw.text((57, 151), '인천공항', font=face('body', 85, 740), fill='#172c46')
    draw.text((57, 249), '한눈에', font=face('body', 85, 740), fill='#172c46')
banner.save(dest / 'play-feature-1024x500.png')
