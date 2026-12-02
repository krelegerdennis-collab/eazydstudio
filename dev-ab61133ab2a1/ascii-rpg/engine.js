/* ASCII action-RPG prototype engine — shared by all theme concepts.
   A theme file sets window.THEME before this script loads. */
(() => {
'use strict';
const T = window.THEME;
const W = 72, H = 44, LOSR = 18;
const WALL = 0, FLOOR = 1, STAIRS = 2, LIQUID = 3;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0],[1,-1],[1,1],[-1,1],[-1,-1]];

// ---------- utils ----------
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
let R = mulberry32((Math.random()*2**32)>>>0);
const ri=(a,b)=>a+Math.floor(R()*(b-a+1));
const pick=a=>a[Math.floor(R()*a.length)];
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const hex=h=>{const n=parseInt(h.slice(1),16);return[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];};
const rgb=(c,m=1)=>`rgb(${clamp(c[0]*m*255,0,255)|0},${clamp(c[1]*m*255,0,255)|0},${clamp(c[2]*m*255,0,255)|0})`;
const hash=(x,y)=>{let h=Math.imul(x,374761393)+Math.imul(y,668265263);h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296;};
const idx=(x,y)=>y*W+x;
const inb=(x,y)=>x>=0&&y>=0&&x<W&&y<H;
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

const C = {
  bg:T.colors.bg, wall:hex(T.colors.wall), wall2:hex(T.colors.wall2), floor:hex(T.colors.floor),
  liquid:hex(T.liquid.col), stairs:hex(T.stairs.col), player:hex(T.player.col),
  gold:hex(T.gold.col), potion:hex('#ff4d6d'),
  rar:T.rarity.map(r=>hex(r.col)), champ:hex(T.champCol),
};

// ---------- state ----------
const map=new Uint8Array(W*H), seen=new Uint8Array(W*H), los=new Uint8Array(W*H), vis=new Uint8Array(W*H);
const wallCh=new Array(W*H), wallCol=new Array(W*H), floorCh=new Array(W*H), deco=new Array(W*H);
const light=new Float32Array(W*H*3);
let pdist=new Int16Array(W*H).fill(-1);
let depth=1, enemies=[], items=[], projectiles=[], particles=[], floats=[], lights=[], wisps=[], flashes=[];
let player, stairs=null, now=0, last=0, state='intro', shake=0, kills=0, runStart=0, target=null, pointerDown=false;
let camX=0, camY=0;
const keys=new Set(), msgs=[];

// ---------- DOM ----------
document.title = `${T.title} (prototype)`;
const rs=document.documentElement.style;
rs.setProperty('--bg',T.colors.bg); rs.setProperty('--accent',T.ui.accent); rs.setProperty('--accent2',T.ui.accent2);
document.body.innerHTML = `
<canvas id="c"></canvas>
<div id="hud">
  <div class="bar hp"><i></i><b></b></div>
  <div class="bar mp"><i></i><b></b></div>
  <div class="bar xp"><i></i></div>
  <div id="info"></div>
</div>
<div id="gear"></div>
<div id="log"></div>
<div id="card"></div>
<div id="skills">
  <button data-a="nova"><span class="k">1</span><span class="n"></span><i class="cd"></i></button>
  <button data-a="bolt"><span class="k">2</span><span class="n"></span><i class="cd"></i></button>
  <button data-a="potion"><span class="k">3</span><span class="n"></span><i class="cd"></i></button>
</div>
<a id="back" href="../">&larr; concepts</a>
<div id="fade"></div>
<div id="overlay"></div>`;
const cv=$('#c'), ctx=cv.getContext('2d');
let cs=20, cols=40, rows=25, dpr=1, FONT='';
function resize(){
  dpr=Math.min(2,window.devicePixelRatio||1);
  const w=innerWidth,h=innerHeight;
  cv.width=w*dpr; cv.height=h*dpr; cv.style.width=w+'px'; cv.style.height=h+'px';
  cs=Math.round(clamp(Math.min(w/(w<700?20:42),h/26),14,28));
  cols=Math.ceil(w/cs)+2; rows=Math.ceil(h/cs)+2;
  ctx.setTransform(dpr,0,0,dpr,0,0);
  FONT=`${Math.round(cs*0.86)}px "DejaVu Sans Mono", Menlo, Consolas, "Courier New", monospace`;
}
addEventListener('resize',resize); resize();

// ---------- map generation ----------
function carve(x,y,w,h){for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)map[idx(i,j)]=FLOOR;}
function hline(a,b,y){for(let x=Math.min(a,b);x<=Math.max(a,b);x++)map[idx(x,y)]=FLOOR;}
function vline(a,b,x){for(let y=Math.min(a,b);y<=Math.max(a,b);y++)map[idx(x,y)]=FLOOR;}

function genRooms(){
  const rooms=[];
  for(let t=0;t<400&&rooms.length<13;t++){
    const w=ri(5,13),h=ri(4,8),x=ri(2,W-w-2),y=ri(2,H-h-2);
    if(rooms.some(r=>x<=r.x+r.w+1&&x+w+1>=r.x&&y<=r.y+r.h+1&&y+h+1>=r.y))continue;
    rooms.push({x,y,w,h,cx:x+(w>>1),cy:y+(h>>1)}); carve(x,y,w,h);
  }
  rooms.sort((a,b)=>a.cx-b.cx||a.cy-b.cy);
  const conn=(a,b)=>{if(R()<.5){hline(a.cx,b.cx,a.cy);vline(a.cy,b.cy,b.cx);}else{vline(a.cy,b.cy,a.cx);hline(a.cx,b.cx,b.cy);}};
  for(let i=1;i<rooms.length;i++)conn(rooms[i-1],rooms[i]);
  for(let k=0;k<3;k++)conn(pick(rooms),pick(rooms));
  return {x:rooms[0].cx,y:rooms[0].cy};
}

function genCave(){
  for(let tries=0;;tries++){
    const g=new Uint8Array(W*H);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++)g[idx(x,y)]=(x<2||y<2||x>=W-2||y>=H-2||R()<0.46)?WALL:FLOOR;
    for(let it=0;it<5;it++){
      const n=new Uint8Array(W*H);
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){
        if(x<2||y<2||x>=W-2||y>=H-2){n[idx(x,y)]=WALL;continue;}
        let c=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(g[idx(x+dx,y+dy)]===WALL)c++;
        n[idx(x,y)]=c>=5?WALL:FLOOR;
      }
      g.set(n);
    }
    const reg=new Int32Array(W*H).fill(-1); let best=-1,bestSize=0,id=0;
    for(let i=0;i<W*H;i++){
      if(g[i]!==FLOOR||reg[i]>=0)continue;
      let size=0;const st=[i];reg[i]=id;
      while(st.length){const j=st.pop();size++;const x=j%W,y=j/W|0;
        for(let d=0;d<4;d++){const nx=x+DIRS[d][0],ny=y+DIRS[d][1],k=idx(nx,ny);if(g[k]===FLOOR&&reg[k]<0){reg[k]=id;st.push(k);}}}
      if(size>bestSize){bestSize=size;best=id;} id++;
    }
    if(bestSize<W*H*0.33&&tries<30)continue;
    for(let i=0;i<W*H;i++)map[i]=(g[i]===FLOOR&&reg[i]===best)?FLOOR:WALL;
    for(let x=2;x<W-2;x++)for(let y=2;y<H-2;y++)if(map[idx(x,y)]===FLOOR)return{x,y};
  }
}

function genArena(){
  const cx=W>>1, cy=(H>>1)-2, rx=16, ry=10;
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
    const v=((x-cx)/rx)**2+((y-cy)/ry)**2;
    if(v<=1+(hash(x,y)-.5)*.25)map[idx(x,y)]=FLOOR;
  }
  for(let k=0;k<6;k++){const a=k/6*Math.PI*2;map[idx(Math.round(cx+Math.cos(a)*9),Math.round(cy+Math.sin(a)*5))]=WALL;}
  vline(cy+ry-2,cy+ry+6,cx); carve(cx-3,cy+ry+5,7,4);
  return {x:cx,y:cy+ry+7};
}

function bfs(sx,sy,maxd){
  const d=new Int16Array(W*H).fill(-1), q=new Int32Array(W*H); let h=0,t=0;
  const s=idx(sx,sy); d[s]=0; q[t++]=s;
  while(h<t){
    const i=q[h++],x=i%W,y=i/W|0,dd=d[i]; if(dd>=maxd)continue;
    for(const[dx,dy]of DIRS){
      const nx=x+dx,ny=y+dy; if(!inb(nx,ny))continue;
      const j=idx(nx,ny); if(d[j]>=0||map[j]===WALL)continue;
      if(dx&&dy&&(map[idx(x+dx,y)]===WALL||map[idx(x,y+dy)]===WALL))continue;
      d[j]=dd+1; q[t++]=j;
    }
  }
  return d;
}

const BOX={0:'■',1:'║',4:'║',5:'║',2:'═',8:'═',10:'═',3:'╚',6:'╔',12:'╗',9:'╝',7:'╠',14:'╦',13:'╣',11:'╩',15:'╬'};
function nearOpen(x,y){for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy;if(inb(nx,ny)&&map[idx(nx,ny)]!==WALL)return true;}return false;}
function computeWalls(){
  const edge=(x,y)=>inb(x,y)&&map[idx(x,y)]===WALL&&nearOpen(x,y);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=idx(x,y); deco[i]=null;
    floorCh[i]=T.floorGlyphs[Math.floor(hash(x,y)*T.floorGlyphs.length)];
    if(map[i]!==WALL){wallCh[i]=null;continue;}
    if(!nearOpen(x,y)){wallCh[i]=null;continue;}
    const hv=hash(x+999,y);
    if(T.wallStyle==='box'){
      const m=(edge(x,y-1)?1:0)|(edge(x+1,y)?2:0)|(edge(x,y+1)?4:0)|(edge(x-1,y)?8:0);
      wallCh[i]=BOX[m]; wallCol[i]=hv<.25?C.wall2:C.wall;
    }else{
      wallCh[i]=T.organicWalls[Math.floor(hv*T.organicWalls.length)];
      const c=hv<.4?C.wall2:C.wall, v=.75+hash(y,x)*.5; wallCol[i]=[c[0]*v,c[1]*v,c[2]*v];
    }
  }
}

function randomFloor(d,minD){
  for(let t=0;t<5000;t++){const x=ri(1,W-2),y=ri(1,H-2),i=idx(x,y);
    if(map[i]===FLOOR&&(!d||d[i]>=minD)&&!enemyAt(x,y)&&!(player.x===x&&player.y===y))return{x,y};}
  return null;
}

function genFloor(){
  map.fill(WALL); seen.fill(0);
  enemies=[];items=[];projectiles=[];particles=[];floats=[];lights=[];wisps=[];flashes=[];target=null;
  const boss=depth>T.floors;
  const start=boss?genArena():T.gen==='cave'?genCave():genRooms();
  player.x=player.rx=start.x; player.y=player.ry=start.y;
  const d=bfs(start.x,start.y,999);
  stairs=null;
  if(!boss){let best=0,bi=0;for(let i=0;i<W*H;i++)if(d[i]>best){best=d[i];bi=i;}map[bi]=STAIRS;stairs={x:bi%W,y:bi/W|0};}
  // liquid pools
  const pools=boss?2:T.liquid.pools;
  for(let k=0;k<pools;k++){
    const p=randomFloor(d,6); if(!p)continue; const r=ri(1,3);
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      const x=p.x+dx,y=p.y+dy; if(!inb(x,y))continue; const i=idx(x,y);
      if(map[i]===FLOOR&&d[i]>2&&dx*dx+dy*dy<=r*r+1&&hash(x*3,y*7)<.85)map[i]=LIQUID;
    }
  }
  computeWalls();
  // static lights
  for(let k=0;k<T.lights.count+(boss?4:0);k++){
    const p=randomFloor(d,3); if(!p)continue;
    const col=hex(pick(T.lights.cols)), flick=R()<T.lights.flickerChance;
    if(T.lights.mount==='wall'){
      const wd=DIRS.slice(0,4).find(([dx,dy])=>{const j=idx(p.x+dx,p.y+dy);return map[j]===WALL&&wallCh[j];});
      if(!wd)continue;
      const j=idx(p.x+wd[0],p.y+wd[1]); wallCh[j]=pick(T.lights.glyphs); wallCol[j]=col;
    }else deco[idx(p.x,p.y)]={ch:pick(T.lights.glyphs),col};
    lights.push({x:p.x+.5,y:p.y+.5,r:T.lights.r,col,int:T.lights.int,flick,ph:R()*9});
  }
  // wandering lights
  for(let k=0;k<T.wisps.count;k++){const p=randomFloor(d,4);if(p)wisps.push({x:p.x+.5,y:p.y+.5,vx:0,vy:0,next:0,col:hex(T.wisps.col),ph:R()*9});}
  // enemies
  if(boss){
    const b=spawnEnemy(T.boss,W>>1,(H>>1)-6,false); b.awake=false;
    for(let k=0;k<4;k++){const p=randomFloor(d,8);if(p)spawnEnemy(T.enemies[0],p.x,p.y,false);}
  }else{
    const pool=T.enemies.filter(e=>e.minFloor<=depth), tw=pool.reduce((s,e)=>s+e.w,0);
    const n=12+depth*5;
    for(let k=0;k<n;k++){
      const p=randomFloor(d,8); if(!p)continue;
      let r=R()*tw, def=pool[0]; for(const e of pool){r-=e.w;if(r<=0){def=e;break;}}
      const champ=R()<0.08+depth*0.02;
      spawnEnemy(def,p.x,p.y,champ);
      if(def.pack&&!champ)for(let m=0;m<def.pack;m++){for(const[dx,dy]of DIRS){const x=p.x+dx,y=p.y+dy;if(map[idx(x,y)]===FLOOR&&!enemyAt(x,y)){spawnEnemy(def,x,y,false);break;}}}
    }
    for(let k=0;k<2;k++){const p=randomFloor(d,4);if(p)items.push({x:p.x,y:p.y,kind:'potion'});}
    const p=randomFloor(d,10); if(p)items.push({x:p.x,y:p.y,kind:'item',item:makeItem(depth,1)});
  }
  computeLOS(); pdist=bfs(player.x,player.y,30);
  camX=player.x+.5-innerWidth/cs/2; camY=player.y+.5-innerHeight/cs/2;
  log(T.floorNames[depth-1],T.ui.accent);
  if(boss)log(T.text.bossIntro,'#ff6b6b');
}

// ---------- line of sight & light ----------
function computeLOS(){
  los.fill(0); const px=player.x+.5,py=player.y+.5;
  for(let a=0;a<400;a++){
    const ang=a/400*Math.PI*2,dx=Math.cos(ang)*.33,dy=Math.sin(ang)*.33;let x=px,y=py;
    for(let s=0;s<LOSR*3;s++){
      const tx=Math.floor(x),ty=Math.floor(y); if(!inb(tx,ty))break;
      const i=idx(tx,ty); los[i]=1; if(map[i]===WALL)break;
      x+=dx;y+=dy;
    }
  }
}
function lineClear(x0,y0,x1,y1){
  let dx=Math.abs(x1-x0),dy=-Math.abs(y1-y0),sx=x0<x1?1:-1,sy=y0<y1?1:-1,err=dx+dy;
  for(;;){
    if(x0===x1&&y0===y1)return true;
    const e2=2*err; if(e2>=dy){err+=dy;x0+=sx;} if(e2<=dx){err+=dx;y0+=sy;}
    if(x0===x1&&y0===y1)return true;
    if(map[idx(x0,y0)]===WALL)return false;
  }
}
function allLights(){
  const L=[];
  const t=now/1000;
  for(const l of lights){let f=1;if(l.flick){const s=Math.sin(t*23+l.ph)+Math.sin(t*7.3+l.ph*2);f=s>1.2?.15:1;}else f=.9+Math.sin(t*2+l.ph)*.1;L.push({x:l.x,y:l.y,r:l.r,col:l.col,int:l.int*f});}
  for(const w of wisps)L.push({x:w.x,y:w.y,r:T.wisps.r,col:w.col,int:T.wisps.int*(.8+Math.sin(t*3+w.ph)*.2)});
  for(const p of projectiles)L.push({x:p.x,y:p.y,r:p.lr||2.5,col:p.col,int:1});
  for(const g of items)if(g.kind==='item'&&g.item.rar>=2)L.push({x:g.x+.5,y:g.y+.5,r:g.item.rar===3?3.5:2.2,col:C.rar[g.item.rar],int:.8+Math.sin(t*4)*.2});
  if(stairs)L.push({x:stairs.x+.5,y:stairs.y+.5,r:3,col:C.stairs,int:.7+Math.sin(t*3)*.3});
  for(const e of enemies)if(e.boss)L.push({x:e.rx+.5,y:e.ry+.5,r:5,col:e.col,int:.8});
  for(const f of flashes){const k=1-(now-f.t)/f.dur;if(k>0)L.push({x:f.x,y:f.y,r:f.r,col:f.col,int:f.int*k});}
  flashes=flashes.filter(f=>now-f.t<f.dur);
  return L;
}
function computeLight(vx0,vy0,vx1,vy1){
  light.fill(0); vis.fill(0);
  const fl=1+(T.torch.flicker?(Math.sin(now/90)*.5+Math.random()-.5)*T.torch.flicker:0);
  const tr=T.torch.r*fl, tc=T.torch.col, am=T.ambient, px=player.rx+.5, py=player.ry+.5;
  for(let y=vy0;y<=vy1;y++)for(let x=vx0;x<=vx1;x++){
    const i=idx(x,y); if(!los[i])continue;
    const d=Math.hypot(x+.5-px,y+.5-py); let f=Math.max(0,1-d/tr); f=Math.min(1.3,f*1.5);
    const k=i*3; light[k]=tc[0]*f+am[0]; light[k+1]=tc[1]*f+am[1]; light[k+2]=tc[2]*f+am[2];
  }
  for(const L of allLights()){
    const r=L.r, lx=Math.floor(L.x), ly=Math.floor(L.y);
    if(lx+r<vx0||lx-r>vx1||ly+r<vy0||ly-r>vy1)continue;
    const R0=Math.ceil(r);
    for(let dy=-R0;dy<=R0;dy++)for(let dx=-R0;dx<=R0;dx++){
      const x=lx+dx,y=ly+dy; if(x<vx0||y<vy0||x>vx1||y>vy1)continue;
      const i=idx(x,y); if(!los[i])continue;
      const d=Math.hypot(x+.5-L.x,y+.5-L.y); if(d>r)continue;
      if(!inb(lx,ly)||!lineClear(lx,ly,x,y))continue;
      const f=Math.pow(1-d/r,1.4)*L.int*1.3, k=i*3;
      light[k]+=L.col[0]*f; light[k+1]+=L.col[1]*f; light[k+2]+=L.col[2]*f;
    }
  }
  for(let y=vy0;y<=vy1;y++)for(let x=vx0;x<=vx1;x++){
    const i=idx(x,y),k=i*3;
    if(los[i]&&light[k]+light[k+1]+light[k+2]>0.09){vis[i]=1;seen[i]=1;}
  }
}

// ---------- entities ----------
function enemyAt(x,y){for(const e of enemies)if(e.x===x&&e.y===y)return e;return null;}
const walkable=(x,y)=>inb(x,y)&&map[idx(x,y)]!==WALL;
const diagOK=(x0,y0,x1,y1)=>!(x1!==x0&&y1!==y0)||(walkable(x1,y0)&&walkable(x0,y1));

function spawnEnemy(def,x,y,champ){
  const sc=def.boss?1:1+0.35*(depth-1), dc=def.boss?1:1+0.25*(depth-1), cm=champ?1:0;
  const e={def,ch:def.ch,name:def.name,col:hex(def.col),x,y,rx:x,ry:y,
    maxHp:Math.round(def.hp*sc*(champ?2.4:1)),
    dmg:[Math.round(def.dmg[0]*dc*(champ?1.4:1)),Math.round(def.dmg[1]*dc*(champ?1.4:1))],
    moveMs:def.moveMs*(champ?.85:1),atkMs:def.atkMs,xp:Math.round(def.xp*sc*(champ?3:1)),
    ranged:def.ranged,awake:false,nextAct:0,flash:0,champ:!!cm,boss:!!def.boss,lunge:null,nextRing:0,nextSummon:0};
  if(champ)e.name=pick(T.champPrefix)+' '+def.name;
  e.hp=e.maxHp; enemies.push(e); return e;
}

function newPlayer(){
  const p={x:0,y:0,rx:0,ry:0,hp:1,mp:1,lvl:1,xp:0,gold:0,potions:3,eq:{weapon:null,armor:null,charm:null},
    nextMove:0,nextAtk:0,cd:{nova:0,bolt:0,potion:0},flash:0,lastDir:[1,0],lunge:null,stats:null};
  player=p;
  const w={slot:'weapon',base:T.items.weapon.bases[0],name:T.items.weapon.bases[0],rar:0,stats:{dmgMin:2,dmgMax:5},aff:[],il:1};
  w.baseLines=['2–5 damage']; w.score=score(w); p.eq.weapon=w;
  calcStats(); p.hp=p.stats.maxHp; p.mp=p.stats.maxMp;
  return p;
}
function calcStats(){
  const p=player, s={dmgMin:1+p.lvl,dmgMax:3+Math.floor(p.lvl*1.5),maxHp:60+(p.lvl-1)*10,maxMp:30+(p.lvl-1)*4,crit:5,atkSpd:0,lifesteal:0,armor:0,dmg:0};
  for(const k in p.eq){const it=p.eq[k];if(!it)continue;for(const st in it.stats)s[st]=(s[st]||0)+it.stats[st];}
  s.dmgMin+=s.dmg; s.dmgMax+=s.dmg; s.crit=Math.min(60,s.crit);
  p.stats=s; p.hp=Math.min(p.hp,s.maxHp); p.mp=Math.min(p.mp,s.maxMp);
}
const xpNeed=l=>Math.round(22*Math.pow(l,1.55));

// ---------- items ----------
const LABEL={dmg:v=>`+${v} damage`,maxHp:v=>`+${v} life`,crit:v=>`+${v}% crit chance`,atkSpd:v=>`+${v}% attack speed`,
  lifesteal:v=>`${v}% life leech`,maxMp:v=>`+${v} ${T.manaName}`,armor:v=>`+${v} armor`};
function rollAffix(k,il){switch(k){case'dmg':return ri(1,2)+il;case'maxHp':return 6+ri(0,6)+il*5;case'crit':return ri(3,7);
  case'atkSpd':return ri(6,15);case'lifesteal':return ri(2,5);case'maxMp':return ri(5,10)+il*2;case'armor':return ri(2,4)+il*2;}}
function score(it){const s=it.stats;return(s.dmgMin||0)*1.5+(s.dmgMax||0)*1.5+(s.dmg||0)*3+(s.maxHp||0)*.5+(s.crit||0)*1.5+(s.atkSpd||0)*1.2+(s.lifesteal||0)*3+(s.maxMp||0)*.4+(s.armor||0)*1.2;}
function makeItem(il,minRar=0){
  const slot=pick(['weapon','weapon','armor','armor','charm']);
  const r=R(); let rar=r<0.025+il*0.012?3:r<0.17?2:r<0.5?1:0; rar=Math.max(rar,minRar);
  const base=pick(T.items[slot].bases), stats={}, baseLines=[];
  if(slot==='weapon'){stats.dmgMin=1+il*2+ri(0,2);stats.dmgMax=stats.dmgMin+2+il*2+ri(0,3);baseLines.push(`${stats.dmgMin}–${stats.dmgMax} damage`);}
  if(slot==='armor'){stats.armor=3+il*3+ri(0,3);baseLines.push(`${stats.armor} armor`);}
  if(slot==='charm'){stats.maxMp=4+il*2+ri(0,4);stats.crit=ri(1,3);baseLines.push(`+${stats.maxMp} ${T.manaName}, +${stats.crit}% crit`);}
  const pool=Object.keys(LABEL).filter(k=>!(slot==='armor'&&k==='armor'));
  const n=[0,1,ri(2,3),4][rar], aff=[];
  while(aff.length<n&&pool.length){
    const k=pool.splice(Math.floor(R()*pool.length),1)[0];
    const v=Math.round(rollAffix(k,il)*(rar===3?1.5:1)); aff.push([k,v]); stats[k]=(stats[k]||0)+v;
  }
  let name=base;
  if(rar===1){const k=aff[0][0];name=R()<.5?T.affixNames[k][0]+' '+base:base+' '+T.affixNames[k][1];}
  if(rar===2)name=pick(T.rareWords[0])+' '+pick(T.rareWords[1]);
  if(rar===3)name=pick(T.legendaries);
  const it={slot,base,name,rar,stats,aff,il,baseLines}; it.score=score(it); return it;
}
function dropAt(x,y,g){
  const spots=[[0,0],...DIRS];
  for(const[dx,dy]of spots){const nx=x+dx,ny=y+dy;if(walkable(nx,ny)&&map[idx(nx,ny)]!==STAIRS&&!items.some(i=>i.x===nx&&i.y===ny)){g.x=nx;g.y=ny;items.push(g);return;}}
  g.x=x;g.y=y;items.push(g);
}
function pickup(){
  for(let k=items.length-1;k>=0;k--){
    const g=items[k]; if(g.x!==player.x||g.y!==player.y)continue; items.splice(k,1);
    if(g.kind==='gold'){player.gold+=g.amount;float(player.x,player.y,`+${g.amount}${T.gold.ch}`,T.gold.col);}
    else if(g.kind==='potion'){player.potions++;log(`Picked up ${T.skills.potion.name}`,'#ff8fa3');}
    else{
      const it=g.item, cur=player.eq[it.slot];
      if(!cur||it.score>cur.score){player.eq[it.slot]=it;calcStats();showCard(it,cur?`Equipped · +${Math.round(it.score-cur.score)} power`:'Equipped');log(`Equipped ${it.name}`,T.rarity[it.rar].col);}
      else{const v=Math.max(1,Math.round(it.score*.6));player.gold+=v;showCard(it,`Weaker than yours · salvaged for ${v}${T.gold.ch}`);}
      if(it.rar===3){shake=6;burst(player.x+.5,player.y+.5,C.rar[3],24,['*','+','✦']);}
    }
  }
}

// ---------- combat ----------
function float(x,y,text,col,big){floats.push({x:x+.5,y:y+.2,text,col,t:now,big});}
function burst(x,y,col,n,chs,spd=5){for(let k=0;k<n;k++){const a=R()*Math.PI*2,s=spd*(.4+R()*.8);particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,t:now,life:300+R()*350,ch:pick(chs),col,drag:3});}}
function rollDmg(mult){const s=player.stats;let d=ri(s.dmgMin,s.dmgMax)*mult;const crit=R()*100<s.crit;if(crit)d*=1.8;return{d:Math.max(1,Math.round(d)),crit};}
function hitEnemy(e,mult,src){
  if(!enemies.includes(e))return;
  const {d,crit}=rollDmg(mult); e.hp-=d; e.flash=now+110; e.awake=true;
  float(e.x,e.y,d+(crit?'!':''),crit?'#ffd84a':'#ffffff',crit);
  burst(e.x+.5,e.y+.5,e.col,crit?10:5,T.hitGlyphs);
  if(crit)shake=Math.max(shake,5);
  if(player.stats.lifesteal)player.hp=Math.min(player.stats.maxHp,player.hp+d*player.stats.lifesteal/100);
  if(!e.boss&&(crit||(src==='melee'&&R()<.25))){
    const dx=Math.sign(e.x-player.x),dy=Math.sign(e.y-player.y),nx=e.x+dx,ny=e.y+dy;
    if(walkable(nx,ny)&&!enemyAt(nx,ny)&&diagOK(e.x,e.y,nx,ny)){e.x=nx;e.y=ny;e.nextAct=Math.max(e.nextAct,now+250);}
  }
  if(e.hp<=0)kill(e);
}
function kill(e){
  enemies.splice(enemies.indexOf(e),1); kills++;
  burst(e.rx+.5,e.ry+.5,e.col,e.boss?60:14,T.deathGlyphs,e.boss?9:5);
  gainXp(e.xp);
  if(e.boss){
    shake=14; flashes.push({x:e.x+.5,y:e.y+.5,r:12,col:e.col,int:2,t:now,dur:1500});
    dropAt(e.x,e.y,{kind:'item',item:makeItem(depth,3)});dropAt(e.x,e.y,{kind:'item',item:makeItem(depth,2)});
    log(T.text.bossDeath,T.ui.accent); state='won-wait'; setTimeout(()=>endRun(true),2600); return;
  }
  if(R()<.6||e.champ)dropAt(e.x,e.y,{kind:'gold',amount:ri(1,4)*depth*(e.champ?4:1)});
  if(e.champ||R()<.2)dropAt(e.x,e.y,{kind:'item',item:makeItem(depth,e.champ?2:0)});
  if(R()<.09)dropAt(e.x,e.y,{kind:'potion'});
}
function gainXp(v){
  const p=player; p.xp+=v;
  while(p.xp>=xpNeed(p.lvl)){
    p.xp-=xpNeed(p.lvl); p.lvl++; calcStats(); p.hp=p.stats.maxHp; p.mp=p.stats.maxMp;
    float(p.x,p.y-1,'LEVEL UP',T.ui.accent,true); burst(p.x+.5,p.y+.5,hex(T.ui.accent),30,['+','*','·'],7);
    flashes.push({x:p.x+.5,y:p.y+.5,r:7,col:hex(T.ui.accent),int:1.2,t:now,dur:700});
    log(`Level ${p.lvl}!`,T.ui.accent);
  }
}
function hurtPlayer(raw,src){
  if(state!=='play')return;
  const d=Math.max(1,Math.round(raw*40/(40+player.stats.armor)));
  player.hp-=d; player.flash=now+140; shake=Math.max(shake,4);
  float(player.x,player.y,'-'+d,'#ff5a5a'); burst(player.x+.5,player.y+.5,[1,.3,.3],5,['·',"'",',']);
  if(player.hp<=0){player.hp=0;state='dead-wait';burst(player.x+.5,player.y+.5,C.player,40,['@','%','*'],6);setTimeout(()=>endRun(false,src),1400);}
}

function meleeAttack(e,dx,dy){
  if(now<player.nextAtk)return;
  player.nextAtk=now+430/(1+player.stats.atkSpd/100);
  player.lunge={t:now,dx,dy}; player.lastDir=[dx,dy];
  hitEnemy(e,1,'melee');
}
function useSkill(a){
  if(state!=='play')return;
  const p=player, s=T.skills[a];
  if(now<p.cd[a])return;
  if(a==='potion'){
    if(p.potions<=0||p.hp>=p.stats.maxHp)return;
    p.potions--; p.hp=Math.min(p.stats.maxHp,p.hp+p.stats.maxHp*.45); p.cd.potion=now+1000;
    float(p.x,p.y,'+'+Math.round(p.stats.maxHp*.45),'#7dff9b'); burst(p.x+.5,p.y+.5,[1,.4,.5],12,['+','·']);
    return;
  }
  if(p.mp<s.cost){if(!floats.some(f=>f.warn)){float(p.x,p.y-1,`no ${T.manaName}`,'#8aa0ff');floats[floats.length-1].warn=1;}return;}
  if(a==='nova'){
    p.mp-=s.cost; p.cd.nova=now+s.cd; shake=Math.max(shake,4);
    const col=hex(s.col);
    for(let k=0;k<36;k++){const ang=k/36*Math.PI*2;particles.push({x:p.x+.5,y:p.y+.5,vx:Math.cos(ang)*8,vy:Math.sin(ang)*8,t:now,life:340,ch:s.ch[k%s.ch.length],col,drag:2,glow:1});}
    flashes.push({x:p.x+.5,y:p.y+.5,r:5,col,int:1.4,t:now,dur:400});
    for(const e of enemies.slice()){const d=Math.hypot(e.x-p.x,e.y-p.y);if(d<=2.9&&lineClear(p.x,p.y,e.x,e.y))hitEnemy(e,1.3,'nova');}
  }
  if(a==='bolt'){
    let best=null,bd=1e9;
    for(const e of enemies){const i=idx(e.x,e.y);if(!vis[i])continue;const d=Math.hypot(e.x-p.x,e.y-p.y);if(d<bd&&d<14&&lineClear(p.x,p.y,e.x,e.y)){bd=d;best=e;}}
    let dx,dy; if(best){dx=best.x-p.x;dy=best.y-p.y;}else{[dx,dy]=p.lastDir;}
    const l=Math.hypot(dx,dy)||1;
    p.mp-=s.cost; p.cd.bolt=now+s.cd;
    projectiles.push({x:p.x+.5,y:p.y+.5,vx:dx/l*18,vy:dy/l*18,owner:'p',mult:1.7,ch:s.ch,col:hex(s.col),life:1200,lr:3.5});
  }
}

// ---------- update ----------
function keyDir(){
  let dx=0,dy=0;
  if(keys.has('ArrowLeft')||keys.has('KeyA'))dx--; if(keys.has('ArrowRight')||keys.has('KeyD'))dx++;
  if(keys.has('ArrowUp')||keys.has('KeyW'))dy--; if(keys.has('ArrowDown')||keys.has('KeyS'))dy++;
  return[dx,dy];
}
function tryStep(dx,dy){
  if(now<player.nextMove)return true;
  let nx=player.x+dx, ny=player.y+dy;
  const e=enemyAt(nx,ny);
  if(e&&diagOK(player.x,player.y,nx,ny)){meleeAttack(e,dx,dy);return true;}
  if(dx&&dy&&!diagOK(player.x,player.y,nx,ny)){
    if(walkable(player.x+dx,player.y)&&!enemyAt(player.x+dx,player.y))ny=player.y;
    else if(walkable(player.x,player.y+dy)&&!enemyAt(player.x,player.y+dy))nx=player.x;
    else return false;
  }
  if(!walkable(nx,ny)||enemyAt(nx,ny))return false;
  player.lastDir=[nx-player.x,ny-player.y];
  const diag=nx!==player.x&&ny!==player.y;
  player.x=nx; player.y=ny;
  player.nextMove=now+125*(map[idx(nx,ny)]===LIQUID?T.liquid.slow:1)*(diag?1.25:1);
  if(map[idx(nx,ny)]===LIQUID&&R()<.5)particles.push({x:nx+.5,y:ny+.7,vx:(R()-.5)*2,vy:-1,t:now,life:400,ch:'~',col:C.liquid,drag:2});
  computeLOS(); pdist=bfs(player.x,player.y,30); pickup();
  if(map[idx(nx,ny)]===STAIRS)descend();
  return true;
}
function stepToward(tx,ty){
  if(now<player.nextMove)return true;
  const d=bfs(tx,ty,45), bd0=d[idx(player.x,player.y)]; if(bd0<0)return false;
  let best=null,bd=bd0;
  for(const[dx,dy]of DIRS){
    const nx=player.x+dx,ny=player.y+dy; if(!inb(nx,ny))continue; const j=idx(nx,ny);
    if(d[j]<0||d[j]>=bd||!diagOK(player.x,player.y,nx,ny))continue;
    if(enemyAt(nx,ny)&&!(nx===tx&&ny===ty))continue;
    bd=d[j];best=[dx,dy];
  }
  if(!best)return true;
  return tryStep(best[0],best[1]);
}
function descend(){
  depth++; $('#fade').classList.add('on');
  state='descend';
  setTimeout(()=>{genFloor();state='play';$('#fade').classList.remove('on');},350);
}

function updatePlayer(){
  const[dx,dy]=keyDir();
  if(dx||dy){target=null;tryStep(dx,dy);return;}
  if(!target)return;
  if(target.e){
    const e=target.e; if(!enemies.includes(e)){target=null;return;}
    const cdx=e.x-player.x,cdy=e.y-player.y;
    if(Math.max(Math.abs(cdx),Math.abs(cdy))===1&&diagOK(player.x,player.y,e.x,e.y))meleeAttack(e,cdx,cdy);
    else if(!stepToward(e.x,e.y))target=null;
  }else{
    if(player.x===target.x&&player.y===target.y){if(!pointerDown)target=null;return;}
    if(!stepToward(target.x,target.y))target=null;
  }
}

function updateEnemies(){
  for(const e of enemies.slice()){
    if(!enemies.includes(e))continue;
    const i=idx(e.x,e.y), d=pdist[i], cdx=player.x-e.x, cdy=player.y-e.y, cheb=Math.max(Math.abs(cdx),Math.abs(cdy));
    if(!e.awake){
      if((vis[i]&&cheb<=(e.boss?9:11))||(d>=0&&d<=5)){e.awake=true;e.nextAct=now+250+R()*350;if(e.boss){log(`${e.name} awakens.`,'#ff6b6b');shake=8;}}
      else continue;
    }
    if(now<e.nextAct)continue;
    const enraged=e.boss&&e.hp<e.maxHp/2, fast=enraged?.7:1;
    if(e.boss){
      if(now>e.nextRing){
        e.nextRing=now+4200*fast;
        const n=enraged?16:10, off=R();
        for(let k=0;k<n;k++){const a=(k+off)/n*Math.PI*2;projectiles.push({x:e.x+.5,y:e.y+.5,vx:Math.cos(a)*7,vy:Math.sin(a)*7,owner:'e',dmg:ri(e.dmg[0],e.dmg[1])*.6,ch:T.boss.ringCh,col:e.col,life:2500,lr:2,src:e.name});}
        flashes.push({x:e.x+.5,y:e.y+.5,r:6,col:e.col,int:1.2,t:now,dur:500});
      }
      if(now>e.nextSummon&&enemies.length<16){
        e.nextSummon=now+(enraged?5000:8000);
        const def=T.enemies.find(x=>x.id===T.boss.summon); let c=0;
        for(const[dx,dy]of DIRS){const x=e.x+dx*2,y=e.y+dy*2;if(c<2&&walkable(x,y)&&!enemyAt(x,y)&&!(x===player.x&&y===player.y)){const m=spawnEnemy(def,x,y,false);m.awake=true;m.nextAct=now+600;burst(x+.5,y+.5,m.col,10,T.deathGlyphs);c++;}}
        if(c)log(T.text.summon,'#ff9b6b');
      }
    }
    if(e.ranged&&vis[i]&&cheb>=2&&cheb<=e.ranged.range&&lineClear(e.x,e.y,player.x,player.y)){
      const l=Math.hypot(cdx,cdy);
      projectiles.push({x:e.x+.5,y:e.y+.5,vx:cdx/l*e.ranged.speed,vy:cdy/l*e.ranged.speed,owner:'e',dmg:ri(e.dmg[0],e.dmg[1]),ch:e.ranged.ch,col:hex(e.ranged.col),life:1600,lr:2,src:e.name});
      e.lunge={t:now,dx:Math.sign(cdx),dy:Math.sign(cdy)};
      e.nextAct=now+e.atkMs*fast*(0.9+R()*.3); continue;
    }
    if(cheb===1&&diagOK(e.x,e.y,player.x,player.y)){
      e.lunge={t:now,dx:cdx,dy:cdy}; hurtPlayer(ri(e.dmg[0],e.dmg[1]),e.name);
      e.nextAct=now+e.atkMs*fast; continue;
    }
    let best=null,bd=d<0?999:d;
    for(const[dx,dy]of DIRS){
      const nx=e.x+dx,ny=e.y+dy; if(!inb(nx,ny))continue; const j=idx(nx,ny);
      if(map[j]===WALL||pdist[j]<0||!diagOK(e.x,e.y,nx,ny)||enemyAt(nx,ny)||(nx===player.x&&ny===player.y))continue;
      if(pdist[j]<bd||(pdist[j]===bd&&best&&R()<.3)){bd=pdist[j];best=[nx,ny];}
    }
    if(!best&&d<0){const[dx,dy]=pick(DIRS);if(walkable(e.x+dx,e.y+dy)&&!enemyAt(e.x+dx,e.y+dy)&&diagOK(e.x,e.y,e.x+dx,e.y+dy))best=[e.x+dx,e.y+dy];}
    if(best){e.x=best[0];e.y=best[1];}
    e.nextAct=now+e.moveMs*(map[idx(e.x,e.y)]===LIQUID?T.liquid.slow:1)*fast*(0.85+R()*.3);
  }
}

function updateProjectiles(dt){
  for(let k=projectiles.length-1;k>=0;k--){
    const p=projectiles[k]; p.life-=dt; let dead=p.life<=0;
    const steps=Math.max(1,Math.ceil(Math.hypot(p.vx,p.vy)*dt/1000/0.4));
    for(let s=0;s<steps&&!dead;s++){
      p.x+=p.vx*dt/1000/steps; p.y+=p.vy*dt/1000/steps;
      const tx=Math.floor(p.x),ty=Math.floor(p.y);
      if(!inb(tx,ty)||map[idx(tx,ty)]===WALL){burst(p.x-p.vx*.02,p.y-p.vy*.02,p.col,5,['·',"'"]);dead=true;break;}
      if(p.owner==='p'){const e=enemyAt(tx,ty);if(e){hitEnemy(e,p.mult,'bolt');dead=true;}}
      else if(tx===player.x&&ty===player.y){hurtPlayer(p.dmg,p.src);burst(p.x,p.y,p.col,6,['*','·']);dead=true;}
    }
    if(p.owner==='p'&&R()<.6)particles.push({x:p.x,y:p.y,vx:(R()-.5),vy:(R()-.5),t:now,life:250,ch:'·',col:p.col,drag:1});
    if(dead)projectiles.splice(k,1);
  }
}
function updateWisps(dt){
  for(const w of wisps){
    if(now>w.next){const a=R()*Math.PI*2,s=.6+R()*.8;w.vx=Math.cos(a)*s;w.vy=Math.sin(a)*s;w.next=now+1500+R()*2500;}
    // wisps drift towards the player when close: tempting, but harmless
    const dx=player.x+.5-w.x,dy=player.y+.5-w.y,d=Math.hypot(dx,dy);
    if(T.wisps.lure&&d<7&&d>2.5){w.vx+=dx/d*.02*dt/16;w.vy+=dy/d*.02*dt/16;}
    const nx=w.x+w.vx*dt/1000, ny=w.y+w.vy*dt/1000;
    if(walkable(Math.floor(nx),Math.floor(w.y)))w.x=nx;else w.vx*=-1;
    if(walkable(Math.floor(w.x),Math.floor(ny)))w.y=ny;else w.vy*=-1;
  }
}
function spawnAmbient(dt){
  const A=T.ambientFx; if(R()>A.rate*dt/1000)return;
  const x=player.x+ri(-14,14),y=player.y+ri(-9,9); if(!inb(x,y))return; const i=idx(x,y);
  if(!vis[i]||map[i]===WALL)return;
  const col=hex(A.col);
  if(A.motion==='fall')particles.push({x:x+.5,y:y,vx:0,vy:1.6+R(),t:now,life:1400,ch:pick(A.ch),col,drag:0,dim:.55,swap:1});
  else if(A.motion==='drift')particles.push({x:x+.5,y:y+.5,vx:.4+R()*.5,vy:(R()-.5)*.1,t:now,life:2600,ch:pick(A.ch),col,drag:0,dim:.4});
  else particles.push({x:x+.5,y:y+.5,vx:(R()-.5)*.3,vy:-.6-R()*.4,t:now,life:1800,ch:pick(A.ch),col,drag:0,dim:.6});
}

function update(dt){
  if(state==='play'){
    updatePlayer();
    const s=player.stats; player.mp=Math.min(s.maxMp,player.mp+3*dt/1000);
    updateEnemies(); updateProjectiles(dt);
  }
  updateWisps(dt); spawnAmbient(dt);
  for(let k=particles.length-1;k>=0;k--){const p=particles[k];if(now-p.t>p.life){particles.splice(k,1);continue;}
    const f=Math.max(0,1-p.drag*dt/1000);p.vx*=f;p.vy*=f;p.x+=p.vx*dt/1000;p.y+=p.vy*dt/1000;
    if(p.swap&&R()<.05)p.ch=pick(T.ambientFx.ch);}
  floats=floats.filter(f=>now-f.t<900);
  const sm=Math.min(1,dt*.028);
  player.rx+=(player.x-player.rx)*sm; player.ry+=(player.y-player.ry)*sm;
  for(const e of enemies){e.rx+=(e.x-e.rx)*sm*.8;e.ry+=(e.y-e.ry)*sm*.8;}
  const tcx=player.rx+.5-innerWidth/cs/2, tcy=player.ry+.5-innerHeight/cs/2;
  camX+=(tcx-camX)*Math.min(1,dt*.01); camY+=(tcy-camY)*Math.min(1,dt*.01);
  shake=Math.max(0,shake-dt*.03);
}

// ---------- render ----------
function glyph(ch,x,y,col,alpha=1,glow=0,scale=1){
  const sx=(x-camX)*cs, sy=(y-camY)*cs;
  if(sx<-cs*2||sy<-cs*2||sx>innerWidth+cs*2||sy>innerHeight+cs*2)return;
  ctx.globalAlpha=alpha; ctx.fillStyle=typeof col==='string'?col:rgb(col);
  if(glow){ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=cs*.7*glow;}
  if(scale!==1)ctx.font=FONT.replace(/^\d+px/,Math.round(cs*.86*scale)+'px');
  ctx.fillText(ch,sx,sy);
  if(scale!==1)ctx.font=FONT;
  if(glow)ctx.shadowBlur=0;
  ctx.globalAlpha=1;
}
const lunge=(l)=>{if(!l)return[0,0];const k=Math.max(0,1-(now-l.t)/150);return[l.dx*.3*k,l.dy*.3*k];};

function render(){
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle=C.bg; ctx.fillRect(0,0,innerWidth,innerHeight);
  if(!player)return;
  const shx=(Math.random()-.5)*shake, shy=(Math.random()-.5)*shake;
  ctx.translate(shx,shy);
  ctx.font=FONT; ctx.textAlign='center'; ctx.textBaseline='middle';
  const vx0=Math.max(0,Math.floor(camX)-1), vy0=Math.max(0,Math.floor(camY)-1);
  const vx1=Math.min(W-1,vx0+cols+1), vy1=Math.min(H-1,vy0+rows+1);
  computeLight(vx0,vy0,vx1,vy1);
  const t=now/1000;
  for(let y=vy0;y<=vy1;y++)for(let x=vx0;x<=vx1;x++){
    const i=idx(x,y); if(!seen[i])continue;
    let ch,col; const m=map[i];
    if(m===WALL){ch=wallCh[i];if(!ch)continue;col=wallCol[i];}
    else if(m===LIQUID){ch=T.liquid.ch[Math.floor(hash(x,y)*2+t*.8+x*.25)%T.liquid.ch.length];col=C.liquid;}
    else if(m===STAIRS){ch=T.stairs.ch;col=C.stairs;}
    else if(deco[i]){ch=deco[i].ch;col=deco[i].col;}
    else{ch=floorCh[i];col=C.floor;}
    const cx=x+.5, cy=y+.5;
    if(vis[i]){
      const k=i*3; const bright=m===STAIRS||(deco[i]&&m===FLOOR);
      const c=bright?col:[col[0]*light[k]*1.15,col[1]*light[k+1]*1.15,col[2]*light[k+2]*1.15];
      if(!bright){const mx=Math.max(c[0],c[1],c[2]);if(mx<.02)continue;}
      glyph(ch,cx,cy,c,1,bright?.6:0);
    }else glyph(ch,cx,cy,col,m===WALL?.17:.1);
  }
  // items
  for(const g of items){
    const i=idx(g.x,g.y); if(!vis[i])continue;
    if(g.kind==='gold')glyph(T.gold.ch,g.x+.5,g.y+.5,C.gold,1,.4);
    else if(g.kind==='potion')glyph('!',g.x+.5,g.y+.5,C.potion,1,.5);
    else{
      const it=g.item, col=C.rar[it.rar];
      if(it.rar===3)for(let b=1;b<=4;b++)glyph('│',g.x+.5,g.y+.5-b,col,(.5-b*.1)*(.7+Math.sin(t*5+b)*.3),1);
      glyph(T.items[it.slot].ch,g.x+.5,g.y+.5,col,1,it.rar>=2?1:it.rar?.4:0);
    }
  }
  // wisps
  for(const w of wisps){const i=idx(Math.floor(w.x),Math.floor(w.y));if(vis[i])glyph(T.wisps.ch,w.x,w.y+Math.sin(t*3+w.ph)*.15,w.col,.9,1.2);}
  // enemies
  for(const e of enemies){
    if(!vis[idx(e.x,e.y)])continue;
    const[lx,ly]=lunge(e.lunge), x=e.rx+.5+lx, y=e.ry+.5+ly;
    const col=now<e.flash?'#ffffff':e.col;
    if(e.champ)glyph(e.ch,x,y,C.champ,.5,1.4);
    glyph(e.ch,x,y,col,1,e.boss?1.5:e.champ?.6:.15,e.boss?1.7:1);
    if(e.hp<e.maxHp){
      const bw=cs*(e.boss?2.4:.9), sx=(x-camX)*cs-bw/2, sy=(y-camY)*cs+cs*(e.boss?.95:.55);
      ctx.fillStyle='rgba(0,0,0,.6)';ctx.fillRect(sx,sy,bw,3);
      ctx.fillStyle=e.champ||e.boss?rgb(C.champ):'#ff4d4d';ctx.fillRect(sx,sy,bw*Math.max(0,e.hp/e.maxHp),3);
    }
  }
  // player
  if(state!=='dead-wait'&&state!=='dead'){
    const[lx,ly]=lunge(player.lunge);
    glyph(T.player.ch,player.rx+.5+lx,player.ry+.5+ly,now<player.flash?'#ff5050':C.player,1,.9);
  }
  // projectiles
  for(const p of projectiles)glyph(p.ch,p.x,p.y,p.col,1,1.2);
  // particles
  for(const p of particles){const a=1-(now-p.t)/p.life;glyph(p.ch,p.x,p.y,p.col,a*(p.dim||1),p.glow?.8:0);}
  // floating text
  ctx.font=`bold ${Math.round(cs*.7)}px "DejaVu Sans Mono", Menlo, Consolas, monospace`;
  for(const f of floats){const k=(now-f.t)/900;const sx=(f.x-camX)*cs,sy=(f.y-camY-k*1.2)*cs;
    ctx.globalAlpha=1-k*k;ctx.fillStyle='#000';ctx.fillText(f.text,sx+1,sy+1);ctx.fillStyle=f.col;
    if(f.big){ctx.font=`bold ${Math.round(cs*.95)}px "DejaVu Sans Mono", Menlo, Consolas, monospace`;}
    ctx.fillText(f.text,sx,sy);ctx.font=`bold ${Math.round(cs*.7)}px "DejaVu Sans Mono", Menlo, Consolas, monospace`;}
  ctx.globalAlpha=1;
  // click target marker
  if(target&&!target.e&&state==='play')glyph('◦',target.x+.5,target.y+.5,T.ui.accent,.6+Math.sin(t*8)*.3);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  // vignette
  const g=ctx.createRadialGradient(innerWidth/2,innerHeight/2,Math.min(innerWidth,innerHeight)*.3,innerWidth/2,innerHeight/2,Math.max(innerWidth,innerHeight)*.75);
  g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(0,0,0,.55)');ctx.fillStyle=g;ctx.fillRect(0,0,innerWidth,innerHeight);
  if(player.hp<player.stats.maxHp*.3&&state==='play'){ctx.fillStyle=`rgba(255,0,0,${.08+Math.sin(t*6)*.05})`;ctx.fillRect(0,0,innerWidth,innerHeight);}
}

// ---------- UI ----------
function log(text,col){msgs.push({text,col,t:performance.now()});if(msgs.length>5)msgs.shift();renderLog();}
function renderLog(){$('#log').innerHTML=msgs.map(m=>`<div style="color:${m.col||'#ccc'}">${esc(m.text)}</div>`).join('');}
let cardTimer=0;
function showCard(it,footer){
  const r=T.rarity[it.rar];
  $('#card').innerHTML=`<div class="nm" style="color:${r.col}">${esc(it.name)}</div><div class="sub">${r.name} ${esc(it.base)} · ${T.items[it.slot].label}</div>`+
    it.baseLines.map(l=>`<div class="ln">${esc(l)}</div>`).join('')+it.aff.map(([k,v])=>`<div class="ln af">${esc(LABEL[k](v))}</div>`).join('')+`<div class="ft">${esc(footer)}</div>`;
  $('#card').className='on'; clearTimeout(cardTimer); cardTimer=setTimeout(()=>$('#card').className='',4200);
}
const skillBtns=[...document.querySelectorAll('#skills button')];
skillBtns.forEach(b=>{const a=b.dataset.a;b.querySelector('.n').textContent=T.skills[a].name;b.addEventListener('pointerdown',ev=>{ev.preventDefault();ev.stopPropagation();useSkill(a);});});
let hudT=0;
function renderHud(){
  if(!player||now-hudT<80)return; hudT=now;
  const p=player,s=p.stats;
  $('.hp i').style.width=(p.hp/s.maxHp*100)+'%'; $('.hp b').textContent=`${Math.ceil(p.hp)} / ${s.maxHp}`;
  $('.mp i').style.width=(p.mp/s.maxMp*100)+'%'; $('.mp b').textContent=`${Math.floor(p.mp)} / ${s.maxMp} ${T.manaName}`;
  $('.xp i').style.width=(p.xp/xpNeed(p.lvl)*100)+'%';
  $('#info').textContent=`Lv ${p.lvl} ${T.player.cls} · ${depth>T.floors?'Boss':`Floor ${depth}/${T.floors}`} · ${p.gold}${T.gold.ch}`;
  $('#gear').innerHTML=['weapon','armor','charm'].map(sl=>{const it=p.eq[sl];return`<div><span>${T.items[sl].ch}</span> ${it?`<b style="color:${T.rarity[it.rar].col}">${esc(it.name)}</b>`:'<i>empty</i>'}</div>`;}).join('')+
    `<div class="st">${s.dmgMin}–${s.dmgMax} dmg · ${s.armor} armor · ${s.crit}% crit</div>`;
  skillBtns.forEach(b=>{const a=b.dataset.a,sk=T.skills[a],cd=b.querySelector('.cd');
    const rem=Math.max(0,p.cd[a]-now), tot=a==='potion'?1000:sk.cd;
    cd.style.height=(rem/tot*100)+'%';
    const off=a==='potion'?p.potions<=0:p.mp<sk.cost; b.classList.toggle('off',off);
    if(a==='potion')b.querySelector('.n').textContent=`${sk.name} ×${p.potions}`;});
  const lg=$('#log'); [...lg.children].forEach((el,k)=>{const age=performance.now()-msgs[k].t;el.style.opacity=Math.max(0,1-Math.max(0,age-5000)/2000);});
}

function overlay(html){const o=$('#overlay');o.innerHTML=`<div class="panel">${html}</div>`;o.className='on';const b=o.querySelector('button');if(b){b.focus();b.onclick=startRun;}}
function hideOverlay(){$('#overlay').className='';}
function intro(){
  const s=T.skills;
  overlay(`<h1>${esc(T.title)}</h1><p class="sub">${esc(T.subtitle)}</p><p>${esc(T.intro)}</p>
  <div class="controls">
    <div><b>Move</b> WASD / arrows, or click &amp; hold (tap on phone)</div>
    <div><b>Attack</b> walk into enemies, or click them</div>
    <div><b>1 / Space</b> ${esc(s.nova.name)} &nbsp; <b>2 / E</b> ${esc(s.bolt.name)} &nbsp; <b>3 / Q</b> ${esc(s.potion.name)}</div>
  </div><button>Start run</button><p class="tiny">Prototype · ${T.floors} floors + boss · loot auto-equips if it's better</p>`);
}
function endRun(won,src){
  state=won?'won':'dead';
  const secs=Math.round((performance.now()-runStart)/1000);
  overlay(`<h1>${won?esc(T.text.victory):'You fell'}</h1>
  <p class="sub">${won?esc(T.text.victorySub):`Killed by ${esc(src||'the dark')} on ${esc(T.floorNames[depth-1])}`}</p>
  <div class="controls"><div>Level <b>${player.lvl}</b> · ${kills} kills · ${player.gold}${T.gold.ch} · ${Math.floor(secs/60)}m ${secs%60}s</div></div>
  <button>${won?'Play again':'Try again'}</button>`);
}
function startRun(){
  R=mulberry32((Math.random()*2**32)>>>0);
  depth=clamp(parseInt(new URLSearchParams(location.search).get('floor'))||1,1,T.floors+1);kills=0;msgs.length=0;renderLog();newPlayer();
  if(depth>1){player.lvl=depth*2;calcStats();player.hp=player.stats.maxHp;player.mp=player.stats.maxMp;}
  genFloor();
  runStart=performance.now(); state='play'; hideOverlay(); cv.focus?.();
}

// ---------- input ----------
addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  if(state!=='play'){if((e.code==='Enter'||e.code==='Space')&&$('#overlay').className==='on')startRun();return;}
  keys.add(e.code);
  if(e.code==='Digit1'||e.code==='Space')useSkill('nova');
  if(e.code==='Digit2'||e.code==='KeyE')useSkill('bolt');
  if(e.code==='Digit3'||e.code==='KeyQ')useSkill('potion');
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',()=>keys.clear());
function pointerTile(ev){return{x:Math.floor(ev.clientX/cs+camX),y:Math.floor(ev.clientY/cs+camY)};}
function setTarget(ev,initial){
  const{x,y}=pointerTile(ev); if(!inb(x,y))return;
  const e=enemyAt(x,y);
  if(e&&vis[idx(x,y)]){if(initial)target={e};return;}
  if(walkable(x,y)&&seen[idx(x,y)])target={x,y};
}
cv.addEventListener('pointerdown',ev=>{if(state!=='play')return;pointerDown=true;cv.setPointerCapture(ev.pointerId);setTarget(ev,true);});
cv.addEventListener('pointermove',ev=>{if(pointerDown&&state==='play'&&!(target&&target.e))setTarget(ev,false);});
const up=()=>{pointerDown=false;};
cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
cv.addEventListener('contextmenu',e=>e.preventDefault());

// ---------- loop ----------
function frame(t){
  const dt=Math.min(50,t-(last||t)); last=t; now=t;
  update(dt); render(); renderHud();
  requestAnimationFrame(frame);
}
// show a live dungeon behind the title screen
newPlayer(); genFloor(); msgs.length=0; renderLog(); intro();
requestAnimationFrame(frame);
window.__game={get state(){return state;},get player(){return player;},get enemies(){return enemies;},startRun,useSkill};
})();
