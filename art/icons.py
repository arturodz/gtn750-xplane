# Original icon artwork for the GTN 750 Panel (MIT). Each icon is SVG in a 100 x 100 box.
CY='#3fd8f2'; MG='#ff3fe6'; OR='#ff9b2f'; WH='#f4f7fa'; GR='#9aa3ad'

def plane(x=50,y=50,s=1,rot=0,fill=WH,stroke='#20262c'):
    # top view light aircraft, nose up, about 40 x 36 at s=1
    p=("M0,-20 C2,-20 3,-17 3,-13 L3,-6 L20,-3 L20,1 L3,1 L2,11 L8,14 L8,17 L0,16 "
       "L-8,17 L-8,14 L-2,11 L-3,1 L-20,1 L-20,-3 L-3,-6 L-3,-13 C-3,-17 -2,-20 0,-20 Z")
    return f'<path transform="translate({x},{y}) rotate({rot}) scale({s})" d="{p}" fill="{fill}" stroke="{stroke}" stroke-width="{1.2/s}" stroke-linejoin="round"/>'

def airport(x,y,r=11,c=MG):
    return (f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}" stroke="#2a0d28" stroke-width="1"/>'
            f'<path d="M{x-r*.55},{y+r*.55} L{x+r*.55},{y-r*.55} M{x-r*.55},{y-r*.55} L{x+r*.55},{y+r*.55}" stroke="#2a0d28" stroke-width="{r*.28}" stroke-linecap="round"/>')

def vor(x,y,r=11,c=CY):
    import math
    pts=' '.join(f'{x+r*math.cos(math.radians(a)):.1f},{y+r*math.sin(math.radians(a)):.1f}' for a in range(0,360,60))
    return f'<polygon points="{pts}" fill="none" stroke="{c}" stroke-width="{r*.32}" stroke-linejoin="round"/><circle cx="{x}" cy="{y}" r="{r*.22}" fill="{c}"/>'

def ndb(x,y,r=11,c=MG):
    import math
    out=[f'<circle cx="{x}" cy="{y}" r="{r*.25}" fill="{c}"/>']
    for ring,n in ((.55,8),(.8,12),(1.0,16)):
        for k in range(n):
            a=math.radians(k*360/n+ring*40)
            out.append(f'<circle cx="{x+r*ring*math.cos(a):.1f}" cy="{y+r*ring*math.sin(a):.1f}" r="{r*.07:.2f}" fill="{c}"/>')
    return ''.join(out)

def tri(x,y,r=11,c=CY,fill=True,dash=False):
    d=f'M{x},{y-r} L{x+r*.95},{y+r*.7} L{x-r*.95},{y+r*.7} Z'
    if fill: return f'<path d="{d}" fill="{c}" stroke="#062a33" stroke-width="1" stroke-linejoin="round"/>'
    return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{r*.2}" stroke-dasharray="{r*.45} {r*.25}" stroke-linejoin="round"/><path d="M{x},{y-r*.35} L{x+r*.45},{y+r*.4} L{x-r*.45},{y+r*.4} Z" fill="{c}"/>'

GLOBE=('<defs><radialGradient id="sea" cx=".38" cy=".35" r=".75"><stop offset="0" stop-color="#5fb2ff"/><stop offset="1" stop-color="#1240a0"/></radialGradient>'
       '<clipPath id="gc"><circle cx="50" cy="50" r="38"/></clipPath></defs>'
       '<circle cx="50" cy="50" r="38" fill="url(#sea)"/>'
       '<g clip-path="url(#gc)" fill="#4cb94a" stroke="#2c7a2b" stroke-width="1">'
       '<path d="M22,22 C32,14 44,18 46,26 C48,34 40,36 42,44 C44,52 36,58 30,54 C24,50 26,42 20,38 C14,34 16,26 22,22 Z"/>'
       '<path d="M56,30 C64,24 78,28 82,38 C86,48 76,50 72,58 C68,66 70,76 60,80 C54,82 56,70 54,62 C52,54 60,50 56,44 C52,38 50,34 56,30 Z"/>'
       '<path d="M30,70 C36,66 44,70 42,78 C40,86 30,86 28,80 Z"/></g>'
       '<g fill="none" stroke="#e8f4ff" stroke-opacity=".55" stroke-width="1.2"><ellipse cx="50" cy="50" rx="16" ry="38"/><path d="M12,50 H88 M18,32 H82 M18,68 H82"/></g>'
       '<circle cx="50" cy="50" r="38" fill="none" stroke="#0b1f44" stroke-width="2"/>')

ICONS={}
ICONS['map']=GLOBE
ICONS['traffic']=(f'<path d="M30,26 L42,38 L30,50 L18,38 Z" fill="{WH}" stroke="#222" stroke-width="1.5"/>'
                  f'<path d="M50,24 L50,46 M43,31 L50,24 L57,31" fill="none" stroke="{WH}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
                  f'<text x="30" y="72" fill="{WH}" font-family="DejaVu Sans Condensed" font-weight="bold" font-size="17" text-anchor="middle">+12</text>'
                  f'<path d="M72,56 L82,66 L72,76 L62,66 Z" fill="none" stroke="{CY}" stroke-width="3.5"/>')
ICONS['terrain']=('<defs><linearGradient id="mt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8402c"/><stop offset=".38" stop-color="#e8402c"/>'
                  '<stop offset=".38" stop-color="#f2c12e"/><stop offset=".66" stop-color="#f2c12e"/><stop offset=".66" stop-color="#3f9b3c"/><stop offset="1" stop-color="#2d6e2b"/></linearGradient></defs>'
                  '<path d="M8,80 L40,22 L54,46 L64,34 L92,80 Z" fill="url(#mt)" stroke="#1b1b1b" stroke-width="2" stroke-linejoin="round"/>'
                  '<path d="M40,22 L46,46 L54,46" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/>')
CLOUD=('<path d="M24,62 C12,62 10,46 22,44 C22,32 38,28 44,36 C50,24 70,26 72,40 C86,40 88,62 74,62 Z" fill="url(#cl)" stroke="#5b636d" stroke-width="2"/>'
       '<defs><linearGradient id="cl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f4f6"/><stop offset="1" stop-color="#8c96a1"/></linearGradient></defs>')
ICONS['weather']=(CLOUD+'<path d="M56,58 L46,76 L55,76 L48,92 L68,70 L58,70 L64,58 Z" fill="#ffd21f" stroke="#8a6400" stroke-width="1.2"/>'
                  '<g stroke="#4fb4ff" stroke-width="4" stroke-linecap="round"><path d="M26,70 L22,80"/><path d="M36,70 L32,80"/><path d="M30,84 L27,91"/></g>')
ICONS['charts']=('<path d="M14,30 L38,22 L62,30 L86,22 L86,72 L62,80 L38,72 L14,80 Z" fill="#e9e3c8" stroke="#555" stroke-width="2" stroke-linejoin="round"/>'
                 '<path d="M38,22 V72 M62,30 V80" stroke="#b9b196" stroke-width="2"/>'
                 '<path d="M14,52 C26,44 30,62 44,54 C56,46 66,58 86,46 L86,72 L62,80 L38,72 L14,80 Z" fill="#9fd39a" opacity=".8"/>'
                 f'<path d="M22,66 L48,40 L76,34" fill="none" stroke="{MG}" stroke-width="3.5" stroke-linecap="round"/>'
                 f'<circle cx="48" cy="40" r="3.5" fill="{WH}" stroke="#333"/>')
ICONS['flightplan']=(f'<path d="M16,84 L40,58 L58,64 L84,24" fill="none" stroke="{MG}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
                     f'<circle cx="40" cy="58" r="5" fill="{CY}" stroke="#033" stroke-width="1"/><circle cx="58" cy="64" r="5" fill="{CY}" stroke="#033" stroke-width="1"/>'
                     + plane(70,40,.95,35))
ICONS['proc']=(f'<path d="M50,88 V54 C50,30 82,30 82,46 C82,58 62,58 62,46" fill="none" stroke="{WH}" stroke-width="4" stroke-linecap="round"/>'
               f'<path d="M50,88 L50,66" stroke="{MG}" stroke-width="4.5" stroke-linecap="round"/>' + plane(32,34,.95,-20))
ICONS['nearest']=(f'<circle cx="50" cy="50" r="36" fill="none" stroke="{CY}" stroke-width="2" stroke-dasharray="5 4"/>'
                  f'<circle cx="50" cy="50" r="22" fill="none" stroke="{CY}" stroke-width="2"/>' + airport(50,50,12) + plane(78,24,.7,-135))
ICONS['wptinfo']=airport(30,36,14)+vor(70,34,13)+ndb(50,72,16)
ICONS['services']=('<path d="M14,36 C14,26 22,22 28,28 L32,34 C34,38 30,42 28,44 C30,52 36,58 42,60 C44,58 48,54 52,56 L58,60 C64,66 58,74 48,74 C28,74 14,58 14,36 Z" fill="#3fa9ff" stroke="#0d3a66" stroke-width="2"/>'
                   '<path d="M50,16 H86 C90,16 92,18 92,22 V40 C92,44 90,46 86,46 H66 L56,54 L58,46 H50 C46,46 44,44 44,40 V22 C44,18 46,16 50,16 Z" fill="#e9f2fb" stroke="#556" stroke-width="2"/>'
                   '<g stroke="#5b6b7b" stroke-width="3" stroke-linecap="round"><path d="M52,25 H84 M52,32 H84 M52,39 H74"/></g>')
ICONS['utilities']=('<rect x="14" y="40" width="72" height="40" rx="5" fill="#b8742b" stroke="#4a2c0c" stroke-width="2"/>'
                    '<rect x="14" y="40" width="72" height="12" fill="#d89040" stroke="#4a2c0c" stroke-width="2"/>'
                    '<path d="M38,40 V30 C38,26 40,24 44,24 H56 C60,24 62,26 62,30 V40" fill="none" stroke="#5a5f66" stroke-width="5"/>'
                    '<rect x="44" y="48" width="12" height="9" rx="2" fill="#e6e8ea" stroke="#444"/>')
def gear(cx,cy,r,teeth=8,fill='#c9cfd6'):
    import math
    pts=[]
    for k in range(teeth*2):
        a=math.radians(k*180/teeth); rr=r if k%2==0 else r*.78
        for d in (-1,1):
            b=a+d*math.radians(90/teeth*.55)
            pts.append(f'{cx+rr*math.cos(b):.1f},{cy+rr*math.sin(b):.1f}')
    return f'<polygon points="{" ".join(pts)}" fill="{fill}" stroke="#3b4148" stroke-width="2" stroke-linejoin="round"/><circle cx="{cx}" cy="{cy}" r="{r*.32}" fill="#2b3036"/>'
ICONS['system']=(gear(38,42,26)+gear(70,66,16,fill='#9ea6af')+
                 '<rect x="62" y="20" width="26" height="16" rx="2" fill="#3cc04a" stroke="#174d1c" stroke-width="2"/><rect x="88" y="25" width="4" height="6" fill="#174d1c"/>')

# softkeys (wide 61 x 44 cells; drawn in 100 x 72)
SK={}
SK['back']=(f'<path d="M30,22 L14,36 L30,50 M14,36 H62 C76,36 84,44 84,56" fill="none" stroke="{CY}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>')
SK['msg']=('<rect x="18" y="16" width="64" height="44" rx="5" fill="#2f4c63" stroke="#9fc6e4" stroke-width="3"/>'
           '<path d="M20,20 L50,42 L80,20" fill="none" stroke="#9fc6e4" stroke-width="3"/>'
           f'<text x="50" y="56" fill="{WH}" font-family="DejaVu Sans Condensed" font-weight="bold" font-size="16" text-anchor="middle">MSG</text>')
SK['menu']=('<rect x="20" y="12" width="60" height="50" rx="4" fill="#26323d" stroke="#9fb0bf" stroke-width="3"/>'
            f'<g stroke="{CY}" stroke-width="5" stroke-linecap="round"><path d="M30,25 H70 M30,37 H70 M30,49 H70"/></g>')
SK['cdi']=(f'<circle cx="50" cy="36" r="26" fill="#11161b" stroke="#aab3bc" stroke-width="3"/>'
           f'<g fill="{WH}"><circle cx="32" cy="36" r="2.5"/><circle cx="41" cy="36" r="2.5"/><circle cx="59" cy="36" r="2.5"/><circle cx="68" cy="36" r="2.5"/></g>'
           f'<path d="M54,14 V58" stroke="{MG}" stroke-width="5" stroke-linecap="round"/><path d="M50,12 L44,22 H56 Z" fill="{CY}"/>')
SK['obs']=(f'<circle cx="50" cy="36" r="26" fill="none" stroke="{WH}" stroke-width="2.5" stroke-dasharray="2 3.2"/>'
           f'<path d="M50,14 V58" stroke="{MG}" stroke-width="4"/><path d="M50,8 L44,18 H56 Z" fill="{WH}"/>'
           f'<text x="50" y="42" fill="{CY}" font-family="DejaVu Sans Condensed" font-weight="bold" font-size="15" text-anchor="middle" stroke="#000" stroke-width=".6">OBS</text>')
def mag(sign):
    s=(f'<circle cx="42" cy="32" r="20" fill="#1e2a35" stroke="{WH}" stroke-width="5"/>'
       f'<path d="M57,47 L78,64" stroke="{WH}" stroke-width="9" stroke-linecap="round"/>'
       f'<path d="M32,32 H52" stroke="{CY}" stroke-width="6" stroke-linecap="round"/>')
    if sign=='+': s+=f'<path d="M42,22 V42" stroke="{CY}" stroke-width="6" stroke-linecap="round"/>'
    return s
SK['in']=mag('+'); SK['out']=mag('-')

# Utilities tiles (118 x 58 cells; drawn in 100 x 50)
UT={}
UT['vnav']=(f'<path d="M6,14 H40 L70,40 H94" fill="none" stroke="{CY}" stroke-width="3.5" stroke-linejoin="round"/>'
            f'<path d="M6,44 H94" stroke="{GR}" stroke-width="2"/>'+plane(30,14,.45,90)+f'<circle cx="70" cy="40" r="3.5" fill="{MG}"/>')
UT['trip']=(f'<path d="M14,40 L50,14 L86,40" fill="none" stroke="{GR}" stroke-width="2" stroke-dasharray="4 3"/>'
            f'<circle cx="14" cy="40" r="5" fill="{MG}"/><circle cx="86" cy="40" r="5" fill="{MG}"/>'
            f'<rect x="38" y="30" width="24" height="16" rx="2" fill="#f2e7c2" stroke="#6b5a2a" stroke-width="1.5"/><path d="M42,36 H58 M42,41 H54" stroke="#6b5a2a" stroke-width="1.5"/>')
UT['fuel']=(f'<rect x="34" y="8" width="32" height="38" rx="4" fill="#2f9a43" stroke="#123d1a" stroke-width="2"/>'
            f'<rect x="40" y="13" width="20" height="9" rx="1" fill="#d9f5de"/><path d="M66,16 L74,22 V38 C74,42 78,42 78,38 V20" fill="none" stroke="#c9ced3" stroke-width="2.5"/>'
            f'<rect x="30" y="44" width="40" height="4" fill="#5d646b"/>')
UT['dalt']=(f'<path d="M24,12 V46" stroke="#b9c0c7" stroke-width="2.5"/><path d="M24,12 L56,16 L56,28 L24,32 Z" fill="#ff8a2a" stroke="#7a3a00" stroke-width="1.5"/>'
            f'<path d="M36,14 V30 M46,15 V29" stroke="#fff" stroke-width="3"/>'
            f'<circle cx="74" cy="30" r="14" fill="#14191e" stroke="#d6dbe0" stroke-width="2"/><path d="M74,30 L82,22" stroke="{WH}" stroke-width="2.5" stroke-linecap="round"/>'
            f'<g stroke="#d6dbe0" stroke-width="1.5"><path d="M74,18 V21 M86,30 H83 M62,30 H65"/></g>')
UT['raim']=(f'<g transform="rotate(-30 50 26)"><rect x="42" y="16" width="16" height="20" rx="2" fill="#c9ced3" stroke="#40464c" stroke-width="1.5"/>'
            f'<rect x="16" y="20" width="24" height="12" fill="#3b6fd8" stroke="#1d3770" stroke-width="1.5"/><rect x="60" y="20" width="24" height="12" fill="#3b6fd8" stroke="#1d3770" stroke-width="1.5"/>'
            f'<path d="M22,20 V32 M28,20 V32 M34,20 V32 M66,20 V32 M72,20 V32 M78,20 V32" stroke="#9cc0ff" stroke-width="1"/></g>'
            f'<text x="86" y="48" fill="{CY}" font-family="DejaVu Sans Condensed" font-weight="bold" font-size="14" text-anchor="middle">?</text>')
UT['timers']=(f'<circle cx="50" cy="28" r="18" fill="#f5f7f9" stroke="#b8862b" stroke-width="4"/><rect x="46" y="4" width="8" height="6" rx="1" fill="#b8862b"/>'
              f'<path d="M50,28 V16 M50,28 L58,32" stroke="#222" stroke-width="2.5" stroke-linecap="round"/><path d="M50,12 A16,16 0 0 1 66,28 L50,28 Z" fill="#3fd8f2" opacity=".45"/>')
UT['sched']=(f'<rect x="32" y="8" width="36" height="38" rx="3" fill="#fbfbf7" stroke="#59606a" stroke-width="2"/><rect x="32" y="8" width="36" height="9" fill="#d9432f"/>'
             f'<g fill="#59606a"><rect x="38" y="22" width="6" height="5"/><rect x="47" y="22" width="6" height="5"/><rect x="56" y="22" width="6" height="5"/><rect x="38" y="31" width="6" height="5"/><rect x="47" y="31" width="6" height="5"/></g>'
             f'<path d="M58,34 L66,40 L58,46 Z" fill="{CY}"/>')
UT['check']=(f'<rect x="34" y="8" width="32" height="40" rx="3" fill="#c7a46b" stroke="#5e4720" stroke-width="2"/><rect x="38" y="13" width="24" height="32" fill="#fff"/>'
             f'<rect x="43" y="5" width="14" height="7" rx="2" fill="#a0a8b0" stroke="#444"/>'
             f'<path d="M41,21 L44,24 L49,18 M41,31 L44,34 L49,28" fill="none" stroke="#2aa143" stroke-width="2.2"/><path d="M52,22 H59 M52,32 H59 M42,41 H59" stroke="#777" stroke-width="2"/>')
UT['logs']=(f'<path d="M36,8 H60 L68,16 V46 H36 Z" fill="#eef1f4" stroke="#59606a" stroke-width="2"/><path d="M60,8 V16 H68" fill="none" stroke="#59606a" stroke-width="2"/>'
            f'<path d="M41,22 H63 M41,29 H63 M41,36 H58" stroke="#7d8790" stroke-width="2"/>'
            f'<rect x="62" y="30" width="16" height="18" rx="2" fill="#25292e" stroke="#9aa3ad" stroke-width="1.5"/><path d="M65,30 V35 M69,30 V35 M73,30 V35" stroke="#e0b84a" stroke-width="2"/>')
UT['clean']=(f'<rect x="30" y="6" width="40" height="42" rx="2" fill="#0a0c0f" stroke="#7f8790" stroke-width="2.5"/>'
             f'<g fill="#fff"><path d="M42,18 l2,5 l5,2 l-5,2 l-2,5 l-2,-5 l-5,-2 l5,-2 Z"/><path d="M58,32 l1.4,3.4 l3.4,1.4 l-3.4,1.4 l-1.4,3.4 l-1.4,-3.4 l-3.4,-1.4 l3.4,-1.4 Z"/></g>')

FIND=(f'<circle cx="40" cy="40" r="20" fill="none" stroke="{WH}" stroke-width="6"/>'
      f'<path d="M55,55 L76,74" stroke="{WH}" stroke-width="10" stroke-linecap="round"/>'
      f'<path d="M28,34 A13,13 0 0 1 40,27" fill="none" stroke="{CY}" stroke-width="3.5" stroke-linecap="round"/>')

def person(x,y,s,shirt):
    return (f'<g transform="translate({x},{y}) scale({s})"><path d="M-18,22 C-18,8 18,8 18,22 Z" fill="{shirt}" stroke="#111" stroke-width="1.5"/>'
            f'<circle cx="0" cy="-2" r="10" fill="#e9c9a6" stroke="#111" stroke-width="1.5"/>'
            f'<path d="M-12,-2 A12,12 0 0 1 12,-2" fill="none" stroke="#333" stroke-width="3"/><rect x="-14" y="-5" width="5" height="9" rx="2" fill="#333"/><rect x="9" y="-5" width="5" height="9" rx="2" fill="#333"/>'
            f'<path d="M-11,4 Q-8,10 -2,9" fill="none" stroke="#333" stroke-width="1.5"/></g>')
