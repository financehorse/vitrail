"""Contact sheet: python scripts/sheet.py out.png cols width a.png b.png ..."""
import sys
from PIL import Image
out, cols, width, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
ims = [Image.open(n).convert('RGB') for n in names]
ims = [i.resize((width, round(i.height * width / i.width)), Image.LANCZOS) for i in ims]
rows = [ims[i:i + cols] for i in range(0, len(ims), cols)]
sheet = Image.new('RGB', (cols * width, sum(max(i.height for i in r) for r in rows)))
y = 0
for r in rows:
    for x, i in enumerate(r): sheet.paste(i, (x * width, y))
    y += max(i.height for i in r)
sheet.save(out)
