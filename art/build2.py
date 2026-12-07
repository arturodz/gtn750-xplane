FONT="font-family=\"DejaVu Sans Condensed\""
def label(x,y,txt,size=17,fill=WH,weight='bold',anchor='middle'):
    return f'<text x="{x}" y="{y}" {FONT} font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}">{txt}</text>'
FDEF=('<defs><linearGradient id="tb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b86b3"/><stop offset="1" stop-color="#1d5b85"/></linearGradient>'
      '<filter id="ds" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="1.6" flood-color="#0a2233" flood-opacity="1"/></filter><linearGradient id="ts" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6f4fa"/><stop offset="1" stop-color="#bfe0ee"/></linearGradient></defs>')
INFO=f'<circle cx="50" cy="50" r="30" fill="{MG}" stroke="#3a0a35" stroke-width="2"/><circle cx="50" cy="34" r="5" fill="#fff"/><rect x="45" y="44" width="10" height="26" rx="3" fill="#fff"/>'
RWY=('<g transform="rotate(-35 50 50)"><rect x="8" y="40" width="84" height="20" fill="#9aa1a8" stroke="#3c4248" stroke-width="2"/>'
     '<path d="M16,50 H84" stroke="#fff" stroke-width="2.5" stroke-dasharray="7 5"/></g>')
NOTAM=('<path d="M50,14 L86,80 H14 Z" fill="#ffd21f" stroke="#6b5200" stroke-width="3" stroke-linejoin="round"/>'
       '<rect x="46" y="36" width="8" height="24" rx="3" fill="#222"/><circle cx="50" cy="69" r="4.5" fill="#222"/>')
left=[('Info',INFO),('Preview',ICONS['map']),('Procedures',ICONS['proc']),('Runways',RWY)]
right=[('Frequencies',TOWER),('WX Data',ICONS['weather']),('NOTAMs',NOTAM),('NRST VRPs',tri(50,54,30,OR,fill=False))]
TY=[5,101,197,294]
def frame(sel):
    o=[FDEF,'<rect width="600" height="380" fill="#0d131b"/>']
    tabs=[(2,i,n,ic) for i,(n,ic) in enumerate(left)]+[(497,i,n,ic) for i,(n,ic) in enumerate(right)]
    for k,(x,i,n,ic) in enumerate(tabs):
        on=(k==sel); y=TY[i]
        if on:
            # selected tab runs into the content frame
            w=112 if x<300 else 112; xx=x if x<300 else x-14
            o.append(f'<rect x="{xx}" y="{y}" width="{w}" height="82" rx="8" fill="url(#ts)"/>')
        else:
            o.append(f'<rect x="{x}" y="{y}" width="98" height="82" rx="8" fill="url(#tb)" stroke="#6fb0d6" stroke-width="1.5"/>')
        o.append(f'<g filter="url(#ds)">'+cell(x+19,y+4,60,50,ic)+'</g>' if on else cell(x+19,y+4,60,50,ic))
        o.append(label(x+49,y+74,n,16 if len(n)<10 else 15,'#10202b' if on else WH))
    o.append('<rect x="106" y="10" width="388" height="361" rx="10" fill="#000" stroke="#bfe0ee" stroke-width="4"/>')
    # reopen the border where the selected tab joins
    x,i=(2,sel) if sel<4 else (497,sel-4)
    y=TY[i]
    jx=104 if x<300 else 492
    o.append(f'<rect x="{jx}" y="{y+6}" width="4" height="70" fill="#e0f0f8"/>')
    return ''.join(o)
S['wpt-frames']=(600,1900,''.join(f'<svg x="0" y="{380*f}" width="600" height="380">{frame(f)}</svg>' for f in range(5)))

def key(cx,cy,d):
    return (f'<circle cx="{cx}" cy="{cy}" r="44" fill="url(#kg)" stroke="#6d8aa3" stroke-width="3"/>'
            f'<circle cx="{cx}" cy="{cy}" r="38" fill="none" stroke="#000" stroke-opacity=".5" stroke-width="2"/>'+label(cx,cy+15,d,42,'#eef3f7'))
def rbtn(x,y,w,h,txt,size=21):
    lines=txt.split('|'); o=f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="5" fill="url(#bg)" stroke="#7f95a8" stroke-width="2.5"/>'
    for j,l in enumerate(lines):
        o+=label(x+w/2,y+h/2+7+(j-(len(lines)-1)/2)*25 - (8 if y>400 else 0),l,size,'#e6edf3','normal')
    return o
XD=('<defs><radialGradient id="kg" cx=".45" cy=".35" r=".7"><stop offset="0" stop-color="#2a3c4c"/><stop offset="1" stop-color="#05080b"/></radialGradient>'
    '<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26313b"/><stop offset="1" stop-color="#080b0e"/></linearGradient></defs>')
x=[XD,'<rect width="704" height="574" fill="#000"/>','<rect x="3" y="3" width="698" height="566" rx="12" fill="#030507" stroke="#2b3138" stroke-width="3"/>',
   label(202,93,'XPDR',38,WH),'<rect x="298" y="52" width="180" height="50" fill="#5e6266"/>',
   rbtn(520,32,134,80,'Back|⌫',20), rbtn(520,141,134,80,'VFR',22)]
for r in range(2):
    for c in range(4):
        x.append(key(113.6+c*111.6, 182+r*111, str(r*4+c)))
x.append('<rect x="207" y="400" width="447" height="105" rx="8" fill="none" stroke="#7f8c98" stroke-width="2"/>')
x.append('<rect x="400" y="390" width="60" height="20" fill="#030507"/>'+label(430,407,'Mode',18,'#d7dee5','normal'))
for lx,t in ((215,'Standby'),(362.6,'On'),(509.7,'Altitude|Reporting')):
    x.append(rbtn(lx,418,137,80,t,20))
S['xpdr-face']=(704,574,''.join(x))
