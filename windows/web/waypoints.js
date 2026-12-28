// Nearest and Waypoint Info as the GTN draws them: a menu of waypoint types, the nearest lists, and the waypoint pages.
// Selecting a nearest row opens Waypoint Info; Direct-To is started from the bezel key (see index.html #dto).
const wptKinds={1:'Airport',11:'Intersection',3:'VOR',2:'NDB'};
// Menu tiles: [label, sprite cell, kind (0 = not available), x, y] in screen pixels, as the trainer lays them out.
const wptTiles={
  Nearest:[['Airport',0,1,93,24],['Intersection',1,11,243,24],['VOR',2,3,393,24],['VRP',3,0,18,169],['NDB',4,2,168,169],['User\nWaypoint',5,0,318,169],['Airspace',6,'A',468,169],['ARTCC',7,0,93,314],['FSS',8,0,243,314],['WX FREQ',9,0,393,314]],
  'Waypoint Info':[['Airport',0,1,93,44],['Intersection',1,11,243,44],['VOR',2,3,393,44],['VRP',3,0,168,179],['NDB',4,2,318,179],['User\nWaypoint',5,0,93,314],['Create\nWaypoint',10,0,243,314],['Import\nWaypoints',11,0,393,314]]};
const wptState={point:{},retry:{},kind:1,tab:'Info',rwy:0};   // point: the waypoint last viewed for each type
const wptKind=()=>Object.keys(wptKinds).find(k=>wptKinds[k]===page.split(' – ').pop())|0;
const titleCase=s=>(s||'').toLowerCase().replace(/(^|[\s\-/])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase());
const prettyName=s=>s&&s===s.toUpperCase()?titleCase(s):s||'';
const regionNames={MP:'Panama',MR:'Costa Rica',MM:'Mexico',MG:'Guatemala',MH:'Honduras',MN:'Nicaragua',MS:'El Salvador',MZ:'Belize',MK:'Jamaica',MU:'Cuba',MT:'Haiti',MD:'Dominican Republic',
  MY:'Bahamas',MW:'Cayman Islands',TJ:'Puerto Rico',SK:'Colombia',SV:'Venezuela',SE:'Ecuador',SP:'Peru',SC:'Chile',SA:'Argentina',SU:'Uruguay',SG:'Paraguay',SL:'Bolivia',SB:'Brazil',CY:'Canada',EG:'United Kingdom',LF:'France',ED:'Germany',LE:'Spain'};
const regionName=code=>regionNames[code]||(/^K\d|^P[AHFGWM]$/.test(code)?'United States':code||'');
// Name, navaid type and country of a /points row (navaid names read "DAVID VOR/DME MP", fixes "MP MPDA").
function wptDetail(r){
  const t=(r.name||'').split(' ');
  if(r.kind===1)return {name:prettyName(r.name),type:'',region:''};
  if(r.kind===11)return {name:'',type:'',region:regionName(t[0])};
  const region=t.pop(),m=t.join(' ').match(/^(.*?)\s+(VOR\/DME|VORTAC|VOR|TACAN|DME|NDB\/DME|NDB)$/);
  return {name:titleCase(m?m[1]:t.join(' ')),type:m?m[2].replace('/','-'):'',region:regionName(region)};
}
const wptBearing=(from,to)=>{const [t,d]=bearingDistance(from,to);return {brg:parseFloat(t),nm:parseFloat(d)};};
const nmText=nm=>nm<99.95?nm.toFixed(1):String(Math.round(nm));
const typed=(tag,cls,text,unit)=>mk(tag,cls,text,...(unit?[mk('small','',unit)]:[]));
const navStandby=khz=>operate(async()=>{await sendControl('nav1_standby_khz',khz);rememberFreq('nav1',khz);});
// apt.dat labels ("GND", "MALEK TWR") in the words the unit uses.
const freqName=label=>prettyName(label.replace(/\bGND\b/,'Ground').replace(/\bTWR\b/,'Tower').replace(/\bAPP\b/,'Approach').replace(/\bDEP\b/,'Departure').replace(/\bDEL\b/,'Delivery').replace(/\bCLNC\b/,'Clearance'));
const freqText=khz=>(khz/1000).toFixed(khz%10?3:2);

// One page-load cache for what the airport pages need; a result of undefined means still loading, null failed or found nothing.
const wptCache=new Map();
function wptGet(key,load){
  let e=wptCache.get(key);
  if(!e){e={};wptCache.set(key,e);
    const show=()=>{if(page.startsWith('Waypoint Info –'))render();};
    load().then(v=>e.v=v,()=>{e.v=null;setTimeout(()=>{wptCache.delete(key);show();},10000);}).then(show);  // a failure is tried again
  }
  return e.v;
}
// The waypoint to show for a type: the last one viewed, else the nearest one to the aircraft.
async function wptEnsure(kind){
  const pos=positionFix;
  if(wptState.point[kind]||wptState.loading===kind||!pos)return;
  // Nothing of this type nearby (or no answer): render() asks again, so wait before the next request.
  if(performance.now()<(wptState.retry[kind]||0))return;
  wptState.loading=kind;
  try{wptState.point[kind]=(await navGet('/points',{q:'',nearest:'1',kind,lat:pos.lat,lon:pos.lon}))[0]||null;}catch{}
  wptState.loading=0;
  if(!wptState.point[kind])wptState.retry[kind]=performance.now()+10000;
  if(page.startsWith('Waypoint Info –')&&wptKind()===kind)render();
}
function openWptInfo(kind,row){
  if(row)wptState.point[kind]=row;
  Object.assign(wptState,{kind,tab:'Info',rwy:0});previewZoom=1;
  go('Waypoint Info – '+wptKinds[kind]);
}
// Menu pages: tiles of the waypoint types; only the types this panel can look up are enabled.
function wptMenu(screen,name){
  screen.className='wpPage';
  for(const [label,icon,kind,x,y] of wptTiles[name]){
    const b=mk('button','wpTile',label);b.style.cssText='left:'+x+'px;top:'+y+'px;--w:'+icon;
    b.setAttribute('aria-label',label.replace('\n',' '));
    b.onclick=()=>name==='Nearest'?go('Nearest '+(wptKinds[kind]||label)):openWptInfo(kind);
    if(!kind)notAvailable(b,(name==='Nearest'?'Nearest ':'')+label.replace('\n',' '));
    screen.append(b);
  }
}

// ---- Nearest lists
let nearState;
const nearKey=r=>r.id+'/'+r.lat+'/'+r.lon;
function nearRow(kind,r){
  const key=mk('button','nearKey',null,mk('b','',r.id),mk('small','',wptDetail(r).name||wptDetail(r).region.toUpperCase()),wptIcon(r.kind));
  key.onclick=()=>openWptInfo(kind,r);
  const arrow=mk('i','dtoArrow','↑'),brg=mk('b','','---°'),dist=typed('span','ndist','--','NM');
  const row=mk('div','nearRow',null,key,mk('span','nbrg',null,arrow,brg),dist);
  if(kind===1)row.append(mk('span','nextra',null,mk('b','',r.appr||''),mk('b','',r.rwy||'',mk('small','',' FT'))));
  else if(kind===3){const f=mk('button','nfreq',formatMHz(r.freq,'nav1'));f.disabled=!freqOk(r.freq,'nav1');f.onclick=()=>navStandby(r.freq);row.append(f);}
  else if(kind===2)row.append(mk('span','nextra ndb',Number.isFinite(r.freq)?r.freq.toFixed(1):''));
  row.live={arrow,brg,dist};row._r=r;return row;
}
function updateNearRow(row,pos){
  const {brg,nm}=wptBearing(pos,row._r),{arrow,brg:text,dist}=row.live;
  row._r.nm=nm;arrow.style.transform='rotate('+(brg-pos.heading)+'deg)';text.textContent=magnetic(brg);
  dist.firstChild.nodeValue=nmText(nm);
}
// Rows are kept (not rebuilt) so the list never flickers; they only move when the order changes.
function paintNearest(){
  const s=nearState,pos=positionFix;if(!s?.list.isConnected||!pos)return;
  const rows=s.rows.map(r=>s.els.get(nearKey(r))),sorted=rows.slice();
  rows.forEach(e=>updateNearRow(e,pos));
  sorted.sort((a,b)=>a._r.nm-b._r.nm);
  if(sorted.some((e,i)=>e!==s.list.children[i])||s.list.children.length!==sorted.length){
    const top=s.list.scrollTop;s.list.replaceChildren(...sorted);s.list.scrollTop=top;
    if(!sorted.length)s.list.textContent='No matches within 200 NM';
  }
}
async function fetchNearest(){
  const s=nearState,pos=positionFix;if(!s||!pos||s.busy)return;
  s.busy=true;
  try{
    const found=await navGet('/points',{q:'',nearest:'1',kind:s.kind,lat:pos.lat,lon:pos.lon,info:s.kind===1?'1':'0'});
    if(s!==nearState)return;
    // An airport listed under both its local and its ICAO identifier is shown once, under the ICAO one.
    const best=new Map();
    for(const r of found){const k=r.kind===1?r.lat+','+r.lon:nearKey(r),o=best.get(k);if(!o||/\d/.test(o.id)&&!/\d/.test(r.id))best.set(k,r);}
    const rows=[...best.values()];
    s.at={lat:pos.lat,lon:pos.lon};s.rows=rows;
    const els=new Map();for(const r of rows){const k=nearKey(r);els.set(k,s.els.get(k)||nearRow(s.kind,r));}
    s.els=els;paintNearest();
  }catch{if(s===nearState&&!s.rows.length)s.list.textContent='Navigation database unavailable';}
  finally{s.busy=false;}
}
// Called with every position update: re-sorts and updates in place, and looks again once the aircraft has moved far enough.
function refreshNearest(p){
  if(airState?.list.isConnected&&Date.now()-airState.at>2000)fetchAirspaces();
  if(!nearState?.list.isConnected)return;
  if(!nearState.at||Math.abs(p.lat-nearState.at.lat)+Math.abs(p.lon-nearState.at.lon)>.015)fetchNearest();else paintNearest();
}
function nearestPage(screen,kind){
  screen.className='wpPage';
  const cols={1:['Airport','Bearing','Distance','APPR / RWY'],11:['Intersection','Bearing','Distance'],3:['VOR','Bearing','Distance','Frequency'],2:['NDB','Bearing','Distance','Frequency']}[kind];
  const list=mk('div','nearList dtoList'),box=mk('section','nearBox k'+kind,null,mk('div','nearHead',null,...cols.map(c=>mk('span','',c))),list);
  box.setAttribute('aria-label','Nearest '+wptKinds[kind]);screen.append(box);
  nearState={kind,list,rows:[],els:new Map(),at:null};
  if(positionFix)fetchNearest();else list.textContent='Waiting for aircraft position';
}

// ---- Nearest Airspace: the plugin reads the OpenAir files of the installed X-Plane and works out each status
// (Inside, Ahead, Within 2 NM, or Above / Below when only the altitude keeps the aircraft out), alerts first.
let airState;
function airspacePage(screen){
  screen.className='wpPage';
  const list=mk('div','nearList dtoList'),box=mk('section','nearBox kA',null,mk('div','nearHead',null,...['Airspace','Status','Altitude','Distance'].map(c=>mk('span','',c))),list);
  box.setAttribute('aria-label','Nearest Airspace');screen.append(box);
  airState={list,at:0,busy:false};
  if(positionFix)fetchAirspaces();else list.textContent='Waiting for aircraft position';
}
async function fetchAirspaces(){
  const s=airState,pos=positionFix;if(!s?.list.isConnected||!pos||s.busy)return;
  s.busy=true;s.at=Date.now();
  try{
    const gs=(aircraft?.senseGs||0)*1.943844,trk=Number.isFinite(aircraft?.trueTrack)?aircraft.trueTrack:pos.heading;
    const r=await navGet('/airspaces',{lat:pos.lat,lon:pos.lon,ft:pos.feet,trk:trk.toFixed(1),gs:gs.toFixed(0)});
    if(s===airState&&s.list.isConnected)paintAirspaces(s,r,pos);
  }catch{if(s===airState&&!s.list.querySelector('.nearRow'))s.list.textContent='Airspace data unavailable';}
  finally{s.busy=false;}
}
function airspaceRow(a,pos){
  const name=mk('div','airName',null,mk('b','',a.name),mk('small','',a.type+(a.freq?'  '+a.freq:'')));
  name.title=a.name+(a.station?' · '+a.station:'');
  const alt=mk('span','airAlt',null,mk('b','',a.ceiling),mk('b','',a.floor));alt.setAttribute('aria-label',a.floor+' to '+a.ceiling);
  const dist=mk('span','ndist',null);
  if(a.brg==null)dist.append(typed('b','',nmText(a.nm),'NM'));
  else{const arrow=mk('i','dtoArrow','↑');arrow.style.transform='rotate('+(a.brg-pos.heading)+'deg)';dist.append(arrow,typed('b','',nmText(a.nm),'NM'));}
  return mk('div','nearRow',null,name,mk('span','airStatus'+(a.alert?' alert':''),a.status.replace(/^Ahead /,'Ahead\n')),alt,dist);
}
function paintAirspaces(s,r,pos){
  const top=s.list.scrollTop;
  if(r.airspaces.length)s.list.replaceChildren(...r.airspaces.map(a=>airspaceRow(a,pos)));
  else s.list.replaceChildren(mk('p','',r.files?'No airspaces within 100 NM':'No airspace data. X-Plane 12 includes US airspaces; add OpenAir files for other countries to Custom Data/Airspaces.'));
  s.list.scrollTop=top;
}

// ---- Waypoint Info
const aptClass={1:'Public',16:'Seaplane Base',17:'Heliport'};
const surfaceName=c=>({3:'Turf',4:'Dirt',5:'Gravel',12:'Dry Lakebed',13:'Water',14:'Snow'}[c]||'Hard Surface');
const procOpen={
  Approach:async(code,id)=>{
    try{data=await getProcedure(code,id);approach=approachName(id);selection=data.faf?'Vectors':'';localStorage.setItem('practiceAirport',code);go('Procedures – Approach');}
    catch{el('feedback').textContent='Procedure unavailable';}
  },
  Departure:(code,name,point)=>openTerminalAt('SID',code,name,point),
  Arrival:(code,name,point)=>openTerminalAt('STAR',code,name,point)};
function openTerminalAt(family,airport,name,airportPoint){
  previewZoom=1;terminalForm={family,airport,airportPoint,name,rw:'',transition:'',options:null};
  editRevision=flightRoute?.revision;go(family==='SID'?'Departure':'Arrival');loadTerminal();
}
const wptTabs={left:['Info','Preview','Procedures','Runways'],right:['Frequencies','WX Data','NOTAMs','NRST VRPs']};
function airportTab(panel,p,d){
  const tab=wptState.tab;
  if(d===undefined)return panel.append(mk('p','wpNote','Loading…'));
  if(d===null||d.error)return panel.append(mk('p','wpNote','Airport data unavailable'));
  if(tab==='Info'){
    if(d.city||d.country)panel.append(mk('div','wpBlock',null,mk('small','','Location'),...[d.city,(d.country||'').toUpperCase()].filter(Boolean).map(t=>mk('b','',t))));
    if(Number.isFinite(d.elevation))panel.append(mk('div','wpBlock elev',null,mk('small','','Elevation'),mk('b','',d.elevation,mk('small','',' FT'))));
    const charts=mk('button','wpCharts','View Charts');charts.disabled=true;panel.append(charts);
  }else if(tab==='Preview'){
    const cv=mk('canvas','wpMap');cv.id='movingMap';cv.dataset.preview='true';cv.dataset.terminal='wpt';cv.dataset.tight='true';cv.setAttribute('aria-label','Airport preview map');panel.append(cv);
  }else if(tab==='Runways'){
    const runs=d.runways||[],r=runs[wptState.rwy%Math.max(1,runs.length)];
    const cv=mk('canvas','wpMap short');cv.id='movingMap';cv.dataset.preview='true';cv.dataset.terminal='wpt';cv.dataset.tight='true';cv.setAttribute('aria-label','Runway map');panel.append(cv);
    if(!r)return panel.append(mk('p','wpNote','No runway data'));
    const key=mk('button','wpRwyKey',null,mk('small','','Runway'),mk('b','',r.ids.join('/')));
    key.setAttribute('aria-label','Runway '+r.ids.join('/'));key.disabled=runs.length<2;key.onclick=()=>{wptState.rwy=(wptState.rwy+1)%runs.length;previewZoom=1;render();};
    panel.append(mk('div','wpRwy',null,key,mk('p','dims',null,mk('b','',r.length,mk('small','',' FT x ')),mk('b','',r.width,mk('small','',' FT'))),mk('p','surf',surfaceName(r.surface))));
  }else if(tab==='Procedures'){
    const sid=wptGet('SID:'+p.id,()=>navGet('/terminal',{airport:p.id,family:'SID'})),star=wptGet('STAR:'+p.id,()=>navGet('/terminal',{airport:p.id,family:'STAR'}));
    const list=mk('div','wpList dtoList');panel.append(list);
    const add=(kind,name,fn)=>{const b=mk('button','wpProc',null,mk('small','',kind),mk('b','',name));b.onclick=fn;list.append(b);};
    for(const id of d.approaches||[])add('Approach',approachName(id),()=>procOpen.Approach(p.id,id));
    for(const n of Object.keys(sid||{}))add('Departure',n,()=>procOpen.Departure(p.id,n,p));
    for(const n of Object.keys(star||{}))add('Arrival',n,()=>procOpen.Arrival(p.id,n,p));
    if(!list.children.length)list.append(mk('p','wpNote',sid===undefined||star===undefined?'Loading…':'No published procedures'));
  }else if(tab==='Frequencies'){
    const list=mk('div','wpList freqs dtoList');panel.append(list);
    for(const f of d.frequencies||[]){
      const val=mk('button','freqVal',freqText(f.khz));val.disabled=!paired||!aircraft||!freqOk(f.khz,'com1');val.onclick=()=>setComStandby(f,val);
      list.append(mk('div','freqPair',null,mk('div','freqInfo',null,mk('b','',freqName(f.label)),mk('small','','More Information...')),val));
    }
    if(!list.children.length)list.append(mk('p','wpNote','No frequencies listed for this airport.'));
  }
}
function wptInfoPage(screen,kind){
  const p=wptState.point[kind],airport=kind===1;
  screen.className='wpPage wpInfo k'+kind;wptEnsure(kind);
  const d=airport&&p?wptGet('apt:'+p.id,()=>getProcedure(p.id)):null,det=p?wptDetail(p):{name:'',type:'',region:''};
  const id=mk('button','wpId',null,mk('b','',p?.id||'_______'),p?wptIcon(kind):mk('i'),
    mk('span','cls',airport?aptClass[d?.aptType]||(d?'Public':''):det.type),mk('small','',airport?prettyName(d?.name||p?.name):det.name));
  id.setAttribute('aria-label','Waypoint Identifier');
  id.onclick=()=>{pointIntent={op:'wpinfo',kind};go('Find Waypoint');};
  const nav=mk('div','wpNav',null,mk('span','','DIS:'),typed('b','','---.-','NM'),mk('span','','BRG:'),mk('b','',null,mk('i','dtoArrow','↑'),mk('span','','---°')));
  nav.children[1].id='wpDis';nav.children[3].id='wpBrg';
  const pos=mk('div','wpPos',null,mk('b','',p?dm(p.lat,'NS',2):''),mk('b','',p?dm(p.lon,'EW',3):''));
  screen.append(id,nav,pos);
  if(airport){
    const frame=mk('div','wpFrame');frame.style.setProperty('--fr',['Info','Preview','Procedures','Runways','Frequencies'].indexOf(wptState.tab));screen.append(frame);
    for(const [side,names] of Object.entries(wptTabs))names.forEach((t,i)=>{
      const b=mk('button','wpTab '+side,null,mk('span','',t));b.style.top=[5,101,197,294][i]+86+'px';b.setAttribute('aria-label',t);
      b.setAttribute('aria-pressed',String(wptState.tab===t));b.disabled=!['Info','Preview','Procedures','Runways','Frequencies'].includes(t);
      b.onclick=()=>{wptState.tab=t;wptState.rwy=0;previewZoom=1;render();};screen.append(b);
    });
    const panel=mk('section','wpPanel');panel.setAttribute('aria-label',wptState.tab);screen.append(panel);
    if(p)airportTab(panel,p,d);
    if(['Preview','Runways'].includes(wptState.tab))zoomKeys(drawMap);
  }else{
    const where=mk('div','wpWhere',null,mk('small','','Location'),...[det.name,det.region.toUpperCase()].filter(Boolean).map(t=>mk('b','',t)));
    const near=mk('div','wpNear',null,mk('small','',kind===11?'Nearest VOR':'Nearest Airport'));
    screen.append(mk('hr','wpRule'),where,near);
    if(kind===3||kind===2){
      const f=Number.isFinite(p?.freq)?(kind===3?formatMHz(p.freq,'nav1'):p.freq.toFixed(1)):'';
      const k=mk(kind===3?'button':'div','wpFreq',null,mk('small','','Frequency'),mk('b','',f));
      if(kind===3){k.disabled=!f||!freqOk(p.freq,'nav1');k.setAttribute('aria-label','Frequency');k.onclick=()=>navStandby(p.freq);}
      screen.append(k);
    }
    const cv=mk('canvas','wpMap wide');cv.id='movingMap';cv.dataset.preview='true';cv.dataset.terminal='wpt';cv.dataset.tight='true';cv.setAttribute('aria-label','Waypoint map');screen.append(cv);
    zoomKeys(drawMap);
    if(p)wptNearest(near,p,kind===11?3:1);
  }
  refreshWptInfo();drawMap();
}
// "Nearest VOR / Airport" of an intersection, VOR or NDB: ident, symbol, distance and bearing.
function wptNearest(box,p,kind){
  const e=wptGet('near:'+kind+p.id+p.lat,()=>navGet('/points',{q:'',nearest:'1',kind,lat:p.lat,lon:p.lon}).then(f=>f.find(r=>r.id!==p.id||r.kind!==p.kind)||null));
  if(!e)return;
  const {brg,nm}=wptBearing(p,e);
  box.append(mk('b','',e.id),wptIcon(e.kind),mk('span','',null,typed('b','',nmText(nm),'NM'),mk('b','',magnetic(brg))));
}
// Live DIS and BRG from the aircraft to the waypoint on view.
function refreshWptInfo(){
  if(!page.startsWith('Waypoint Info –'))return;
  const kind=wptKind(),p=wptState.point[kind];
  if(!p){wptEnsure(kind);return;}
  const dis=document.getElementById('wpDis'),brg=document.getElementById('wpBrg'),pos=positionFix;
  if(!dis||!pos)return;
  const {brg:t,nm}=wptBearing(pos,p);
  dis.firstChild.nodeValue=nmText(nm);brg.lastChild.textContent=magnetic(t);brg.firstChild.style.transform='rotate('+(t-pos.heading)+'deg)';
}
// Airport and waypoint preview maps (drawMap, dataset.terminal === 'wpt'): the waypoint, or the airport's runways, fitted to the canvas.
function wptPreview(){
  const k=wptState.kind,p=wptState.point[k];
  if(!p)return previewFit('',{},[],[],null,1);
  if(k!==1)return previewFit(p.id,{[p.id]:[p.lat,p.lon]},[{pts:[[p.lat,p.lon]],color:'rgba(0,0,0,0)',width:1}],[],null,k===11?2:6);
  const d=wptCache.get('apt:'+p.id)?.v,ends=d?.runwayEnds||[];
  const used=wptState.tab==='Runways'?[ends[wptState.rwy%Math.max(1,ends.length)]].filter(Boolean):ends;
  const pts=used.flatMap(e=>[[e[0],e[1]],[e[2],e[3]]]);
  const fit=previewFit(p.id,{},pts.length?[{pts,color:'rgba(0,0,0,0)',width:1}]:[],[],[p.lat,p.lon],.3);
  fit.dx*=.7;fit.dy*=.7;   // the unit crops the runway's ends a little
  return fit;
}
function waypointPages(screen){
  if(page==='Nearest'||page==='Waypoint Info'){wptMenu(screen,page);return true;}
  if(page==='Nearest Airspace'){airspacePage(screen);return true;}
  const m=page.match(/^Nearest (Airport|Intersection|VOR|NDB)$/);
  if(m){nearestPage(screen,Object.keys(wptKinds).find(k=>wptKinds[k]===m[1])|0);return true;}
  if(page.startsWith('Waypoint Info – ')){wptInfoPage(screen,wptKind());return true;}
  return false;
}
// Title icons of these pages: a cell of the sprite in gtn.css.
{
  const t=document.getElementById('title'),cells=['Waypoint Info','Nearest Airport','Nearest Intersection','Nearest VOR','Nearest NDB','Waypoint Info – Airport','Waypoint Info – Intersection','Waypoint Info – VOR','Waypoint Info – NDB'];
  const mark=()=>{const i=cells.indexOf(t.textContent);if(i<0)delete t.dataset.wi;else{t.dataset.wi=i;t.style.setProperty('--wi',i);}};
  new MutationObserver(mark).observe(t,{childList:true,characterData:true,subtree:true});mark();
}
