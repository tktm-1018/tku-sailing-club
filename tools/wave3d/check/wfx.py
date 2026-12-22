# after wfx.js or hstep.js: tiles the frames they left in /tmp/_wfx.json into one sheet, each labelled with its time
import json,base64,io
from PIL import Image, ImageDraw
d=json.load(open('/tmp/_wfx.json'))
sh=[Image.open(io.BytesIO(base64.b64decode(s))).convert('RGB') for s in d['shots']]
cols=d['cols']; w,h=sh[0].size; rows=(len(sh)+cols-1)//cols
S=Image.new('RGB',(cols*w,rows*h),(255,255,255)); dr=ImageDraw.Draw(S)
for i,s in enumerate(sh):
    x,y=(i%cols)*w,(i//cols)*h; S.paste(s,(x,y)); dr.rectangle([x,y,x+78,y+16],fill=(255,255,255)); dr.text((x+4,y+2),f"t={d['times'][i]:.3f}",fill=(200,0,0))
S.save(d['out']); print(S.size)
