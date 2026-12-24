# sheet.py OUT.png COLS a.png b.png ...   joins stills into one sheet, so a whole scene can be looked at in one go
import sys
from PIL import Image
out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).convert('RGB') for f in files]; w = max(i.size[0] for i in ims); h = max(i.size[1] for i in ims); rows = (len(ims) + cols - 1) // cols
o = Image.new('RGB', (w * cols, h * rows)); [o.paste(m, ((i % cols) * w, (i // cols) * h)) for i, m in enumerate(ims)]; o.save(out); print(out, o.size)
