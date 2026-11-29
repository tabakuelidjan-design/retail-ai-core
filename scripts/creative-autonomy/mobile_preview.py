"""Phone-size preview of a finished advertisement (local, 0 EUR, no network). Usage: python mobile_preview.py <in.png|jpg> <out.png> [width=390]"""
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]; width = int(sys.argv[3]) if len(sys.argv) > 3 else 390
im = Image.open(src).convert('RGB'); im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).save(dst)
print(dst)
