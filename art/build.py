import json,math,sys
sys.path.insert(0,'.')
from icons import *

def cell(x,y,w,h,inner,vb='0 0 100 100'):
    return f'<svg x="{x}" y="{y}" width="{w}" height="{h}" viewBox="{vb}" preserveAspectRatio="xMidYMid meet" overflow="visible">{inner}</svg>'

S={}
# 1 home tiles
order=['map','traffic','terrain','weather','charts','flightplan','proc','nearest','wptinfo','services','utilities','system']
S['home-icons']=(1176,64,''.join(cell(98*i,0,98,64,ICONS[k]) for i,k in enumerate(order)))
# 2 softkeys
sko=['back','msg','menu','cdi','obs','in','out']
S['gtn-softkeys']=(427,44,''.join(cell(61*i,0,61,44,SK[k],'0 0 100 72') for i,k in enumerate(sko)))
# 3 direct-to tabs and softkey glyphs
tabs=[ICONS['wptinfo'],ICONS['flightplan'],airport(38,50,16)+plane(70,40,.9,-120)]
row1=''.join(cell(4+92*(2*i+j),1,84,26,t,'12 14 76 72') for i,t in enumerate(tabs) for j in (0,1))
X=f'<path d="M14,8 L34,28 M34,8 L14,28" stroke="{CY}" stroke-width="6" stroke-linecap="round"/>'
DTO=(f'<text x="4" y="27" fill="{CY}" font-family="DejaVu Sans Condensed" font-weight="bold" font-size="22">D</text>'
     f'<path d="M20,18 H40 M33,11 L41,18 L33,25" fill="none" stroke="{CY}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>')
RM=(f'<g opacity=".9">{DTO}</g><circle cx="24" cy="18" r="16" fill="none" stroke="#ff5a5a" stroke-width="3.5"/><path d="M13,29 L35,7" stroke="#ff5a5a" stroke-width="3.5"/>')
ENT=(f'<path d="M52,6 V24 H10 M18,16 L9,24 L18,32" fill="none" stroke="{CY}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>')
row2=(cell(0,44,48,40,X,'0 0 48 36')+cell(48,44,48,40,RM,'0 0 48 36')+cell(96,44,48,40,DTO,'0 0 48 36')+cell(144,44,60,40,ENT,'0 0 60 36'))
S['dto-icons']=(552,84,row1+row2)
# inline: utilities tiles 1180 x 58, cells 118 (icon at background-position -118k+2, 5)
uo=['vnav','trip','fuel','dalt','raim','timers','sched','check','logs','clean']
S['util-tiles']=(1180,58,''.join(cell(118*i,0,118,50,UT[k],'0 0 100 50') for i,k in enumerate(uo)))
S['find']=(60,40,cell(5,0,50,40,FIND))
# intercom: arrows and seats
def arrow_h():
    return ('<path d="M3,17 L22,3 V11 H138 V3 L157,17 L138,31 V23 H22 V31 Z" fill="url(#ag)" stroke="#33dff0" stroke-width="2.5" stroke-linejoin="round"/>')
def arrow_curve(mirror):
    d='M20,4 L36,24 H28 C28,80 40,120 76,140 L80,128 L96,160 L60,162 L68,150 C26,128 14,84 14,24 H4 Z'
    t='translate(106,0) scale(-1,1)' if mirror else ''
    return f'<path transform="{t}" d="{d}" fill="url(#ag)" stroke="#33dff0" stroke-width="2.5" stroke-linejoin="round"/>'
ag='<defs><linearGradient id="ag" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a7adb3"/><stop offset="1" stop-color="#4b5157"/></linearGradient></defs>'
S['intercom']=(420,170, ag+f'<svg x="0" y="0" width="160" height="34">{arrow_h()}</svg>'
               f'<svg x="170" y="0" width="100" height="166" viewBox="0 0 106 166" preserveAspectRatio="none">{arrow_curve(False)}</svg>'
               f'<svg x="290" y="0" width="106" height="166" viewBox="0 0 106 166">{arrow_curve(True)}</svg>'
               + cell(0,60,46,46,person(23,24,1,'#3b72c4'),'0 0 46 46')
               + cell(60,60,68,44,person(24,22,.95,'#7b4fc4')+person(46,26,.9,'#2fa64f'),'0 0 68 46'))
# title icons 42 x 24, vertical, 10 cells
def t(inner,vb='0 0 100 60'): return inner,vb
HOUSE=f'<path d="M20,32 L50,8 L80,32 M28,26 V54 H72 V26" fill="none" stroke="{WH}" stroke-width="6" stroke-linejoin="round"/><rect x="44" y="36" width="12" height="18" fill="{CY}"/>'
titles=[HOUSE,
 f'<path d="M10,52 L36,30 L58,36 L88,10" fill="none" stroke="{MG}" stroke-width="5"/>'+plane(70,26,.8,40),
 f'<path d="M40,58 V34 C40,12 78,12 78,28 C78,40 60,40 60,30" fill="none" stroke="{WH}" stroke-width="5"/>'+plane(24,24,.75,-20),
 f'<path d="M8,10 L58,46 H94" fill="none" stroke="{MG}" stroke-width="5"/><path d="M58,52 H94" stroke="{GR}" stroke-width="3"/>'+plane(30,26,.7,125),
 f'<path d="M6,52 H40 L92,14" fill="none" stroke="{CY}" stroke-width="5"/><path d="M6,58 H40" stroke="{GR}" stroke-width="3"/>'+plane(70,30,.7,55),
 f'<path d="M6,8 C40,8 50,34 92,40" fill="none" stroke="{OR}" stroke-width="5"/>'+plane(64,30,.7,105)+airport(88,46,9),
 ICONS['nearest'],
 f'<path d="M24,14 H70 A16,16 0 0 1 70,46 H30 A16,16 0 0 1 24,14 Z" fill="none" stroke="{WH}" stroke-width="5"/><path d="M24,14 H54" stroke="{MG}" stroke-width="6"/>',
 ICONS['utilities'], ICONS['system']]
vb=['0 0 100 60','0 0 100 60','0 0 100 60','0 0 100 60','0 0 100 60','0 0 100 60','0 0 100 100','0 0 100 60','0 0 100 100','0 0 100 100']
S['title-icons']=(42,240,''.join(cell(0,24*i,42,24,titles[i],vb[i]) for i in range(10)))
# waypoint tiles 1176 x 64 (12 cells of 98)
CYL=(f'<ellipse cx="50" cy="22" rx="30" ry="10" fill="none" stroke="{CY}" stroke-width="5"/><path d="M20,22 V70 A30,10 0 0 0 80,70 V22" fill="none" stroke="{CY}" stroke-width="5"/>'
     f'<path d="M24,46 A28,9 0 0 0 76,46" fill="none" stroke="{CY}" stroke-width="3" stroke-dasharray="5 4"/>')
TOWER=(f'<path d="M50,30 L36,88 M50,30 L64,88 M41,66 H59 M44,52 H56" stroke="{WH}" stroke-width="4" stroke-linecap="round"/>'
       f'<g fill="none" stroke="{CY}" stroke-width="3.5" stroke-linecap="round"><path d="M36,18 A18,18 0 0 0 36,42"/><path d="M64,18 A18,18 0 0 1 64,42"/><path d="M26,10 A30,30 0 0 0 26,50"/><path d="M74,10 A30,30 0 0 1 74,50"/></g><circle cx="50" cy="30" r="5" fill="{MG}"/>')
FSS=(f'<rect x="38" y="20" width="52" height="38" rx="3" fill="#1c2530" stroke="#c4ccd4" stroke-width="3"/><path d="M44,46 L56,34 L64,40 L84,26" fill="none" stroke="#4cd964" stroke-width="3"/><rect x="54" y="60" width="20" height="8" fill="#8d959e"/>'
     + person(22,52,1.3,'#3b72c4'))
VANE=(f'<path d="M50,90 V24" stroke="{WH}" stroke-width="4"/><path d="M24,36 H76" stroke="{WH}" stroke-width="3.5"/><path d="M76,36 L66,30 V42 Z" fill="{WH}"/><path d="M24,36 L16,28 H30 L36,36 L30,44 H16 Z" fill="{OR}"/>'
      f'<g fill="none" stroke="{CY}" stroke-width="3"><path d="M30,64 H70 M34,74 H66"/></g><text x="50" y="18" fill="{WH}" font-family="DejaVu Sans Condensed" font-weight="bold" font-size="14" text-anchor="middle">N</text>')
CREATE=(f'<rect x="20" y="30" width="40" height="40" fill="{OR}" stroke="#5b2c00" stroke-width="2"/>'
        f'<path d="M48,58 L84,22" stroke="#d6b26a" stroke-width="6" stroke-linecap="round"/><path d="M84,22 l3,-9 l3,9 l9,3 l-9,3 l-3,9 l-3,-9 l-9,-3 Z" fill="#fff36b"/>')
IMPORT=(f'<path d="M22,16 H56 L66,26 V84 H22 Z" fill="#2a2f35" stroke="#a7b0b9" stroke-width="3"/><path d="M28,16 V28 M36,16 V28 M44,16 V28 M52,16 V28" stroke="#e5bd45" stroke-width="4"/>'
        f'<path d="M52,58 H86 M76,48 L86,58 L76,68" fill="none" stroke="{CY}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>')
wt=[airport(50,50,22), tri(50,54,26), vor(50,50,24), tri(50,52,26,OR,fill=False), ndb(50,50,28),
    f'<rect x="28" y="28" width="44" height="44" fill="{OR}" stroke="#5b2c00" stroke-width="2"/>', CYL, TOWER, FSS, VANE, CREATE, IMPORT]
S['wpt-tiles']=(1176,64,''.join(cell(98*i,0,98,64,w) for i,w in enumerate(wt)))
wti=[airport(30,50,18)+vor(70,50,16), airport(50,50,20), tri(50,52,22), vor(50,50,20), ndb(50,50,24),
     airport(50,50,20), tri(50,52,22), vor(50,50,20), ndb(50,50,24)]
S['wpt-titles']=(396,24,''.join(cell(44*i,0,44,24,w) for i,w in enumerate(wti)))
exec(open('build2.py').read())
json.dump(S,open('sprites.json','w'))
print(list(S))
