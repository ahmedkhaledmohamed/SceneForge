"""Deterministic, fictional portrait product-test asset (no customer images)."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from pathlib import Path

w, h = 720, 1280
im = Image.new("RGB", (w, h))
p = im.load()
for y in range(h):
    for x in range(w):
        light = max(0, 1 - ((x-240)**2/540**2 + (y-470)**2/880**2))
        p[x,y] = (int(43+90*light), int(30+66*light), int(24+38*light))
shadow = Image.new("RGBA", im.size)
d = ImageDraw.Draw(shadow)
d.ellipse((125, 930, 600, 1040), fill=(7, 5, 4, 190))
im = Image.alpha_composite(im.convert("RGBA"),shadow.filter(ImageFilter.GaussianBlur(22)))
d = ImageDraw.Draw(im)
d.rounded_rectangle((224, 365, 496, 964),radius=62,fill="#92501E",outline="#C28742",width=3)
d.rounded_rectangle((283, 276, 437, 400),radius=16,fill="#70401C",outline="#9B6332",width=3)
d.rounded_rectangle((274, 251, 446, 334),radius=11,fill="#25221F",outline="#605248",width=3)
for x in range(285, 441, 10):
    d.line((x,261,x,323),fill="#4B443B",width=2)
for x in range(237, 482):
    light=max(0,1-abs(x-278)/170)
    d.line((x,430,x,900), fill=(int(104+66*light),int(46+45*light),int(20+26*light),255),width=1)
d.rounded_rectangle((250, 568, 470, 793),radius=7,fill="#E2CCAA")
d.rectangle((250,568,470,592),fill="#B49A77")
for text,y,size in [("AMBER",638,36),("STUDIO",685,24),("FICTIONAL",748,15)]:
    try:
        font=ImageFont.truetype("DejaVuSans.ttf",size)
    except OSError:
        font=ImageFont.load_default(size=size)
    d.text((360,y),text,fill="#392A1C",font=font,anchor="mm")
im.convert("RGB").save(Path(__file__).with_name("fixture.jpg"),quality=90,optimize=True)
