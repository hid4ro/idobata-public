import json, sys, numpy as np, re
from PIL import Image
bad=[]; seen=0; worst=100; count=0
for row in json.load(open(sys.argv[1])):
    file=row['file']
    def read(s): return np.array(Image.open(file+s+'.png').convert('RGB'),dtype=float)
    a,b=read(''),read('-bg')
    d=np.max(np.abs(a-b),axis=2)>23
    def lum(i):
        f=i/255
        return np.where(f<=0.04045,f/12.92,((f+.055)/1.055)**2.4) @ [.2126,.7152,.0722]
    for r in row['runs']:
        x,y,X,Y=r['rect']
        bg=b[y:Y,x:X][d[y:Y,x:X]]
        if len(bg)<4: continue
        c=np.array([float(j) for j in re.findall(r'[\d.]+',r['fg'])])
        fg=c[:3]
        if len(c)==4: fg=fg*c[-1]+bg*(1-c[-1])
        v,w=lum(bg),lum(fg)
        value=((np.maximum(v,w)+.05)/(np.minimum(v,w)+.05)).min()
        if value<r['target']:bad.append((file.split('/')[-1],r['t'],round(value,2),r['fg']))
        count+=len(bg);seen+=1;worst=min(worst,value)
print('Rendered text runs',seen,'pixels',count,'minimum',round(worst,3),'failures',len(bad))
for item in bad[:20]:print(item)
assert seen>300 and not bad
