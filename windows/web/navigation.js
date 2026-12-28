// The route revision comes from the native GPS and stays with the selected row.
let flightRoute, selectedLeg, editRevision, pointIntent, terminalForm;
let waypointScroll=0;
// Waypoint-type icon as the unit draws it (cyan): triangle for fixes, airport symbol, VOR hexagon, NDB ring. Styled in gtn.css (B4).
const wptIcon=kind=>{const i=document.createElement('i');i.className='wpt k'+(kind??11);i.setAttribute('aria-hidden','true');return i;};
const pointTypes={1:'Airport',2:'NDB',3:'VOR',11:'Intersection',28:'Coordinates'};
async function navGet(path,params={}) {
  const response=await fetch(path+'?'+new URLSearchParams(params));
  if(!response.ok)throw Error('Navigation data unavailable');
  return response.json();
}
async function updateRoute(){
  const next=await navGet('/route');
  const changed=next.revision!==flightRoute?.revision;
  flightRoute=next;return changed;
}
function startPoint(intent){
  pointIntent=intent;editRevision=intent.revision||flightRoute?.revision;
  go('Find Waypoint');
}
// `after` runs once the route edit has gone through; its error is shown after the page has moved on.
async function editRoute(change,revision=editRevision,after){
  await operate(async()=>{
    await sendControl('route',undefined,{revision,...change});
    await updateRoute();
    let late;try{await after?.();}catch(e){late=e;}
    historyStack=['Home'];page=change.op==='direct' || change.op==='to-leg'?'Map':'Active Flight Plan';render();
    if(late)throw late;
  });
}
const HOLD=/^H\d\d[A-Z]$/;
function bearingDistance(from,to){
  const rad=Math.PI/180,a=from.lat*rad,b=to.lat*rad,d=(to.lon-from.lon)*rad;
  const az=Math.atan2(Math.sin(d)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d));
  const h=Math.sin((b-a)/2)**2+Math.cos(a)*Math.cos(b)*Math.sin(d/2)**2;
  return [String(Math.round((az/rad+360)%360)%360).padStart(3,'0')+'°T',(6880.13*Math.asin(Math.sqrt(Math.min(1,h)))).toFixed(1)+' NM'];
}
const legRoles={A:'iaf',C:'iaf',D:'iaf',F:'faf',M:'map',H:'mahp'};
const magnetic=deg=>String(Math.round(((deg+(aircraft?.magVar??0))%360+360)%360)||360).padStart(3,'0')+'°';
function routeRows(screen,grid,button,note){
  const f=flightRoute.fields;
  const actions=document.createElement('div');actions.className='routeActions';
  const control=(name,fn)=>{const b=button(name,fn,paired);actions.append(b);};
  control('Origin · '+(f.ADEP||f.DEP||'Select'),()=>startPoint({op:'origin'}));
  control('Destination · '+(f.ADES||f.DES||'Select'),()=>startPoint({op:'destination'}));
  const end=flightRoute.enroute;
  control('Add Waypoint',()=>startPoint({op:'insert',index:end.length-Number(end.at(-1)?.via==='ADES')}));
  for(const family of ['SID','STAR'])if(f[family])control(family+' · '+f[family],()=>openTerminal(family));
  const list=document.createElement('ol');list.className='flightRows';screen.append(list,actions);
  const rows=flightRoute.legs;
  const heading=document.createElement('li');heading.className='routeColumns';
  for(const t of [[rows.find(r=>r.id)?.id,f.ADES||f.DES].filter(Boolean).join(' / ')||'Flight Plan','ALT','DTK','DIS']){
    const span=document.createElement('span');span.textContent=t;heading.append(span);
  }
  list.append(heading);
  let prev,lastSegment,used=new Set(),inHold=false;
  const procLegs=gpsPlan?legs(gpsPlan.transition,gpsPlan.nav):[];
  const sameFix=rows.filter(r=>r.id===aircraft?.gpsFix);
  for(const r of rows){
    if(r.segment!==lastSegment){
      const title=document.createElement('li');title.className='routeSection';
      if(r.segment===2){
        const b=document.createElement('button');b.textContent='Approach – '+f.ADES+'\n'+approachName(f.APP||'');
        b.onclick=()=>go('Procedures');title.append(b);
      }else title.textContent=[f.SID&&'Departure – '+f.SID,f.STAR&&'Arrival – '+f.STAR].filter(Boolean).join(' · ');
      if(title.textContent)list.append(title);
      prev=null;lastSegment=r.segment;
    }
    const isHold=r.segment===0&&HOLD.test(r.id);
    if(isHold&&inHold)continue;
    inHold=isHold;
    if(isHold){
      // The racetrack waypoints the server adds are shown as one row, as the unit does.
      const run=rows.filter(x=>x.segment===0&&HOLD.test(x.id)),item=document.createElement('li'),b=document.createElement('button');
      item.append(b);list.append(item);
      const active=run.some(x=>x.id===aircraft?.gpsFix);
      if(active)item.className='active';
      const name=document.createElement('span');name.textContent=(active?'→ ':'')+'Hold at '+(prev?.id||'waypoint');
      b.append(name,document.createElement('span'),document.createElement('span'),document.createElement('span'));
      b.setAttribute('aria-expanded',String(page==='Waypoint Options'&&!!selectedLeg?.hold));
      b.onclick=()=>{selectedLeg={...r,enroute:-1,hold:true};editRevision=flightRoute.revision;waypointScroll=el('screen').scrollTop;go('Waypoint Options');};
      prev=run.at(-1);continue;
    }
    const i=r.segment===0?end.findIndex((e,i)=>!used.has(i)&&e.id===r.id&&Math.abs(e.lat-r.lat)<.003&&Math.abs(e.lon-r.lon)<.003):-1;
    if(i>=0)used.add(i);
    const item=document.createElement('li'),b=document.createElement('button');item.append(b);list.append(item);
    const active=r.id===aircraft?.gpsFix && (sameFix.length===1 || (r.segment===2 && r.index===aircraft.legIndex));
    if(active)item.className='active';
    const procLeg=r.segment===2?procLegs[r.index]:null;
    const hold=procLeg?.type[0]==='H';
    let [trk,dis]=prev&&(!procLeg||['TF','DF','CF'].includes(procLeg.type))?bearingDistance(prev,r):['',''];
    if(trk)trk=magnetic(parseFloat(trk));
    if(hold){trk=magnetic(procLeg.course-(aircraft?.magVar??0));dis=procLeg.minutes?procLeg.minutes+' min':procLeg.nm?procLeg.nm+' NM':'';}
    const constraint=procLeg?.constraint||(r.alt?r.alt+' ft':'');
    const referenceOnly=procLeg?.fix===r.id && !!procLeg.constraint && r.alt===0;
    const name=document.createElement('span');name.textContent=(active?'→ ':'')+(r.id||'Unnamed leg');
    const role=hold?'hold':legRoles[procLeg?.role]||'';
    if(role){const tag=document.createElement('small');tag.textContent=role;name.append(tag);}
    const alt=document.createElement('span');
    if(constraint){
      const box=document.createElement('em');box.textContent=constraint.replace(/^[+-]/,'').replace(' ft','');
      box.className='altBox'+(constraint[0]==='+'?' above':constraint[0]==='-'?' below':constraint.includes('–')?'':' at');
      const unit=document.createElement('small');unit.textContent='FT';box.append(unit);alt.append(box);
      box.title=constraint;
    }
    const dtk=document.createElement('span'),dist=document.createElement('span');
    dtk.textContent=trk;dist.textContent=dis;
    if(active){dtk.id='activeDtk';dist.id='activeDis';}
    b.append(name,alt,dtk,dist);
    if(referenceOnly){
      const ref=document.createElement('small');ref.textContent='REF';alt.append(ref);
    }
    const selected=page==='Waypoint Options' && selectedLeg?.segment===r.segment && selectedLeg.index===r.index;
    b.setAttribute('aria-expanded',String(selected));
    b.onclick=()=>{
      selectedLeg={...r,enroute:i,referenceOnly};editRevision=flightRoute.revision;
      waypointScroll=el('screen').scrollTop;go('Waypoint Options');
    };
    prev=r;
  }
  if(!rows.length)note('Empty flight plan');
  refreshActiveRow();
  if(page==='Active Flight Plan')list.querySelector('.active')?.scrollIntoView({block:'center'});
}
// Live distance and desired track on the active row, as the unit shows them.
function refreshActiveRow(){
  const dis=document.getElementById('activeDis'),dtk=document.getElementById('activeDtk');
  if(!dis||!aircraft?.gpsFix)return;
  if(Number.isFinite(aircraft.distance))dis.textContent=aircraft.distance.toFixed(1)+' NM';
  if(Number.isFinite(aircraft.desiredTrack))dtk.textContent=String(Math.round(aircraft.desiredTrack)%360||360).padStart(3,'0')+'°';
}
// Choosing the procedure airport returns straight to the Departure/Arrival page.
function useAirport(r){
  terminalForm.airport=r.id;terminalForm.airportPoint=r;terminalForm.options=null;terminalForm.name='';terminalForm.rw='';terminalForm.transition='';
  page=terminalForm.family==='SID'?'Departure':'Arrival';historyStack=['Home','Procedures'];render();loadTerminal();
}
// The In/Out softkeys of preview pages (the unit shows them on Departure/Arrival, Approach and Hold) zoom the page's map.
function zoomKeys(redraw){
  el('softkeys').classList.add('zoomKeys');
  el('rangeIn').onclick=()=>zoomPreview(-1,redraw);el('rangeOut').onclick=()=>zoomPreview(1,redraw);
}
function openTerminal(family){
  previewZoom=1;
  const f=flightRoute?.fields||{};
  terminalForm={family,airport:f[family==='SID'?'ADEP':'ADES']||'',name:'',rw:'',transition:'',options:null};
  editRevision=flightRoute?.revision;
  go(family==='SID'?'Departure':'Arrival');
  loadTerminal();
}
async function loadTerminal(){
  const form=terminalForm;
  if(!form.airport)return;
  try{
    if(!form.airportPoint)navGet('/points',{q:form.airport,kind:1,nearest:'0',lat:positionFix?.lat??0,lon:positionFix?.lon??0}).then(found=>{
      const row=found.find(r=>r.id===form.airport);if(row&&!form.airportPoint){form.airportPoint=row;if(form===terminalForm)drawMap();}
    }).catch(()=>{});
    form.options=await navGet('/terminal',{airport:form.airport,family:form.family});
    if(form===terminalForm && ['Departure','Arrival'].includes(page))render();
  }catch{el('feedback').textContent='Procedure database unavailable';}
}
// GTN selection key (caption over a cyan value) and the list page that picks its value.
function fieldKey(button,caption,value,name,action,enabled=true){
  const b=button('',action,enabled);b.append(mk('small','',caption),mk('span','',value||'________'));b.classList.add('field');b.setAttribute('aria-label',name);return b;
}
let picker,numberEntry,airwayForm={names:[],name:'',exits:[],exit:'',status:''};
// Boxed list pop-up over the dimmed page it was opened from, as the unit draws Select Approach / Runway / Transition.
// items: [label, action, value?]; the item whose value (default: label) equals `current` is highlighted. Returns the box.
let underlaying=false;
function listPopup(screen,title,items,current){
  const real=page,prev=historyStack.at(-1);
  if(prev&&!underlaying){
    underlaying=true;page=prev;
    try{render();}finally{page=real;underlaying=false;}
    el('softkeys').classList.remove('zoomKeys');el('pageKey').hidden=el('pageKey2').hidden=true;
    const b=el('back');b.textContent='Back';delete b.dataset.glyph;b.removeAttribute('aria-label');
    for(const k of screen.children)k.inert=true;
  }
  screen.classList.add('listUnder','pickPage');if(!prev)el('title').hidden=true;
  const box=mk('section','pickBox'),list=mk('div','dtoList pickList');box.setAttribute('aria-label',title);
  for(const [label,fn,value] of items){const b=mk('button',(value??label)===current?'on':'',label);b.onclick=fn;list.append(b);}
  box.append(mk('h2','',title),list);screen.append(mk('div','listDim'),box);return box;
}
function pick(title,items,current,apply){picker={title,items,current,apply};go('Pick');}
function openAirway(){
  const a=airwayForm={names:[],name:'',exits:[],exit:'',status:'Loading airways…'};
  go('Load Airway');
  navGet('/airways',{index:selectedLeg.enroute}).then(async found=>{
    if(a!==airwayForm)return;
    a.names=found;a.status=found.length?'':'No published airways from '+selectedLeg.id;
    if(found.length)await chooseAirway(found[0]);else if(page==='Load Airway')render();
  }).catch(()=>{a.status='Airway database unavailable';if(page==='Load Airway')render();});
}
async function chooseAirway(name){
  const a=airwayForm;a.name=name;a.exit='';a.exits=[];a.status='';
  try{
    const found=await navGet('/airways',{index:selectedLeg.enroute,airway:name});
    if(a!==airwayForm||a.name!==name)return;
    a.exits=found;a.exit=found[0]||'';
  }catch{a.status='Airway unavailable';}
  if(a===airwayForm&&page==='Load Airway')render();
}
function navigationPage(screen,grid,button,note){
  const enabled=typeof paired!=='undefined'&&paired&&!!flightRoute;
  if(page==='Active Flight Plan' && coupled && flightRoute && (!aircraft?.procedure || aircraft.procedure===flightRoute.fields.APP)){
    routeRows(screen,grid,button,note);
    return true;
  }
  if(page==='Waypoint Options'){
    el('title').textContent='Active Flight Plan';
    screen.className='waypointLayout';
    const list=document.createElement('section'),sidebar=document.createElement('section');
    sidebar.className='waypointSidebar';sidebar.setAttribute('aria-label','Waypoint Options');
    screen.append(list,sidebar);
    routeRows(list,grid,button,note);
    list.scrollTop=waypointScroll;list.inert=true;
    const r=selectedLeg,i=r.enroute,rows=flightRoute.enroute;
    const title=document.createElement('h2');title.textContent='Waypoint Options';
    sidebar.append(title,grid);
    note=text=>{const p=document.createElement('p');p.textContent=text;sidebar.append(p);};
    if(editRevision!==flightRoute.revision){note('Flight plan changed. Select a waypoint again.');return true;}
    if(r.hold){button('Remove Hold',()=>editRoute({op:'remove-hold'}),enabled);note('Racetrack waypoints from Load Hold.');return true;}
    if(r.referenceOnly)note('Published altitude only. To use it for VNAV, designate the altitude in the aircraft GPS flight plan.');
    const act=(op,extra={})=>editRoute({op,index:r.index,segment:r.segment,...extra});
    button('Activate Leg',()=>act('leg'),enabled&&r.index>0);

    const fixed=j=>!rows[j]||['ADEP','ADES'].includes(rows[j].via)||(j===0 && flightRoute.fields.DEP===rows[j].id);
    button('Insert Before',()=>startPoint({op:'insert',index:i,revision:editRevision}),enabled&&i>=0&&rows[i].via!=='ADEP');
    button('Insert After',()=>startPoint({op:'insert',index:i+1,revision:editRevision}),enabled&&i>=0&&rows[i].via!=='ADES');
    button('Move Up',()=>editRoute({op:'move',index:i,step:-1}),enabled&&!fixed(i)&&!fixed(i-1));
    button('Move Down',()=>editRoute({op:'move',index:i,step:1}),enabled&&!fixed(i)&&!fixed(i+1));
    button('Along Track',()=>go('Along Track'),enabled&&i>=0&&rows.length>1);
    button('Load Airway',openAirway,enabled&&i>=0&&rows[i].via!=='ADES');
    button('Direct-To',()=>act('to-leg'),enabled);
    button('Hold at Waypoint',()=>openHold(rows[i]),enabled&&i>=0&&rows[i].via!=='ADES');
    button('Remove',()=>editRoute({op:'remove',index:i}),enabled&&!fixed(i));
    if(i<0)note('Published procedure leg');
    else if(!fixed(i)&&fixed(i-1)&&fixed(i+1))note('Insert another enroute waypoint to change their order.');
    return true;
  }
  if(page==='Along Track'){
    const input=document.createElement('input');input.value='-';input.setAttribute('aria-label','Along-track offset NM');
    const before=mk('button','',"Before"),after=mk('button','',"After"),mode=mk('fieldset','mode',null,mk('legend','',"Mode"),before,after);
    const sign=()=>{before.setAttribute('aria-pressed',String(input.value.startsWith('-')));after.setAttribute('aria-pressed',String(!input.value.startsWith('-')));};
    const set=f=>{input.value=f(input.value);input.dispatchEvent(new Event('input'));};
    before.onclick=()=>set(v=>v.startsWith('-')?v:'-'+v);after.onclick=()=>set(v=>v.replace(/^-/,''));
    input.addEventListener('input',sign);sign();
    keypad(screen,input,{title:'Along Track Offset',numeric:true,hint:selectedLeg.id,unit:'NM',format:v=>v==='-'?'- 0':v.replace('-','- '),extra:mode,ok:v=>enabled&&v.trim()!==''&&Number.isFinite(Number(v)),
      enter:()=>editRoute({op:'along',index:selectedLeg.enroute,nm:Number(input.value)})});
    return true;
  }
  if(page==='Load Airway'){
    const a=airwayForm;
    fieldKey(button,'Airway',a.name,'Airway',()=>pick('Select Airway',a.names.map(k=>[k,k]),a.name,v=>chooseAirway(v)),a.names.length>0);
    fieldKey(button,'Exit Waypoint',a.exit.replaceAll(':',' · '),'Exit waypoint',()=>pick('Select Exit Waypoint – '+a.name,a.exits.map(k=>[k,k.replaceAll(':',' · ')]),a.exit,v=>a.exit=v),a.exits.length>0);
    button('Load Airway',()=>editRoute({op:'airway',index:selectedLeg.enroute,airway:a.name,exit:a.exit}),enabled&&!!a.name&&!!a.exit);
    if(a.status)note(a.status);
    return true;
  }
  if(page==='Direct-To')return directToPage(screen,enabled);
  if(waypointPages(screen))return true;
  if(page==='Find Waypoint'){
    const intent=pointIntent,airportOnly=['origin','destination','terminal'].includes(intent.op)||intent.op==='wpinfo'&&intent.kind===1;
    const input=document.createElement('input');input.placeholder=airportOnly?'Airport identifier or name':'Identifier, name or latitude, longitude';input.setAttribute('aria-label',input.placeholder);
    const suggest=keypad(screen,input,{title:airportOnly?'Airport Identifier':'Waypoint Identifier',symbols:!airportOnly});
    // Origin, destination and insert apply the chosen waypoint at once; Waypoint Info shows it; Direct-To takes it as its waypoint.
    const pick=row=>{
      if(intent.op==='terminal'){useAirport(row);return;}
      if(intent.op==='dto'){directTo={tab:'Waypoint',point:row};page=historyStack.pop()||'Home';render();return;}
      if(intent.op==='wpinfo'){wptState.point[intent.kind]=row;wptState.tab='Info';wptState.rwy=0;previewZoom=1;page=historyStack.pop()||'Home';render();return;}
      editRoute({...intent,point:row},intent.revision||editRevision);
    };
    const results=document.createElement('div');results.className='navResults';screen.append(results);
    let generation=0,timer;
    async function search(){
      const token=++generation,q=input.value.trim();
      results.replaceChildren();
      if(!q){suggest?.();return;}
      const pos=positionFix;
      try{
        const coord=!airportOnly&&intent.op!=='wpinfo'&&q.match(/^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/);
        let found;
        if(coord){
          const lat=Number(coord[1]),lon=Number(coord[2]);
          found=Math.abs(lat)<=90&&Math.abs(lon)<=180?[{id:'USER'+Math.abs(Math.round(lat*997+lon*883)).toString(36).toUpperCase(),kind:28,lat,lon,name:'User coordinates'}]:[];
        }else found=await navGet('/points',{q,nearest:'0',kind:intent.op==='wpinfo'?intent.kind:airportOnly?1:0,lat:pos?.lat??0,lon:pos?.lon??0});
        if(token!==generation||!results.isConnected)return;
        if(!found.length)results.textContent='No matches';
        suggest?.(found[0]?.id,found[0]?.name||found[0]&&pointTypes[found[0].kind],found[0]&&(()=>pick(found[0])),found[0]?.kind);
        for(const row of found){
          const btn=document.createElement('button');
          const [brg,dist]=pos?bearingDistance(pos,row):['',''];
          for(const [text,cls] of [[row.id,'ident'],[brg&&magnetic(parseFloat(brg)),'brg'],[dist,'dist'],[[pointTypes[row.kind],row.name].filter(Boolean).join(' · '),'name']]){
            const s=document.createElement('span');s.textContent=text;s.className=cls;btn.append(s);
          }
          btn.onclick=()=>pick(row);results.append(btn);
        }
      }catch{if(token===generation){results.textContent='Navigation database unavailable';suggest?.();}}
    }
    input.oninput=()=>{generation++;clearTimeout(timer);timer=setTimeout(search,130);};
    input.focus({preventScroll:true});
    return true;
  }
  if(page==='Departure'||page==='Arrival'){
    el('title').textContent='PROC – '+page;
    const t=terminalForm,up=t.family==='SID',kindName=page;
    screen.className='approachPage';cancelKey();
    const preview=mk('div','preview'),seqBox=mk('section',''),list=mk('ol'),map=mk('canvas');
    map.id='movingMap';map.dataset.preview='true';map.dataset.terminal='true';map.width=420;map.height=285;map.setAttribute('aria-label',kindName+' preview map');
    seqBox.append(mk('h2','','Sequence'),list);preview.append(seqBox,map);screen.prepend(preview);
    zoomKeys(drawMap);
    const options=t.options||{},names=Object.keys(options),proc=options[t.name];
    const none=!!t.options&&!names.length;
    const runways=proc?Object.keys(proc.runways):[];
    if(proc&&!t.rw&&runways.length===1)t.rw=runways[0];
    const trans=proc?Object.keys(proc.transitions):[];
    fieldKey(button,'Airport',t.airport,'Airport · '+(t.airport||'Select'),()=>startPoint({op:'terminal'}));
    fieldKey(button,kindName,none?'None Available':t.name,kindName,()=>pick('Select '+kindName+' – '+t.airport,names.map(k=>[k,k]),t.name,v=>{t.name=v;t.rw='';t.transition='';}),names.length>0);
    fieldKey(button,'Runway',proc?t.rw:none?'None Available':'',  'Runway',()=>pick('Select Runway – '+t.airport+' '+t.name,runways.map(k=>[k,k]),t.rw,v=>t.rw=v),!!proc&&runways.length>0);
    fieldKey(button,'Transition',proc?(t.transition||(trans.length?'None':'None Available')):none?'None Available':'','Transition',()=>pick('Select Transition – '+t.airport+' '+t.name,[['','None'],...trans.map(k=>[k,k])],t.transition,v=>t.transition=v),!!proc&&trans.length>0);
    const rw=proc?.runways[t.rw]||[],tr=proc?.transitions[t.transition]||[];
    if(proc){
      const seq=up?[...rw,...proc.common,...tr]:[...tr,...proc.common,...rw];
      const unnamed={CA:'Course to altitude',VA:'Heading to altitude',VI:'Heading to intercept',CI:'Course to intercept',VM:'Heading to manual termination'};
      for(const l of seq)list.append(mk('li','',null,mk('span','',l.id||unnamed[l.type]||l.type)));
    }
    const previous=flightRoute?.fields[up?'ADEP':'ADES'];
    button('Load '+kindName,()=>editRoute({op:t.family,procedure:t.name,runway:t.rw,transition:t.transition,airportPoint:t.airportPoint}),enabled&&!!proc&&!!t.rw);
    if(flightRoute?.fields[t.family])button('Remove '+kindName,()=>editRoute({op:'remove-'+t.family}),enabled);
    if(!t.airport)note('Select the procedure airport');
    else if(!t.options)note('Loading procedures…');
    else if(none)note('No published '+kindName.toLowerCase()+'s in this cycle');
    else if(proc&&previous!==t.airport)note('Load sets '+t.airport+' as '+(up?'origin':'destination')+' and replaces procedures at that endpoint.');
    drawMap();
    return true;
  }
  if(page==='Pick'){
    const p=picker;
    const box=listPopup(screen,p.title,p.items.map(([v,label])=>[label,()=>{p.apply(v);page=historyStack.pop()||'Home';render();},v]),p.current);
    requestAnimationFrame(()=>{box.querySelector('.on')?.scrollIntoView({block:'nearest'});updatePager();});
    return true;
  }
  if(page==='Number Entry'){
    const e=numberEntry,input=document.createElement('input');input.setAttribute('aria-label',e.title);
    keypad(screen,input,{title:e.title,numeric:true,dot:e.dot,hint:e.hint,unit:e.unit,format:e.format,max:e.max,ok:e.ok,
      enter:()=>{e.apply(input.value);page=historyStack.pop()||'Home';render();}});
    return true;
  }
  if(page==='Hold At Waypoint')return holdPage(screen,enabled);
  if(page==='Terrain'){
    const cv=document.createElement('canvas');cv.id='terrainView';screen.append(cv);
    note('North up · 20 NM radius · peak terrain per cell');
    note('Red ≤ 100 ft below aircraft · Yellow ≤ 1,000 ft below · Green > 1,000 ft below · Gray = no scenery data');
    drawTerrain();return true;
  }
  return false;
}
const terrainCache=new Map();
async function drawTerrain(){
  const cv=el('terrainView'),pos=positionFix;if(!cv||!pos)return;
  const stamp=Symbol();cv.stamp=stamp;
  const rad=20/60,cos=Math.max(.03,Math.cos(pos.lat*Math.PI/180));
  const width=cv.width=440,height=cv.height=265,scale=height/(2*rad),east=width/(2*scale*cos);
  const ctx=cv.getContext('2d');ctx.fillStyle='#52545a';ctx.fillRect(0,0,width,height);
  const tasks=[];
  for(let a=Math.max(-90,Math.floor(pos.lat-rad));a<=Math.min(89,Math.floor(pos.lat+rad));a++)
    for(let b=Math.floor(pos.lon-east);b<=Math.floor(pos.lon+east);b++){
      const lon=((b+180)%360+360)%360-180,key=a+','+lon;
      if(!terrainCache.has(key)){
        if(terrainCache.size>64)terrainCache.delete(terrainCache.keys().next().value);
        terrainCache.set(key,navGet('/elevation',{lat:a,lon}).catch(()=>{terrainCache.delete(key);return null;}));
      }
      tasks.push(terrainCache.get(key).then(tile=>{
        if(!tile||cv.stamp!==stamp)return;
        for(let y=0;y<64;y++)for(let x=0;x<64;x++){
          const m=tile[y][x];if(m===null)continue;
          const gap=pos.feet-m/0.3048;
          ctx.fillStyle=gap<=100?'#d53b3b':gap<=1000?'#e8b635':gap<=2000?'#327048':'#173d30';
          ctx.fillRect(width/2+(b+x/64-pos.lon)*scale*cos,height/2-(a+(y+1)/64-pos.lat)*scale,scale*cos/64+1,scale/64+1);
        }
      }));
    }
  await Promise.all(tasks);if(cv.stamp!==stamp)return;
  ctx.save();ctx.translate(width/2,height/2);ctx.rotate(pos.heading*Math.PI/180);ctx.fillStyle='#fff';ctx.beginPath();ctx.moveTo(0,-9);ctx.lineTo(6,7);ctx.lineTo(0,4);ctx.lineTo(-6,7);ctx.fill();ctx.restore();
  ctx.fillStyle='#fff';ctx.fillText('N ↑   '+Math.round(pos.feet)+' ft MSL',8,15);
}

// Element helper: mk(tag, class, text, ...children).
function mk(tag,cls,text,...kids){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;n.append(...kids);return n;}
// GTN keypad. Its keys edit a real <input inputmode="none"> and fire `input`, so the page's own handlers, a hardware
// keyboard and fill() all work the same. Typed with the keys, the results stay behind the keypad (FastFind shows the
// first match, Enter takes it, Find lists them all); typed any other way, the list opens at once.
// o: {title, numeric, symbols, dot, hint, extra, unit, format(value), max, ok(value), enter()}; unit/format only change how the typed text is shown. Returns suggest(id, name, action) for FastFind.
function keypad(screen,input,o){
  const pad=mk('section','pad'+(o.numeric?' num':'')),keys=mk('div','keys'),hint=mk('p','hint',o.hint||'');
  const shown=mk('span','shown');
  let typed=false,act=o.enter,timer;
  input.inputMode='none';input.autocomplete='off';input.placeholder='_______';
  const key=(text,fn,cls)=>{const b=mk('button',cls,text);b.type='button';b.onmousedown=e=>e.preventDefault();b.onclick=fn;return b;};
  const enter=pageKey('Enter',()=>act?.(),false,'↵');
  const refresh=()=>{enter.disabled=!act||!!o.ok&&!o.ok(input.value);};
  const show=on=>{screen.classList.toggle('found',on);enter.hidden=on;updatePager();};
  const edit=f=>{typed=true;input.value=f(input.value);input.dispatchEvent(new Event('input'));};
  const back=key('Backspace',()=>edit(v=>v.slice(0,-1)),'back');
  back.onpointerdown=()=>{timer=setTimeout(()=>edit(()=>''),600);};
  for(const ev of ['pointerup','pointercancel','pointerleave'])back.addEventListener(ev,()=>clearTimeout(timer));
  const fast=key('',()=>act?.(),'fast'),fastIcon=mk('i','wpt');let wk=null;fastIcon.setAttribute('aria-hidden','true');fast.append(mk('small','','FastFind'),mk('b','','_______'),mk('span','','No suggestion'),fastIcon);fast.disabled=true;
  const suggest=(id,name,go,kind)=>{
    fast.disabled=!go;wk=go&&id?kind??11:null;fastIcon.className=wk==null?'wpt':'wpt k'+wk;paint();fast.children[1].textContent=id||'_______';fast.children[2].textContent=name||'No suggestion';
    if(!o.numeric)hint.textContent=name||'';act=go||o.enter;refresh();
  };
  const paint=()=>{const v=input.value;shown.replaceChildren();if(v||o.blank){const m=mk('mark','',o.format?o.format(v):v);if(o.unit)m.append(mk('small','',o.unit));shown.append(m);if(wk!=null)shown.append(wptIcon(wk));}};
  input.addEventListener('input',()=>{show(!o.numeric&&!typed&&input.value!=='');typed=false;refresh();paint();});paint();
  const add=(row,c)=>row.append(key(c,()=>edit(v=>o.max&&v.length>=o.max?v:v+c)));
  if(o.numeric){
    for(const c of '123456789')add(keys,c);
    keys.append(o.dot?key('.',()=>edit(v=>v+'.')):mk('span'));add(keys,'0');
    pad.append(mk('h2','',o.title),input,shown,hint,back,keys,...o.extra?[o.extra]:[]);
  }else{
    for(const r of ['1234567890','QWERTYUIOP','ASDFGHJKL','ZXCVBNM']){const row=mk('div','row');for(const c of r)add(row,c);keys.append(row);}
    const last=mk('div','row last');if(o.symbols)for(const c of '-.,')add(last,c);
    last.append(key('Space',()=>edit(v=>v+' '),'space'));keys.append(last);
    const find=key('Find',()=>show(!screen.classList.contains('found')),'find');find.setAttribute('aria-label','Find');
    pad.append(find,mk('h2','',o.title),input,shown,hint,back,fast,keys);
  }
  screen.prepend(pad);screen.classList.add('padPage');el('title').hidden=true;refresh();
  return suggest;
}

// Direct-To as the unit draws it: Waypoint / FPL / NRST APT tabs, Cancel, Remove and Activate softkeys.
let directTo,holdForm;
const dtoGlyph={1:'◎',2:'◍',3:'⬡',11:'▲',28:'✚'};
function dm(v,hem,width){
  const a=Math.abs(v);let d=Math.floor(a),m=Math.round((a-d)*6000)/100;if(m>=60){d++;m=0;}
  return hem[v<0?1:0]+(width===2?' ':'')+String(d).padStart(width,'0')+'°'+m.toFixed(2).padStart(5,'0')+"'";
}
const homeNames=['Map','Traffic','Terrain','Weather','Charts','Flight Plan','PROC','Nearest','Waypoint Info','Services','Utilities','System'];
const pad3=v=>String(Math.round(v)||360).padStart(3,'0')+'°';
const courseEntry=(title,apply)=>{numberEntry={title,format:v=>v+'°',max:3,ok:v=>/^\d{1,3}$/.test(v)&&+v<=360,apply:v=>apply(+v%360)};go('Number Entry');};
function directToPage(screen,enabled){
  const d=(directTo??={tab:'Waypoint'}),rows=flightRoute?.legs||[];
  if(d.point===undefined&&flightRoute){
    const fix=shownFix(aircraft?.gpsFix);
    d.point=d.leg=fix&&(rows.find(r=>r.id===fix&&r.segment===2&&r.index===aircraft.legIndex)||rows.find(r=>r.id===fix))||null;
    d.revision=flightRoute.revision;
  }
  el('title').hidden=true;screen.className='dtoPage';cancelKey();
  // The Home tiles stay visible, dimmed, on the left half as on the unit.
  const tiles=mk('div','grid homeTiles dtoBack');tiles.inert=true;tiles.setAttribute('aria-hidden','true');
  homeNames.forEach((t,n)=>{const b=mk('button','',t);b.style.setProperty('--icon',n);b.tabIndex=-1;tiles.append(b);});
  const panel=mk('section','dto'),body=mk('div','dtoBody'),tabs=mk('div','dtoTabs');
  panel.setAttribute('aria-label','Direct-To');tabs.setAttribute('role','tablist');
  ['Waypoint','FPL','NRST APT'].forEach((t,n)=>{
    const on=d.tab===t,ti=mk('i','ti');ti.style.setProperty('--ti',n*2+(on?1:0));
    const b=mk('button','',null,ti,mk('span','',t));b.setAttribute('role','tab');b.setAttribute('aria-selected',String(on));b.onclick=()=>{d.tab=t;render();};tabs.append(b);
  });
  panel.append(mk('h2','','D➜  Direct To'),tabs,body);screen.append(tiles,panel);
  const choose=(row,leg)=>{d.point=row;d.leg=leg||null;d.revision=flightRoute?.revision;d.course=null;d.tab='Waypoint';render();};
  // Remove cancels the Direct-To by re-activating the flight-plan leg to that waypoint.
  const dir=flightRoute?.direct,leg=dir&&rows.find(r=>r.id===dir.id&&Math.abs(r.lat-dir.lat)<.003&&Math.abs(r.lon-dir.lon)<.003&&(dir.segment==null||r.segment===dir.segment&&r.index===dir.index));
  if(dir)pageKey('Remove',()=>editRoute({op:'leg',segment:leg.segment,index:leg.index},flightRoute.revision),enabled&&!!leg&&leg.index>0,'rm','pageKey2');
  if(d.tab==='Waypoint'){
    const p=d.point,id=mk('button','dtoId',null,mk('b','',p?.id||'_______'),(p?wptIcon(p.kind):mk('i')));
    id.setAttribute('aria-label','Waypoint Identifier');id.onclick=()=>{pointIntent={op:'dto'};go('Find Waypoint');};
    const arrow=mk('i','dtoArrow','↑'),brg=mk('b','','___°'),dis=mk('b','','____'),crs=mk('span','','___°');
    brg.id='dtoBrg';dis.id='dtoDis';crs.id='dtoCrs';
    const row=(label,...kids)=>mk('div','dtoRow',null,mk('span','',label),mk('span','val',null,...kids));
    const keysRow=mk('div','dtoKeys');
    const key=(cap,val,cls,off,fn)=>{const k=mk('button','field '+cls,null,mk('small','',cap),val);k.disabled=off;k.setAttribute('aria-label',cap);if(fn)k.onclick=fn;keysRow.append(k);};
    key('Course To',crs,'crs',!p,()=>courseEntry('Course Angle',v=>{d.course=v;render();}));
    key('Hold',mk('span','','___°'),'',!p,()=>openHold(p));
    key('SAR',mk('span','','___'),'',true);
    const name=mk('p','dtoName',p?.name||'');
    if(p&&p.name===undefined)navGet('/points',{q:p.id,nearest:'0',kind:0,lat:positionFix?.lat??0,lon:positionFix?.lon??0}).then(f=>{
      p.name=f.find(r=>r.id===p.id&&Math.abs(r.lat-p.lat)<.01)?.name||'';if(name.isConnected)name.textContent=p.name;
    }).catch(()=>{});
    body.append(id,name,row('Bearing:',arrow,brg),row('Distance:',dis,mk('small','',' NM')),
      row('Position:',mk('b','',p?dm(p.lat,'NS',2):''),mk('b','',p?dm(p.lon,'EW',3):'')),keysRow);
    refreshDirectTo();
    // With a course set, Activate also sets it as the inbound course through the aircraft GPS OBS.
    const course=d.course,wanted=p?.id;
    const after=course==null?undefined:async()=>{
      for(let n=0;n<6;n++){await refreshCockpit();if(aircraft?.gpsFix===wanted)break;await new Promise(r=>setTimeout(r,250));}
      if(!aircraft)throw Error('Aircraft state unavailable');
      if(aircraft.seq!==1)await sendControl('gps-obs',aircraft.seq);  // toggles OBS: leave it alone when already on
      await sendControl('gps_obs',course);
    };
    pageKey('Activate',()=>d.leg?editRoute({op:'to-leg',segment:d.leg.segment,index:d.leg.index},d.revision,after):editRoute({op:'direct',point:d.point},flightRoute.revision,after),enabled&&!!p,'D➜');
  }else if(d.tab==='FPL'){
    const list=mk('div','dtoList'),procLegs=gpsPlan?legs(gpsPlan.transition,gpsPlan.nav):[];
    for(const r of rows.filter(r=>r.id)){
      const role=legRoles[(r.segment===2?procLegs[r.index]:null)?.role]||'';
      const b=mk('button','dtoLeg',null,mk('b','',r.id),mk('small','',role),mk('i','',dtoGlyph[r.kind]||'▲'));b.onclick=()=>choose(r,r);list.append(b);
    }
    if(!list.children.length)list.textContent='Empty flight plan';
    body.append(list);
  }else{
    const list=mk('div','dtoList navResults'),pos=positionFix;body.append(list);
    if(!pos)list.textContent='Waiting for aircraft position';
    else navGet('/points',{q:'',nearest:'1',kind:1,lat:pos.lat,lon:pos.lon}).then(found=>{
      if(!list.isConnected)return;
      for(const r of found){
        const [brg,dist]=bearingDistance(pos,r),arrow=mk('i','dtoArrow','↑');arrow.style.transform='rotate('+(parseFloat(brg)-pos.heading)+'deg)';
        const b=mk('button','',null,mk('span','ident',r.id),mk('span','brg',null,arrow),mk('span','dist',dist),mk('span','name',r.name));b.onclick=()=>choose(r);list.append(b);
      }
      if(!found.length)list.textContent='No airports within 200 NM';
    }).catch(()=>{if(list.isConnected)list.textContent='Navigation database unavailable';});
  }
  return true;
}
// Live bearing, distance and course to the chosen waypoint (the arrow is relative to the aircraft's heading).
function refreshDirectTo(){
  const p=directTo?.point,pos=positionFix,brg=document.getElementById('dtoBrg');
  if(!brg||page!=='Direct-To'||!p||!pos)return;
  const [t,dist]=bearingDistance(pos,p),mag=magnetic(parseFloat(t));
  brg.textContent=mag;brg.previousSibling.style.transform='rotate('+(parseFloat(t)-pos.heading)+'deg)';
  document.getElementById('dtoDis').textContent=dist.replace(' NM','');document.getElementById('dtoCrs').textContent=directTo.course==null?mag:pad3(directTo.course);
}

// Hold at Waypoint (Direct-To's Hold key and Waypoint Options): course, direction, turn and leg time, with a racetrack preview.
async function openHold(p){
  try{
    let kind=p.kind;
    if(!kind)kind=flightRoute?.enroute.find(e=>e.id===p.id&&Math.abs(e.lat-p.lat)<.003&&Math.abs(e.lon-p.lon)<.003)?.kind;
    if(!kind)kind=(await navGet('/points',{q:p.id,nearest:'0',kind:0,lat:p.lat,lon:p.lon})).find(r=>r.id===p.id&&Math.abs(r.lat-p.lat)<.01)?.kind;
    if(!kind)throw Error();
    const pos=positionFix,course=pos?Math.round(parseFloat(magnetic(parseFloat(bearingDistance(pos,p)[0]))))%360:0;
    holdForm={point:{id:p.id,kind,lat:p.lat,lon:p.lon},course,dir:'Inbound',turn:'R',minutes:1};
    editRevision=flightRoute?.revision;previewZoom=1;go('Hold At Waypoint');
  }catch{el('feedback').textContent='Waypoint unavailable for hold';}
}
const holdSpeed=()=>{const g=aircraft?.senseGs*1.94384;return g>60?Math.min(300,Math.round(g)):100;};
const mmss=m=>{const t=Math.round(m*60);return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');};
function holdPage(screen,enabled){
  const h=holdForm,p=h.point,kt=holdSpeed();
  el('title').hidden=true;screen.className='holdPage';cancelKey();
  const inbound=h.dir==='Inbound'?h.course:(h.course+180)%360;
  const key=(cap,val,name,fn,off)=>{const k=mk('button','field',null,mk('small','',cap),mk('span','',val));k.setAttribute('aria-label',name);k.disabled=!!off;if(fn)k.onclick=fn;return k;};
  const timeSecs=v=>{const q=v.padStart(4,'0');return +q.slice(0,2)*60+ +q.slice(2);};
  const cv=mk('canvas','holdMap');cv.id='movingMap';cv.dataset.preview='true';cv.dataset.terminal='hold';cv.width=356;cv.height=310;cv.setAttribute('aria-label','Hold preview');
  const side=['N','NE','E','SE','S','SW','W','NW'][Math.round(((inbound+180)%360)/45)%8];
  screen.append(mk('h3','holdTitle','Hold At Waypoint'),
    mk('fieldset','holdGroup dir',null,mk('legend','','Direction'),
      key('Course',pad3(h.course),'Course',()=>courseEntry('Course Angle',v=>{h.course=v;})),
      key('Direction',h.dir,'Direction',()=>{h.dir=h.dir==='Inbound'?'Outbound':'Inbound';render();})),
    mk('div','holdTurn',null,key('Turn',h.turn==='R'?'Right Turn':'Left Turn','Turn',()=>{h.turn=h.turn==='R'?'L':'R';render();})),
    mk('fieldset','holdGroup len',null,mk('legend','','Leg Length'),
      key('Leg Type','Time','Leg Type',null,true),
      key('Leg Time',mmss(h.minutes),'Leg Time',()=>{numberEntry={title:'Leg Time (MM:SS)',format:v=>{const q=v.padStart(4,'0').slice(-4);return q.slice(0,2)+':'+q.slice(2);},max:4,
        ok:v=>/^\d{1,4}$/.test(v)&&timeSecs(v)>=30&&timeSecs(v)<=600,apply:v=>{h.minutes=timeSecs(v)/60;}};go('Number Entry');})),
    cv,mk('p','holdCaption','Hold '+side+' of '+p.id));
  const efc=key('Expect Further Clearance','__:__ UTC','Expect Further Clearance',null,true);efc.classList.add('efc');
  const load=key('','Load Hold','Load Hold',()=>editRoute({op:'hold',point:p,course:inbound,turn:h.turn,minutes:h.minutes,kt,magVar:aircraft?.magVar??0}),!enabled);
  load.classList.add('loadHold');load.replaceChildren('Load Hold');
  screen.append(efc,load);
  zoomKeys(drawMap);drawMap();
  return true;
}
