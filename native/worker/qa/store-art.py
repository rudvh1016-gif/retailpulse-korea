"""Create Korean Play listing art from the existing KORETAIL icon, fonts and T2 model."""
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image, ImageChops, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[3]
dest = Path('store-media')
dest.mkdir(exist_ok=True)
icon = Image.open(root / 'assets-src/app-icons-20261007/render/koretail-flight-runway-1024.png').convert('RGBA')
base = Image.new('RGBA', icon.size, 'white')
base.alpha_composite(icon)
base.convert('RGB').save(dest / 'apple-icon-1024.png')
base.resize((512,512), Image.Resampling.LANCZOS).save(dest / 'play-icon-512.png')
banner = Image.new('RGB',(1024,500),'#deeffa')
model = Image.open(root / 'public/airport-models/v14/T2_day-900.webp').convert('RGBA')
model.thumbnail((460,330),Image.Resampling.LANCZOS)
white = Image.new('RGBA',model.size,'white')
white.alpha_composite(model)
art = ImageChops.multiply(white.convert('RGB'),Image.new('RGB',model.size,'#deeffa'))
banner.paste(art,(530,(500-art.height)//2))
draw = ImageDraw.Draw(banner)
with TemporaryDirectory() as tmp:
    for name, source in [('brand','public/fonts/koretail-sans-variable.woff2'),('body','public/worker-preview/fonts/PretendardVariable.woff2')]:
        font = TTFont(root / source)
        font.flavor = None
        font.save(Path(tmp) / (name + '.ttf'))
    def face(name, size, weight):
        result = ImageFont.truetype(str(Path(tmp) / (name + '.ttf')),size)
        axes = result.get_variation_axes()
        result.set_variation_by_axes([weight if axis['name'] == b'Weight' else axis['default'] for axis in axes])
        return result
    draw.text((68,75),'KORETAIL',font=face('brand',41,640),fill='#143143')
    draw.text((65,169),'인천공항',font=face('body',72,700),fill='#142f42')
    draw.text((65,257),'근무 브리핑',font=face('body',72,700),fill='#142f42')
banner.save(dest / 'play-feature-1024x500.png')
