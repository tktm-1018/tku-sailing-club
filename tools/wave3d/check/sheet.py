import json,base64,io,sys
from PIL import Image
sh=[Image.open(io.BytesIO(base64.b64decode(s))).convert('RGB') for s in json.load(open('/tmp/_shots.json'))]
cols=int(sys.argv[2]) if len(sys.argv)>2 else 3
w,h=sh[0].size; rows=(len(sh)+cols-1)//cols
S=Image.new('RGB',(cols*w,rows*h),(255,255,255))
for i,s in enumerate(sh): S.paste(s,((i%cols)*w,(i//cols)*h))
S.save(sys.argv[1]); print(S.size)
