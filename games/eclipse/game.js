
const files={"images":["assets/jin.jpeg","assets/rai.jpeg","assets/jin2.jpeg","assets/rai2.jpeg","assets/half.jpeg","assets/stage.jpeg","assets/kairo.jpeg","assets/boss.jpeg","assets/sky.jpeg","assets/void.png"],"audio":"assets/effects.mp3"}
const W=540,H=960,pi=Math.PI,cl=(a,b=0,c=1)=>Math.min(c,Math.max(a,b)),lerp=(x,y,n)=>x+(y-x)*n,ease=n=>1-(1-cl(n))**3,rand=n=>{let a=Math.sin(n*562.97)*8841;return a-Math.floor(a)}
const cues=[0,2.01,4.27,5.83,7.99,11.02,13.97],onsets=[.17,.085,.045,.12,.07,0],TOTAL=1200
const FIRST_KILL=479
function firstInput(t){
 const b=input(t)
 b.mode=false
 b.jump=[164,218,341].includes(t)
 return b
}
const demo={
 light:[1,23,44,125,170,237,301,325,395,418,441,492,563,588,669,690,732,809,830,862,936,959,982,1063],
 heavy:[148,193,261,347,465,706,744,848,885,1006,1085],
 jump:[164,218,341,722,777,864,1061],
 dodge:[367,637,910,1047],mode:[548]
}
function input(t){return {dir:(t%102)<81?1:-1,...Object.fromEntries(Object.entries(demo).map(([k,a])=>[k,a.includes(t)]))}}
// Duration in simulation ticks, contact tick, desired feet separation, damage, poses.
const moves={
 blade:[20,10,277,2,[4,5,12,6,6,7]],
 punch:[16,7,152,2,[0,1,8,8,0]],
 kick:[23,10,175,3,[9,9,10,11,11,3]],
 cross:[17,8,206,2,[12,13,14,15]],
 launcher:[28,14,150,4,[12,16,16,17,17,7]],
 air:[17,8,184,3,[18,18,19,19,20]],
 slam:[30,13,126,6,[20,21,21,22,22,23]],
}
class Fight{
 constructor(snd=()=>{},unlocked=false){
 this.unlocked=!!unlocked
 Object.assign(this,{sound:snd,t:0,j:-160,r:160,jy:0,ry:0,jv:0,rv:0,jx:0,rx:0,J:4,R:0,life:100,boss:100,energy:0,combo:0,win:0,half:0,halos:0,ready:false,cam:0,zoom:1,shake:0,flash:0,e:[],log:[],trails:[],note:'',until:0,last:-100,chain:0,iframe:0,stun:0,roll:-100,due:100,idx:0,hit:-100,pose:0,block:-100,mode:0,ch:0,reel:0,actions:0,end:0})
 }
 fx(k,x,y,d,n=0){this.e.push({k,x,y,d,n,t:this.t})}
 play(i,v=1,rate=1){this.sound(this.t,i,v,rate)}
 event(k){this.log.push([this.t,k,this.life,this.boss])}
 label(title,d=22){this.note=title;this.until=this.t+d}
 transform(jin){
 if(jin&&!this.unlocked)return
 let x=jin?this.j:this.r,n=jin?1:0
 if(jin){this.half=this.t;this.ready=false;this.iframe=this.t+38;this.energy=0}
 else this.halos=this.t
 this.label(jin?'HALF ECLIPSE':'THREE HALOS',48)
 this.event(this.note);this.fx('sun',x,-102,45,n);this.fx('shock',x,0,31,n);this.fx('fracture',x,-136,55,n)
 this.play(3,.8,jin?.78:.97);this.play(4,.59,.79);this.shake=8;this.flash=.26
 }
 controls(b){
 const t=this.t
 if(t<this.stun){this.J=3;return}
 if(b.mode&&this.unlocked&&this.ready&&!this.half){this.transform(true);this.act=null;this.pending=null}
 if(this.half&&t-this.half<30){this.J=t-this.half<12?3:0;return}
 if(b.dodge&&t-this.roll>=32){
 this.act=null;this.pending=null;this.iframe=t+16;this.roll=t;this.chain=0
 this.play(0,.72,1.37);this.fx('dust',this.j,0,20,1);this.event('dodge')
 }
 if(t-this.roll<13){this.J=3;this.j-=6;return}
 if(b.jump&&this.jy===0&&(!this.act||t-this.act.t>this.act.m[1])){
 this.jv=-13.6;this.jy=-1;this.act=null;this.play(0,.43,1.38);this.fx('dust',this.j,0,20,1);this.event('jump')
 }
 if(b.light||b.heavy)this.pending={heavy:!!b.heavy,until:t+11}
 if(!this.act&&this.pending&&this.pending.until>=t){
 let air=this.jy<0
 if(t-this.last>45)this.chain=0
 let name=this.pending.heavy?(air?'slam':'launcher'):air?'air':['blade','punch','kick','cross'][this.chain%4]
 this.pending=null
 this.act={name,m:moves[name],t,from:this.j,h:this.jy}
 this.actions++;this.end=t+this.act.m[0]
 if(!air)this.chain=name==='launcher'?0:this.chain+1
 this.play(0,.53,.98+rand(t)*.49);this.fx('dust',this.j,0,20,1)
 }
 let a=this.act
 if(!a){
 let walk=cl(b.dir||0,-1,1)
 if(walk>0&&this.r-this.j<189)walk=0
 this.j+=walk*4.8
 this.J=this.jy<0?this.jv<0?18:20:walk?(Math.floor(t/5)%2?1:2):Math.floor(t/23)%2?0:4
 return
 }
 const {m,name}=a,d=t-a.t
 this.J=m[4][Math.min(m[4].length-1,Math.floor(d*m[4].length/m[0]))]
 if(d<=m[1]){
 this.j=lerp(a.from,cl(this.r-m[2],a.from-94,a.from+167),ease(d/m[1]))
 if(name==='slam'){this.jv=0;this.jy=a.h*(1-(d/m[1])**2)}
 }
 if(d===m[1]-3)this.fx(name==='launcher'?'launch':'slash',this.j,this.jy-95,14,1)
 if(d===m[1]){
 this.J={blade:6,punch:8,kick:10,cross:14,air:19,launcher:17,slam:22}[name]
 if(name==='slam'){this.fx('shock',this.j,0,30,1);this.shake=8}
 if(this.r-this.j<m[2]+38&&(Math.abs(this.ry-this.jy)<116||name==='slam'||name==='launcher'))this.contact(name,m)
 }
 if(d+1>=m[0])this.act=null
 }
 contact(name,m){
 let t=this.t,air=name==='air',smash=name==='slam',lift=name==='launcher',hard=smash||lift||name==='kick'
 let x=this.r-(name==='blade'?81:44),y=name==='blade'?-139:name==='slam'?-52:this.ry-105
 this.last=this.hit=this.block=t;this.combo++
 this.pose={blade:4,punch:5,kick:6,cross:20,air:20,slam:11,launcher:21}[name]
 if(this.unlocked&&!this.half){this.energy=Math.min(100,this.energy+9);this.ready=this.energy>=100}
 this.boss=Math.max(0,Math.round((this.boss-m[3]*(this.unlocked?(this.half?1.5:1)*.82:2.16))*100)/100)
 this.shake=hard?9:5;this.flash=hard?.26:.11
 this.fx('burst',x,y,20,name==='blade'?0:1);this.fx('ring',x,y,21,1)
 this.play(smash?4:hard||name==='punch'?2:1,hard?.74:.63,.93+rand(t)*.32)
 if(lift){this.rv=-14.4;this.ry=-1;this.fx('shock',this.r,0,30,1)}
 if(air){this.rv=-3;this.jv=-2}
 if(smash){this.ry=0;this.rv=0;this.fx('cut',x,y,4,1);this.fx('shock',this.r,0,30,1)}
 this.rx=smash?9:hard?4:1.6
 this.event(name)
 if(!this.halos&&this.boss<=68)this.transform(false)
 if(t-this.halos>=45&&t-this.half>=45)this.label(({blade:'REDLINE',launcher:'SKY BREAK',air:'AIR STRIKE',slam:'CRASH',kick:'BREAK',cross:'CROSS',punch:'RUSH'})[name])
 if(!this.boss){
 this.win=t;this.rx=11;this.rv=-10;this.ry=-1;this.play(4,.8,.82)
 this.fx('fracture',this.r,-141,55,0);if(!smash)this.fx('cut',x,y,4,1);this.label('K O',100)
 }
 }
 opponent(){
 const t=this.t,d=this.due-t,kind=this.idx%4
 let dt=t-this.strike
 this.R=dt>=0&&dt<18?this.strikePose:t-this.hit<14?this.pose:this.ry<0?22:0
 if(d>40)return
 if(d===40){
 this.play(3,.61,1.32);this.fx('anchor',this.r,0,32);this.label(this.halos?'SOLAR FLARE':'GOLDEN ANCHOR',39)
 this.event('tell')
 }
 if(d>18)this.R=this.halos?18:d>26?1:14
 else if(d>0){
 if(d===18){this.play(0,.71,1.17);this.base=this.r}
 this.r=lerp(this.base,this.j+(kind===1?150:177),ease(1-d/18))
 this.R=d>8?(kind===2?16:3):kind===0?9:kind===1?14:kind===2?17:15
 if(d<=9&&this.ry<0){this.ry*=d/(d+1);this.rv=0}
 }
 if(d!==0)return
 this.ry=0;this.rv=0;this.strike=t;this.R=this.strikePose=[10,13,17,12][kind]
 let evade=t<this.iframe||this.jy<-96||this.r-this.j>216
 if(this.halos)this.fx('bolt',this.j,-85,28,0)
 this.fx('arc',this.r,-95,14,0)
 if(evade){this.play(1,.38,1.4);this.label('DODGE');this.event('evade')}
 else{
 this.life=Math.max(0,this.life-(this.halos?24:18));this.jx=-12;this.stun=t+19;this.iframe=t+25;this.J=3;this.act=this.pending=null;this.combo=this.chain=0
 this.fx('burst',this.j+16,-115,20);this.play(2,.83,.88);this.shake=10;this.flash=.35;this.event('hit')
 if(!this.life){this.win=t;this.label('K O',100)}
 }
 this.idx++;this.due=t+136
 }
 step(b={}){
 let t=++this.t,x=this.j,y=this.r
 this.e=this.e.filter(o=>t-o.t<o.d);this.trails=this.trails.filter(o=>t-o.t<9)
 this.shake*=.85;this.flash*=.77
 if(t===1||t%150===0&&!this.win)this.play(5,.25)
 if(t>this.until)this.note=''
 if(t-this.last>73)this.combo=0
 this.r+=this.rx;this.j+=this.jx;this.rx*=.9;this.jx*=.91
 for(let k of ['j','r']){
 let z=k+'y',v=k+'v'
 if(this[z]<0||this[v]<0){
 this[z]+=this[v];this[v]+=.67
 if(this[z]>=0){this[z]=this[v]=0;this.fx('dust',this[k],0,20,k==='j'?1:0)}
 }
 }
 if(!this.win){this.controls(b);if(!this.win)this.opponent()}
 else{
 if(!this.boss){
 let z=t-this.win
 if(z===98){this.play(4,.89,.73);this.shake=16;this.flash=.82}
 if(z===128)this.play(5,.46,.7)
 if(z===165){this.half=t;this.play(3,.8);this.play(4,.56,1.31);this.flash=.6;this.fx('ring',this.j,-90,35,1)}
}
this.R=this.boss?0:this.ry<0?22:23
 this.J=this.life?t-this.win<15?this.J:t-this.win<34?23:4:3
 }
 this.j=cl(this.j,-460,325);this.r=cl(this.r,this.j+110,435)
 if(this.r-this.j>365)this.j=this.r-365
 if(Math.abs(this.j-x)>5)this.trails.push({x:this.j,y:this.jy,i:this.J,t,k:0})
 if(Math.abs(this.r-y)>5)this.trails.push({x:this.r,y:this.ry,i:this.R,t,k:1})
 this.cam=lerp(this.cam,(this.r+this.j)*.5,.28)
 this.zoom=lerp(this.zoom,Math.min(1.34,448/(this.r-this.j+123)),.21)
 }
}


// All timings are simulation ticks. Noise is seeded by the event, never by wall time.
function spectacle(c,g,layer){
 const t=g.t,front=layer==='front',tau=Math.PI*2,{sin,cos,abs}=Math
 const sat=a=>Math.min(1,Math.max(0,a)),easeOut=u=>1-(1-sat(u))**3
 const noise=i=>{const h=sin(i*33.591+18.19)*41736;return h-Math.floor(h)}
 const scarlet='#ff173d',amber='#ffb21f',black='#140919',bone='#fff7d5'
 const cut=g.e.find(o=>o.k==='cut'&&t>=o.t&&t-o.t<3)
 function path(color,...v){
  c.beginPath();c.moveTo(v[0],v[1])
  for(let i=2;i<v.length;i+=2)c.lineTo(v[i],v[i+1])
  c.fillStyle=color;c.fill()
 }
 function ray(x,y,x1,y1,w,col){
  const dx=x1-x,dy=y1-y,s=w/(Math.sqrt(dx*dx+dy*dy)||1)
  path(col,x+dy*s,y-dx*s,x1,y1,x-dy*s,y+dx*s)
 }
 function glow(x,y,r,col,a){
  if(!(r>1&&a>.01))return
  const b=c.createRadialGradient(x,y,0,x,y,r)
  b.addColorStop(0,col);b.addColorStop(.38,col+'84');b.addColorStop(1,col+'00')
  c.save();c.globalAlpha*=sat(a);c.globalCompositeOperation='lighter'
  c.fillStyle=b;c.fillRect(x-r,y-r,2*r,2*r);c.restore()
 }
 function oval(x,y,w,h,col,l=0){
  if(!(w>.1&&h>.1))return
  c.beginPath();c.ellipse(x,y,w,h,0,0,tau)
  if(l>0){c.lineWidth=l;c.strokeStyle=col;c.stroke()}else{c.fillStyle=col;c.fill()}
 }
 function glint(x,y,r,col){
  for(let i=0;i<2;i++){
   const z=i?r*.7:r,q=z*.125
   path(i?bone:col,x-z*1.35,y,x-q,y-q,x,y-z,x+q,y-q,x+z*1.35,y,x+q,y+q,x,y+z,x-q,y+q)
  }
 }
 // Animated blade with independent cutting edge, lacquer core, and trailing filament.
 function crescent(r,aspect,start,end,width,col){
  if(width<.05)return
  let a=[],b=[]
  for(let i=0;i<=24;i++){
   let u=i/24,p=start+(end-start)*u,v=width*sin(Math.PI*u)*(.4+u)
   let x=cos(p),y=sin(p)*aspect
   a.push(x*r,y*r);b.unshift(x*(r-v),y*(r-v))
  }
  path(col,...a,...b)
 }
 function surge(x,y,n,start){
  if(!start||start>t)return
  let age=t-start,col=n?scarlet:amber
  let amp=sat((age+1)/9)*(g.win&&!(n?g.life:g.boss)?sat(1-(t-g.win)/14):1)
  if(!amp)return
  c.save();c.globalAlpha=amp;c.translate(x,y)
  if(!front){
   glow(0,-90,167+12*sin(age*.08),col,.46)
   // Columns of corona at the two edges of the silhouette.
   for(let i=0;i<16;i++){
    let m=i%2?1:-1,z=(age*(.018+noise(i)*.011)+noise(i+55))%1
    let xx=m*(23+noise(i)*37+14*z),yy=-z*148
    let w=(8+14*noise(i+6))*sin(z*3.14),h=46+87*noise(i+78)
    let twist=sin(i+age*.16)*10
    if(n){
     path('#e0083188',xx-w,yy,xx-w+twist,yy-h*.5,xx+twist*.4,yy-h*.34,xx+twist*2,yy-h,xx+w,yy-h*.29,xx+w*.6,yy)
     path('#180813de',xx-w*.77,yy,xx+twist*.72,yy-h*.36,xx+twist*1.5,yy-h*.78,xx+w*.9,yy-h*.17)
     ray(xx-w*.8,yy,xx+twist,yy-h*.58,1.3,scarlet)
    }else{
     ray(xx,yy,xx+m*13,yy-h,w*.52,'#ffb31464')
     ray(xx,yy,xx+m*13,yy-h,1.25,'#feec90ed')
    }
   }
   if(y>-15){c.save();c.scale(1,.17);glow(0,0,103,col,.68);c.restore()}
  }else{
   // Rising motes on both sides, kept clear of the face.
   for(let i=0;i<21;i++){
    const u=(noise(i+5)+age*(.008+noise(i)*.01))%1
    const px=(i%2?-1:1)*(34+noise(i+81)*51+9*sin(i+u*7)),py=-252*u
    const s=sin(u*3.14)*(1.3+noise(i+45)*2)
    if(n){ray(px,py,px+sin(i)*4,py+s*4,s,black);ray(px+1,py,px-2,py+s*2,s*.6,scarlet)}
    else if(i%4===0)glint(px,py,s*1.6,amber)
    else path(bone,px-s*.6,py,px,py+s,px+s*.6,py,px,py-s)
   }
   if(!g.win){
    c.save();c.translate(0,-42);c.rotate(n?-.24:.23)
    const a=age*.08*(n?-1:1)
    for(let i=0;i<2;i++)crescent(76+i*10,.19,a+i*3.14,a+2.7+i*3.14,i?2:6,i?bone:col)
    c.restore()
   }
  }
  c.restore()
 }
 if(!cut){surge(g.j,g.jy||0,1,g.half);surge(g.r,g.ry||0,0,g.halos)}
 
 for(const o of g.e){
  const f=t-o.t,u=f/o.d,n=o.n,k=o.k,col=n?scarlet:amber
  if(front===(k==="sun")||u<0||u>=1||cut&&k!=='cut')continue
  c.save();c.translate(o.x,o.y)
  const a=1-u,b=easeOut(u)
  c.globalAlpha=1-u*u
  switch(k){
   case 'cut':{
    const color=f===1?black:'#ffffff'
    path(color,-650,75,-81,6,-3,-5,650,-75,18,4,-83,12)
    for(let i=0;i<13;i++){let p=noise(i)*tau,r=noise(i+60)*120;ray(0,0,cos(p)*r,sin(p)*r,5,color)}
    break
   }
   case 'arc':case 'swipe':case 'slash':case 'launch':{
    const lift=k==='launch',r=lift?137:(n?166:144),aspect=lift?1.26:.61
    c.scale(n?1:-1,lift||o.t%2?-1:1)
    if(lift)c.translate(-22,-46)
    else c.rotate((noise(o.t)-.5)*.51)
    const angle=-1.24+(lift?3.5:2.55)*b
    const span=(lift?2.45:2.07)*sin(Math.PI*(.18+.82*u))
    const w=(lift?41:29)*a
    crescent(r+6,aspect,angle-span*1.3,angle+.05,w*1.35,col+'70')
    crescent(r,aspect,angle-span,angle,w,n?black:'#ff8421')
    crescent(r+1,aspect,angle-span,angle,w*.45,col)
    crescent(r,aspect,angle-span*.84,angle,w*.133,bone)
    crescent(r+11,aspect,angle-span*1.42,angle-.12,w*.066,col)
    crescent(r-22,aspect,angle-span*1.6,angle-.38,w*.09,col)
    glow(r*cos(angle),r*aspect*sin(angle),43,col,.68*a)
    break
   }
   case 'ring':case 'shock':{
    let shock=k==='shock',r=(shock?289:106)*b
    c.scale(1,shock?.145:1)
    oval(0,0,r,r,col,(shock?20:4)*a)
    oval(0,0,r*.98,r*.98,bone,(shock?7:1.5)*a)
    for(let i=0;i<4;i++){let p=i*tau/4+u; crescent(r*.89,1,p,p+1.23,a*(shock?37:11),col+'a8')}
    if(shock)for(let i=0;i<32;i++){
     let x=(noise(i)*2-1)*r
     ray(x,0,x*1.5,-noise(i+4)*550*sin(u*3.14),noise(i)*7,'#ffc980ca')
    }
    break
   }
   case 'dust':case 'burst':case 'fracture':{
    const dust=k==='dust',shards=k==='fracture'
    if(!dust){
     glow(0,0,99*a,col,.94)
     glint(0,0,49*a*a,col)
    }
    for(let i=0;i<(dust?18:32);i++){
     const j=o.t+i*37,p=(dust?-Math.PI:tau)*noise(j)
     const r=(noise(j+18)*117+24)*(dust?.75:shards?1.32:1)*b
     const x=cos(p)*r,y=sin(p)*r*(dust?.5:.84)+(dust?37:shards?152:39)*u*u
     const w=noise(j+51)*4+1
     if(dust||shards){
      let tilt=w*sin(u*9+i)
      path(dust?'#826068':i%3?amber:bone,x-w,y+tilt,x+tilt,y-2*w,x+w,y-tilt,x-tilt,y+1.4*w)
      ray(x-w,y+tilt,x+tilt,y-2*w,1,dust?'#deada5':bone)
     }else{
      const length=(15+noise(j+35)*69)*a*a
      ray(x,y,x+cos(p)*length,y+sin(p)*length,w*.66,i%3?col:bone)
      if(i%5===0)glint(x,y,5*a,bone)
     }
    }
    break
   }
   case 'anchor':
    glow(0,0,48,col,.77);glint(0,0,20+6*sin(f*.4),col)
    c.rotate(Math.PI*.25+u*1.57)
    c.strokeStyle=col;c.lineWidth=1.6;c.strokeRect(-14,-14,28,28)
    break
   case 'bolt':{
    let w=2+24*a*a
    glow(0,0,117,col,a)
    for(let i=0;i<3;i++){
     let x=0,y=84
     for(let q=1;q<=13;q++){
      let xx=(noise(q*50+i+Math.floor(f/3))-.5)*(i?94:20),yy=y-51
      let z=i?2*a:w
      path(col+'ac',x-z,y,x+z,y,xx+z,yy,xx-z,yy)
      ray(x,y,xx,yy-5,z*.56,bone);x=xx;y=yy
     }
    }
    break
   }
   case 'sun':{
    let r=86*sin(Math.PI*u)**.58
    glow(0,0,2.25*r,col,.78);oval(0,0,r*.6,r*.6,n?'#070410':'#fff4af')
    oval(0,0,r*.61,r*.61,bone,1.8)
    c.rotate(-.27-u*2.7);oval(0,0,r*1.5,r*.18,col,2)
    for(let i=0;i<8;i++){c.rotate(tau/8);crescent(r*(1.9-i%3*.25),1,0,1.43,7*a,col)}
    break
   }
  }
  c.restore()
 }
}


const BOSS_TOTAL=900
function bossInput(t){
 let b={
  fly:t%118>68&&t%118<82?-1:t%118>18&&t%118<31?1:0,
  dir:t%100<80?1:-1,
  light:[31,52,71,107,149,175,241,266,303,358,381,402,464,511,534,603,624,645,669,731,755],
  heavy:[124,201,280,315,424,481,551,704,780],
  jump:[86,209,440,562,752],
  dodge:[334,686],
  mode:false
 }
 for(let k of ['light','heavy','jump','dodge'])b[k]=b[k].includes(t)
 return b
}
class KairoFight extends Fight{
 constructor(snd){
  super(snd,true)
  Object.assign(this,{kairo:true,burstT:-100,half:1,halos:0,boss:100,r:125,ry:-20,j:-180,cam:-27.5,pattern:'beam',due:104,attackT:-100,targetX:-180})
 }
 step(b={}){
  const t=++this.t,x=this.j,y=this.jy
  this.e=this.e.filter(o=>t-o.t<o.d)
  this.trails=this.trails.filter(o=>t-o.t<9)
  this.shake*=.85;this.flash*=.77
  if(t===1||t%150===0&&!this.win)this.play(5,.19)
  if(t>this.until)this.note=''
  if(t-this.last>73)this.combo=0
  if(!this.win){
   this.ry=-20+55*Math.sin(t*.04)
   this.controls(b)
   if(!this.win)this.opponent()
  }else{
   this.J=this.life?19:20
   this.jy+=this.life?.45*Math.sin(t*.09):2
   this.j-=this.life?.3:1.5
  }
  this.j=cl(this.j,-240,15);this.jy=cl(this.jy,-145,75)
  if(Math.abs(this.j-x)+Math.abs(this.jy-y)>7)this.trails.push({x:this.j,y:this.jy,i:this.J,t,k:0})
  this.cam=lerp(this.cam,(this.r+this.j)*.5,.28)
  this.zoom=lerp(this.zoom,Math.min(1.29,448/(this.r-this.j+123)),.21)
 }
 controls(b){
  const t=this.t,fly=cl(b.fly||0,-1,1),dir=cl(b.dir||0,-1,1)
  this.j+=this.jx;this.jx*=.91
  if(t<this.stun){this.J=20;this.jy+=1.7;return}
  if(b.dodge&&t-this.roll>=32){
   this.act=null;this.pending=null;this.iframe=t+16;this.roll=t;this.chain=0
   this.play(0,.72,1.37);this.fx('ring',this.j,this.jy-110,16,1);this.event('dodge')
  }
  if(b.jump&&t-this.burstT>=25){
   this.burstT=t;this.jv=-17;this.play(0,.49,1.35)
   this.fx('ring',this.j,this.jy-35,15,1);this.event('boost')
  }
  this.jv=lerp(this.jv,fly*6,fly?.23:.12)
  this.jy+=this.jv+Math.sin(t*.102)*.55
  if(t-this.roll<13){this.J=18;this.j-=7;return}
  if(b.light||b.heavy)this.pending={heavy:!!b.heavy,until:t+11}
  if(!this.act&&this.pending&&this.pending.until>=t){
   if(t-this.last>45)this.chain=0
   let name=this.pending.heavy?(this.jy<this.ry-15||t-this.burstT<36?'slam':'launcher'):['blade','air','kick','cross'][this.chain%4]
   this.pending=null
   this.act={name,m:moves[name],t,from:this.j,h:this.jy}
   this.actions++;this.end=t+this.act.m[0]
   this.chain=name==='launcher'?0:this.chain+1
   this.play(0,.53,.98+rand(t)*.49)
  }
  let a=this.act
  if(!a){
   if(dir<0||this.r-this.j>162)this.j+=dir*5.2
   this.J=t-this.burstT<14?18:fly>0?21:dir>0?19:Math.floor(t/24)%2?18:20
   return
  }
  const {m,name}=a,d=t-a.t
  const frames={blade:[18,20,19,6,6,20],air:[20,18,19,19,21],kick:[18,9,11,11,11,20],cross:[20,14,13,19],launcher:[21,20,18,17,17,18],slam:[20,21,21,21,19,18]}[name]
  this.J=frames[Math.min(frames.length-1,Math.floor(d*frames.length/m[0]))]
  if(d<=m[1]){
   this.j=lerp(a.from,cl(this.r-m[2]+26,a.from-94,a.from+187),ease(d/m[1]))
   if(!fly&&t-this.burstT>16){
    let target=this.ry+(name==='blade'?15:-17),maxStep=name==='slam'?14:8
    this.jy+=cl(target-this.jy,-maxStep,maxStep)
   }
  }
  if(d===m[1]-3)this.fx(name==='launcher'?'launch':'slash',this.j,this.jy-95,14,1)
  if(d===m[1]&&this.r-this.j<m[2]+38&&Math.abs(this.ry-this.jy)<116)this.contact(name,m)
  if(d+1>=m[0])this.act=null
 }
 contact(name,m){
  const t=this.t,smash=name==='slam',lift=name==='launcher',hard=lift||smash||name==='kick'
  const x=this.r,y=this.ry-120
  this.last=this.hit=this.block=t;this.combo++
  this.boss=Math.max(0,Math.round((this.boss-m[3]*1.01)*100)/100)
  this.shake=hard?9:4;this.flash=hard?.26:.12
  this.fx('burst',x,y,20,1);this.fx('ring',x,y,21,1)
  this.play(smash?4:hard||name==='punch'?2:1,hard?.74:.63,.93+rand(t)*.32)
  if(lift)this.fx('shock',this.r,y,30,1)
  if(name==='air')this.jv=-2
  if(smash){this.fx('cut',x,y,4,1);this.fx('shock',this.r,y,30,1)}
  this.event(name)
  if(this.due-t>48||this.due<t)this.label(({blade:'REDLINE',launcher:'SKY BREAK',air:'AIR STRIKE',slam:'CRASH',kick:'BREAK',cross:'CROSS',punch:'RUSH'})[name])
  if(!this.boss){
   this.win=t;this.play(4,.86,.75);this.play(1,.4,.7)
   this.fx('fracture',x,y,59,0);this.fx('shock',x,y,49,1);this.fx('sun',x,y,46,1)
   if(!smash)this.fx('cut',x,y,4,1)
   this.label('K O',100)
  }
 }
 opponent(){
  const t=this.t
  if(t>this.due+24){
   this.due+=118
   this.pattern=['beam','hand','pillar'][++this.idx%3]
  }
  const d=this.due-t,p=this.pattern
  if(d===48){
   this.targetX=this.j
   this.play(3,.72,p==='beam'?1.28:.97)
   this.label(({beam:'EYE BEAM',hand:'HEAVEN FALLS',pillar:'SOLAR PILLARS'})[p],48)
   this.event(p+' tell')
  }
  if(d===10)this.play(0,.64,p==='hand'?.74:1.04)
  if(d!==0)return
  this.attackT=t
  const dx=Math.abs(this.j-this.targetX)
  const inside=p==='pillar'?(dx<=30||Math.abs(dx-130)<=30):(p==='beam'?this.jy>=-96:dx<=78)
  this.play(p==='hand'?4:1,.71,p==='beam'?.76:.92)
  this.shake=p==='hand'?12:5
  if(p==='hand'){this.fx('shock',this.targetX,0,33);this.fx('dust',this.targetX,0,26)}
  if(p==='pillar')for(let k=-1;k<=1;k++)this.fx('burst',this.targetX+130*k,-6,20)
  if(p==='beam')this.fx('ring',this.r,this.ry-120,23)
  if(!inside||t<this.iframe){
   this.event('evade '+p);this.label('DODGE');return
  }
  this.life=Math.max(0,this.life-26)
  this.jx=-9;this.stun=t+19;this.iframe=t+25;this.J=20;this.act=this.pending=null;this.combo=this.chain=0
  this.fx('burst',this.j+16,this.jy-97,20);this.play(2,.83,.88);this.shake=10;this.flash=.35;this.event('hit '+p)
  if(!this.life){this.win=t;this.label('K O',100)}
 }
}

function perfectKairo(g,demo){
 return !demo&&g instanceof KairoFight&&!g.divine&&g.win>0&&g.boss===0&&g.life===100
}
class DivineFight extends KairoFight{
 constructor(snd){
  super(snd)
  Object.assign(this,{divine:true,half:-90,pattern:'palm',due:Infinity,nextAttack:85,buffer:null,counters:0,strikes:0,jy:18,ry:0,r:104,cam:-38,zoom:1,stamp:-120})
 }
 step(b={}){
  if(this.t<84){
   let t=++this.t
   this.J=t<35?4:t<58?18:19;this.jy=65-58*ease(t/64)
   this.flash*=.85;this.shake*=.84
   if(t===1)this.play(5,.54,.73)
   if(t===23||t===37)this.play(3,.52,t===23?.86:1.15)
   if(t===50){this.flash=.96;this.shake=11;this.play(4,.75,.9);this.fx('ring',this.j,this.jy-95,30,1)}
   return
  }
  super.step(b)
  if(!this.win&&this.t===85)this.label('BREAK THE CORE',43)
 }
 controls(b){
  const t=this.t
  if(b.light||b.heavy)this.buffer={heavy:!!b.heavy,end:t+36}
  if(b.dodge)this.buffer=null
  const fire=!b.dodge&&t>=this.nextAttack&&t>=this.stun&&t-this.roll>=13&&!this.act&&this.buffer&&this.buffer.end>=t
  const heavy=fire&&this.buffer.heavy
  if(fire)this.buffer=null
  super.controls({...b,light:!!fire&&!heavy,heavy:!!heavy})
 }
 contact(name,m){
  const n=++this.strikes
  super.contact(name,[0,0,0,10/1.01])
  this.stamp=this.t;this.shake=11;this.flash=.55;this.play(4,.48,.79+.055*n)
  this.fx('shock',this.r,this.ry-120,33,1)
  this.label(['','FIRST TAP','SECOND TAP','VOID RIPPLE','REDLINE','HALF BREAK','STAR CUT','VOID RIPPLE','CORE SPLIT','FINAL STRIKE','GODSLAYER'][n],26)
  // Pull the blade free between strikes. The two palm attacks push Jin out of range.
  this.nextAttack=this.t+38
  if(n===3||n===7){
   this.due=this.t+69
   this.nextAttack=this.t+110
   this.buffer=null
  }
  if(n===10)this.fx('sun',this.r,this.ry-120,65,1)
 }
 opponent(){
  let d=this.due-this.t
  if(d===42){this.counters++;this.targetX=this.j;this.label('VOID GRIP',38);this.play(0,.6,.75)}
  if(d===0){
   this.play(4,.65,.82);this.shake=9
   if(Math.abs(this.j-this.targetX)<74&&this.t>=this.iframe){
    this.life=Math.max(0,this.life-20);this.stun=this.t+13;this.jx=-9;this.act=null
    this.fx('burst',this.j,this.jy-85,22);this.flash=.42
    if(!this.life)this.win=this.t
   }else this.label('DODGE')
  }
  if(d===-26)this.due=Infinity
 }
}


const INTRO_TOTAL=256
class Transition extends Fight{
 constructor(fx){super(fx,true);Object.assign(this,{scene:true,kairo:true,half:-60,r:125,ry:-20,j:-180})}
 step(){
 let t=++this.t
 this.e=this.e.filter(o=>t-o.t<o.d);this.trails=this.trails.filter(o=>t-o.t<9)
 this.flash*=.78;this.shake*=.84
 let p=[[0,-240,180,125,-20,18],[50,-210,140,125,-70,18],[76,-156,18,125,-40,20],[90,-134,-10,125,-20,19],[103,-32,-46,125,-35,6],[110,-32,-46,125,-35,7],[129,-104,-80,175,-100,18],[141,-100,-55,144,-90,20],[150,-96,-30,42,-55,11],[158,-96,-30,42,-55,20],[179,-218,90,116,-65,18],[193,-162,40,120,-80,19],[205,-34,-56,120,-64,17],[212,-34,-56,120,-64,18],[236,-180,0,125,-20,18],[256,-180,0,125,-20,18]]
 let i=p.findIndex(a=>a[0]>=t),a=p[i-1],b=p[i],f=(t-a[0])/(b[0]-a[0])
 ;[this.j,this.jy,this.r,this.ry]=[1,2,3,4].map(k=>lerp(a[k],b[k],f*f*(3-2*f)))
 this.J=b[5];this.cam=(this.j+this.r)*.5;this.zoom=1.04+.48*Math.max(...[103,150,205].map(n=>cl(1-Math.abs(t-n)/22)))
 if(t===1)this.play(5,.6,.77)
 if(t===25)this.play(3,.8,.69)
 if([90,138,193].includes(t))this.play(0,.68)
 if([99,146,201].includes(t))this.fx(t===201?'launch':'slash',this.j,this.jy-95,16,1)
 if([103,150,205].includes(t)){
 let x=t===150?-53:this.r-34,y=this.ry-110
 this.fx('burst',x,y,24,1);this.fx('ring',x,y,26,1);this.fx('shock',x,y,29,1)
 this.play(t===103?1:t===150?2:4,.85);this.shake=12;this.flash=.82
 }
 if(this.zoom>1.16)this.trails.push({t,k:0,i:this.J,x:this.j,y:this.jy})
 }
}
function prep(imgs,make){
 let sprites=[]
 for(let k=0;k<7;k++){
 let a=make(2720,1530),c=a.getContext('2d');c.drawImage(imgs[k<5?k:k+1],0,0,2720,1530)
 let im=c.getImageData(0,0,2720,1530),p=im.data
 for(let i=0;i<p.length;i+=4){let d=p[i+1]-Math.max(p[i],p[i+2]);if(d>43||p[i+1]>175&&d>21)p[i+3]=0;else if(d>0)p[i+1]=Math.max(p[i],p[i+2])}
 c.putImageData(im,0,0);sprites.push(a)
 }
 return {sprites,bg:imgs[5],sky:imgs[8],void:imgs[9]}
}
// hip pivot, sole, cranial center in reference coordinates
const piv=[[[95,135,100,24],[296,134,319,37],[483,135,511,31],[680,135,693,66],[94,281,103,172],[288,281,295,181],[452,281,480,185],[665,281,661,177],[89,427,100,318],[280,427,276,315],[461,427,445,324],[665,410,654,314]],[[98,135,99,25],[290,135,318,37],[482,135,510,31],[670,135,715,62],[96,281,99,171],[283,281,294,182],[465,281,480,187],[685,281,648,180],[92,427,99,319],[279,427,274,315],[467,427,445,324],[680,427,696,354]],[[96,135,109,42],[291,135,301,36],[483,135,492,36],[684,135,694,66],[94,281,111,196],[288,285,290,181],[483,274,493,177],[666,279,673,177],[95,425,112,317],[297,414,314,334],[480,429,504,345],[683,429,700,350]],[[94,136,102,36],[291,136,292,69],[488,135,487,33],[675,135,697,36],[95,281,100,170],[279,265,267,181],[488,282,488,167],[677,279,702,214],[94,427,75,324],[290,427,310,333],[484,415,440,340],[679,430,625,397]],[[96,135,103,26],[295,135,301,37],[489,135,484,24],[666,135,668,22],[96,280,131,189],[292,282,295,181],[464,281,480,185],[660,282,661,178],[88,427,97,318],[280,427,265,318],[462,413,445,324],[679,427,692,356]]]
const ink='#100e19',gold='#ffd46b',red='#ff3046',cream='#fff0d9'
function render(c,art,g,hud=true){
let t=g.t,cam=g.cam,Z=Math.min(g.zoom,426/(186-Math.min(g.jy,g.ry))),T=t/60
function box(x,y,w,h,col){c.fillStyle=col;c.fillRect(x,y,w,h)}
function poly(col,...p){c.fillStyle=col;c.beginPath();for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);c.closePath();c.fill()}
function line(x,y,X,Y,col,w=1){c.beginPath();c.strokeStyle=col;c.lineWidth=w;c.moveTo(x,y);c.lineTo(X,Y);c.stroke()}
function oval(x,y,w,h,col,width=0){if(w<=0||h<=0)return;c.beginPath();c.ellipse(x,y,w,h,0,0,pi*2);if(width){c.strokeStyle=col;c.lineWidth=width;c.stroke()}else{c.fillStyle=col;c.fill()}}
function glow(x,y,r,col,a){let b=c.createRadialGradient(x,y,0,x,y,r);b.addColorStop(0,col);b.addColorStop(1,col+'00');c.save();c.globalAlpha*=a;c.globalCompositeOperation='lighter';box(x-r,y-r,r*2,r*2,b);c.restore()}
function star(x,y,r,col){glow(x,y,r*1.6,col,.8);poly(col,x,y-r,x+2,y-2,x+r*.83,y,x+2,y+2,x,y+r,x-2,y+2,x-r*.83,y,x-2,y-2);oval(x,y,r*.11,r*.11,'white')}
function txt(str,x,y,size,color,align='center'){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ1230/456789',bits=['0e11111f111111','1e11111e11111e','0f10101010100f','1e11111111111e','1f10101e10101f','1f10101e101010','0f10101711110f','1111111f111111','1f04040404041f','0702020202120c','11121418141211','1010101010101f','111b1515111111','11191915131311','0e11111111110e','1e11111e101010','0e11111115120d','1e11111e141211','0f10100e01011e','1f040404040404','1111111111110e','111111110a0a04','11111115151b11','11110a040a1111','11110a04040404','1f01020408101f','040c040404040e','0e11010204081f','1e01010e01011e','0e11131519110e','01010204081010','02060a121f0202','1f10101e01011e','0e10101e11110e','1f010204080808','0e11110e11110e','0e11110f01010e']
 let z=Math.round(size/7),len=(str.length*6-1)*z;x=Math.round(x-(align==='left'?0:align==='right'?len:len/2))
 for(let a of str){let b=bits[alphabet.indexOf(a)];if(b)for(let j=0;j<7;j++)for(let m=0;m<5;m++)if(parseInt(b.slice(2*j,2*j+2),16)&(16>>m))box(x+m*z,y+(j-7)*z,z,z,color);x+=6*z}
}
function gradient(y,h,...colors){let b=c.createLinearGradient(0,y,0,y+h);colors.forEach((v,i)=>b.addColorStop(i/(colors.length-1),v));box(-180,y,920,h,b)}

const evolved=g.half&&t>=g.half
function slot(k,i){
 if(!k&&g.kairo&&i>=18)return [4,[7,4,6,7,10,7][i-18]]
 if(!k&&evolved)return [4,!g.kairo&&t-g.half<30?Math.min(2,Math.floor((t-g.half)/9)):[1,4,4,11,3,4,5,6,8,1,9,10,3,4,5,11,1,6,7,5,7,7,11,11][i]]
 return [k+(i>=12?2:0),i%12]
}
function actor(k,i,x,y,alpha=1,reflect=false){
 let [sheet,id]=slot(k,i),[ax,ay]=piv[sheet][id],s=1.53,ix=id%4*195,iy=[0,147,292][id>>2],f=2720/780
 if(sheet===2&&id===2)ix-=1
 let sw=sheet===2&&id===2?202:195
 if(sheet===2&&id===3){ix+=9;sw-=9}
 c.save()
 if(g.divine&&!k){
 let [,,hx,hy]=piv[sheet][id],eyeX=x+(hx-ax)*s,eyeY=y+(hy-ay+1)*s
 if(alpha>.9){
  for(let m=0;m<18;m++){
   let f=(rand(m)+t*.016)%1,px=x+Math.sin(m*13+t*.04)*(42+26*f)
   poly(m%3?'#ed1239bb':'#140516',px,y-174*f,px+7,y-152*f,px+14,y-206*f-22)
  }
  glow(x,y-93,125,red,.34)
 }
 c.filter='brightness(37%) contrast(155%)'
 c.translate(Math.round(x),Math.round(y));c.scale(s,s);c.globalAlpha*=alpha
 c.drawImage(art.sprites[sheet],Math.round(ix*f),Math.round(iy*f),Math.floor(sw*f),Math.floor(146*f),ix-ax,iy-ay,sw,146)
 c.restore()
 if(alpha>.9){
  star(eyeX+7,eyeY+6,10,'#81ffff')
  line(eyeX+6,eyeY+6,eyeX+30,eyeY+4,'#afffff',2)
  for(let n=0;n<3;n++)line(eyeX-8+n*4,eyeY+18,eyeX-16+n*5,eyeY+31,red,2)
  let px=x+53,py=y-94+Math.sin(t*.1)*7
  glow(px,py,36,red,.8);oval(px,py,14,14,'#03020c');oval(px,py,24,4,red,2)
 }
 return
 }
 c.translate(Math.round(x),Math.round(y));c.scale(k?-s:s,reflect?-s*.65:s);c.globalAlpha*=alpha;c.drawImage(art.sprites[sheet],Math.round(ix*f),Math.round(iy*f),Math.floor(sw*f),Math.floor(146*f),ix-ax,iy-ay,sw,146);c.restore()
}
let cut=g.e.find(o=>o.k==='cut'),frame=cut?t-cut.t:-1,fin=g.win?t-g.win:-1
let rise=-Math.min(g.jy,g.ry),stage=g.kairo?535:625+Math.min(28,rise*.14),shimmer=.5+.5*Math.sin(T*3)
c.save();c.imageSmoothingEnabled=false;c.translate(Math.sin(t*23)*g.shake,Math.cos(t*46)*g.shake*.82)
box(-50,-50,650,1100,ink)
function eye(ix,x,y,w){let f=2720/780;c.drawImage(art.sprites[5],((ix%2?486:292)-87)*f,Math.floor(ix/2)*510,174*f,510,x-w/2,y-w*66/174,w,w*146/174)}
let ending=!g.kairo&&fin>=0&&!g.boss,z=ending?fin:-1
if(g.divine){
 gradient(-40,1080,'#090618','#21134d','#361949','#0c0622','#04020f')
 let cx=270+(g.r-cam)*Z,cy=stage+(g.ry-120)*Z
 for(let i=0;i<290;i++){
 let a=rand(i)*pi*2+t*.003,r=12+((rand(i+11)*850+8500-t*(.7+rand(90+i)*2))%850+850)%850
 let x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r
 line(x,y,x+Math.cos(a)*(2+r*.024),y+Math.sin(a)*(2+r*.024),i%4?'#b58aff85':'#ffe9df',i%3?1:2)
 }
 for(let i=0;i<8;i++){let r=70+(850+i*68-t*1.6%550)%550;oval(cx,cy,r,r*.79,'#8869ff39',2)}
}else 
if(!g.kairo){
let hitWorld=z>=98?cl(1-(z-98)/32):0,merge=z<0?0:Math.pow(cl((z-38)/60),2.3),other=g.unlocked?1:ease((z-98)/23)
let worldClock=(z>=78&&z<98)?t-z+78:z>=98?t-20:t
let extra=42+Z*19,bw=W+extra*2,bh=bw*16/9,ox=Math.round(-extra-cam*.10+7*Math.sin(worldClock*.022)),oy=Math.round((960-bh)*.43+rise*.12+4*Math.sin(worldClock*.032))
c.save()
if(hitWorld)c.translate(Math.sin(z*1.8)*hitWorld*13,Math.cos(z*1.4)*hitWorld*18)
c.drawImage(art.bg,ox,oy,bw,bh)
let skyX=ox+bw*.5,skyY=oy+bh*308/960,dy=oy+bh*445/960,sw=bw/540
// Interrupt the skyline with drifting strata of ember clouds.
c.save();c.beginPath();c.rect(-30,-20,600,dy+24);c.clip()
if(other){c.globalAlpha=other*.59;gradient(-20,dy+32,'#011735','#192761','#491561','#250e48');c.globalAlpha=1}
for(let i=0;i<42;i++){
 let xx=((rand(i)*1050+worldClock*(.19+rand(i+8)*.72))%970)-240,yy=skyY-76+rand(117+i)*172
 let size=rand(i+9)*90+20
 poly(other?'#c297ff1c':'#ff716419',xx,yy,xx+size,yy-5,xx+size*1.17,yy-1,xx+size*2.7,yy+1)
}
glow(skyX,skyY,135,other?'#674cff':'#ff2b22',.19+shimmer*.12)
oval(skyX,skyY,60*sw,60*sw,'#0c0812c9')
for(let i=0;i<7;i++){
 c.strokeStyle=i%2?'#ffd589d0':other?'#9db8ff':'#ff6043';c.lineWidth=1+i%2;let a=worldClock*.013*(i%2?-1:1)+i*.89
 c.beginPath();c.arc(skyX,skyY,60*sw+Math.sin(i+t*.04)*2,a,a+.18+shimmer*.13);c.stroke()
}
// Three independent rows on each horizon. The towers travel towards a common fault.
for(let side of [-1,1])for(let row=0;row<3;row++){
 let edge=side<0?-28:dy+6
 let near=side<0?148:32
 for(let b=0;b<26;b++){
 let seed=b+row*79+side*502,w=34+(2-row)*7,xx=b*w-241-cam*(row+1)*.083+Math.sin(worldClock*.012+row)*17*side
 if(xx>569||xx+w<-18)continue
 let ht=near+rand(seed+17)*(side<0?76:41)-row*15
 let tip=lerp(edge-side*ht,skyY-side*(9+rand(seed)*35),merge)
 let y=Math.min(edge,tip),sz=Math.abs(tip-edge)
 c.globalAlpha=cl((.26+row*.16+merge*.29)*(other&&z>100?cl(1-(z-100)/28):1))
 box(xx,y,w-1,sz,['#260f29','#120e23','#0c0a18'][row]);box(xx,tip,3,side*-16,'#080616')
 box(xx+w-10,y,6,sz,'#320d22')
 for(let f=0;f<6;f++){
 let k=rand(seed*12+f);if(k<.29)continue
 let py=tip+side*(6+f*10)
 if((edge-py)*side<0)continue
 box(xx+5,py,Math.round(k*14),2,Math.sin(worldClock*.037+k*29)>.37?(other?'#68caff':'#ffae6b'):'#6a3444')
 }
 }}
c.globalAlpha=1
if(other&&z<0)gradient(skyY-26,92,'#341d4500','#45145460','#1c081500')
c.restore()
let ghost=z>=0?cl((z-13)/29):0
let cycle=(t+35)%370,watch=ending?ghost:!g.win?cl(Math.min((cycle-145)/24,(267-cycle)/26)):0
if(watch>0){
 let cx=lerp(skyX,270,ghost),cy=lerp(skyY+7*Math.sin(T*2),312,ghost)
 let size=lerp(300,506,ghost)
 let ix=z>=0?Math.floor(cl((z-115)/29)*5):Math.ceil((1-watch)*5)
 c.save();c.globalAlpha=watch*(ending?1:.87)
 eye(ix,cx,cy,size*.67)
 c.restore()
}
if(merge>0&&z<133){
 glow(270,skyY,290,'#ffb34e',hitWorld*.77)
 let len=290*merge
 poly('#ffb537',270-len,skyY,270,skyY-4*hitWorld,270+len,skyY,270,skyY+4*hitWorld)
}
// Actual train carriages on the far railway, moving behind the trusses.
let head=((worldClock*2.6+120)%1270)-170,ty=oy+449*sw
c.save();c.beginPath();c.rect(-40,ty-5,620,60*sw);c.clip()
for(let m=0;m<8;m++){
 let px=Math.floor(head-m*148)
 if(px<-165||px>580)continue
 c.drawImage(art.bg,Math.round((m?58:104)*2.8),1257,427,153,px,ty,149,55*sw)
 box(px,ty+1,2,54*sw,'#221928')
 for(let j=0;j<6;j++){let v=rand(m*12+j);box(px+8+j*23,ty+10*sw,13,13*sw,v>.32?'#ffa46454':'#14182775')}
}
c.restore()
if(head<530){glow(head+145,ty+29*sw,36,'#ff9b4b',.87);box(head+143,ty+29*sw,5,3,'#fff6b8')}
for(let j=0;j<22;j++){
 let xx=head+129-j*2,yy=660+rand(j+76)*220
 box(xx,yy,6+rand(j+10)*24,1+rand(j)*2,'#ffbd6440')
}
for(let i=0;i<24;i++){
 let xx=(i*173+worldClock*.36)%720-95,yy=508+rand(i*59)*273
 let sz=(worldClock*.022+rand(i))%1
 oval(xx,yy,19*sz,3*sz,'#ffccd429',.85)
}
for(let i=0;i<50;i++){
 let u=(worldClock*(.0011+rand(i)*.002)+rand(i+16))%1
 let xx=rand(i+322)*620-40+Math.sin(u*6+i)*19
 let y=670-u*(170+watch*300+merge*120)
 if(rand(i+100)<.72&&!watch&&!ending)continue
 c.save();c.translate(xx,y);c.rotate(i+u*5);c.globalAlpha=Math.sin(pi*u)*.85
 let r=rand(i+38)*(3+watch*6)+1
 poly('#180f1e',-r,0,-r*.45,-r,r*.71,-r*.62,r,r*.44,0,r)
 line(-r,0,-r*.45,-r,other?'#885ea3':'#ec7852',1);c.restore()
}
c.restore()

}else{
c.drawImage(art.sky,-50-cam*.14+12*Math.sin(T*.72),-86-g.jy*.23+20*Math.sin(T),640,1138)
for(let i=0;i<78;i++){
 let x=rand(i)*690-65-cam*.3,y=(rand(i+8)*1150+t*(1+rand(i)*7))%1150-90
 if(i%4)line(x,y,x-5,y+rand(i)*59,'#ffdea932',1)
 else{let r=rand(i)*10+3;poly('#241834',x,y,x+r,y-4,x+r*.6,y+r,x-3,y+r*.5);line(x,y,x+r,y-4,gold)}
}
glow(310,510,290,'#ec673a',.26)
}
gradient(0,960,'#09081540','#1a071424','#0a091550','#0c0610ef')
for(let i=0;i<88;i++){
 let x=((rand(i)*1000+t*.7)%1000)-200-cam*.25,y=780-(rand(i+8)*680+t*(.4+rand(i+1)))%660
 box(x,y,1+i%3,2,i%5?'#ff80806b':'#ffd593c0')
}
for(let i=0;i<26;i++){let x=(i*127+t*2)%780-80,y=(i*97+t*8)%870;line(x,y,x-5,y+15,'#ffd9b522',1)}
gradient(665,320,'#08071100','#0a0811ad','#080711fe')
c.save();c.translate(270,stage);c.scale(Z,Z);c.translate(-cam,0)
let J=g.j,R=g.r,A=g.J,B=g.R,bY=g.ry||0

if(!g.kairo)for(let [x0,k,i,y] of [[J,0,A,g.jy],[R,1,B,bY]]){
 oval(x0,0,Math.max(32,69+y*.16),10,'#000009a3');actor(k,i,x0,4-y*.65,.12,true)
}
spectacle(c,g,'back')
for(let o of g.trails)actor(o.k,o.i,o.x,o.y,(9-t+o.t)*.027)
let [rx,ry,hx,hy]=piv[B>=12?3:1][B%12],hX=R+(rx-hx)*1.53,hY=bY+(hy-ry)*1.53
if(!g.kairo&&(!g.win||g.boss>0)){
 glow(hX,hY,55,'#ffb235',.3)
 for(let m=g.halos?2:0;m>=0;m--){
 let u=m?ease((t-g.halos-4*m)/21):1
 if(u<=0)continue
 let rad=(30+17*m)*u,f=(m%2?1:-1)*T*(1+m*.4)+m*4
 c.beginPath();c.arc(hX,hY,rad,0,m?pi*2:pi*1.72);c.strokeStyle='#ffae3277';c.lineWidth=4;c.stroke()
 c.strokeStyle='#ffe78b';c.lineWidth=1.6;c.stroke()
 if(!m){box(hX+11,hY-27,4,4,gold);box(hX+19,hY-22,3,3,gold)}
 star(hX+rad*Math.cos(f),hY+rad*Math.sin(f),6+m*2,gold)
 }}
function enemy(){
if(g.divine){
 let x=R,y=bY-120,d=g.due-t,age=t-g.stamp
 c.save()
 if(!g.boss)c.globalAlpha=cl(1-fin/45)
 let recoil=cl(1-age/16)*18
 x+=recoil
 glow(x,y,186,'#984fff',.43)
 c.drawImage(art.void,0,0,320,920,x-134,y-162,268,771)
 c.save();c.translate(x,y);c.rotate(-.43)
 for(let i=0;i<5;i++)oval(0,0,42+i*12+Math.sin(T*6+i)*7,15+i*3,i%2?'#a57eff88':'#ffb870b8',1.5)
 glow(0,0,72,'#ff9348',.59);oval(0,0,33,31,'#040215');oval(0,0,33,31,cream,2)
 for(let i=0;i<g.strikes;i++){
 let a=i*2.7+.3
 for(let n=0;n<6;n++){
 let b=a+rand(n)*.26;line(Math.cos(b)*(30+n*10),Math.sin(b)*(30+n*10),Math.cos(a+rand(n+1)*.26)*(40+n*10),Math.sin(a+rand(n+1)*.26)*(40+n*10),'#ff354c',3)
 }}
 c.restore()
 if(!g.boss){glow(x,y,cl(fin/24)*250+2,'#ff3028',.56);line(-450,y,440,y,cream,Math.max(1,16-fin*.4))}
 else if(!g.win){
 let active=d<=42&&d>=-25
 let u=active?cl(Math.min((42-d)/35,(d+25)/18)):0
 let px=lerp(x-42,g.targetX,u),py=lerp(y+70+12*Math.sin(T*4),g.jy-84,u),size=110+u*94
 if(active&&d>0){box(g.targetX-74,-520,148,990,'#6652ff44');for(let s of [-1,1])line(g.targetX+s*74,-520,g.targetX+s*74,420,'#a8cdff',2)}
 c.drawImage(art.void,320,d<=0&&active?362:0,360,360,px-size/2,py-size/2,size,size)
 if(d>0)star(px,py+size*.12,9+u*30,'#6ddaff')
 }
 c.restore();return
}

 if(!g.kairo){actor(1,B,R,bY);return}
 let y=bY-120,d=g.due-t,p=g.pattern,alive=!g.win,warning=alive&&d<=48&&d>0,impact=alive&&d<=0&&d>-17
 let lunging=g.scene?t>=134&&t<169:warning&&d<16||impact
 let fade=!g.boss?cl(1-fin/54):1
 function piece(x,y,w,h,dx,dy,s){
 let f=2720/780;c.drawImage(art.sprites[6],x*f,y*f,w*f,h*f,dx,dy,w*s,h*s)}
 c.save();c.globalAlpha=fade
 glow(R,y,163,'#fa591f',.25)
 for(let i=0;i<16;i++){
 let a=i*2.39+T*.46,r=102+18*Math.sin(i+T*3),x=R+Math.sin(a)*r,h=y+Math.cos(a)*r
 poly('#190e22',x,h,x+7,h-14,x+4,h+5,x-3,h+14);line(x,h,x+7,h-14,gold)}
 c.save()
 c.beginPath();c.moveTo(R-240,y-150);c.lineTo(R+350,y-150)
 for(let i=0;i<=48;i++)c.lineTo(R+350-i*13,y+148+rand(i)*23+8*Math.sin(i+T*4))
 c.closePath();c.clip()
 if(lunging)piece(368,0,336,218,R-94*1.35,y-86*1.35,1.35)
 else piece(145,0,201,218,R-65*1.45,y-75*1.45,1.45)
 c.restore()
 star(R,y,warning?14+(48-d)*.75:10+shimmer*6,gold)
 if(!g.scene&&!lunging&&alive)piece(151,235,174,191,R-95+9*Math.sin(T*3),y+46+10*Math.cos(T*4),.52)
 c.restore()
 if(!warning&&!impact)return
 c.save()
 let strength=warning?1-d/48:1+d/17
 c.globalAlpha=warning?.36+.42*strength:strength
 let beam=p==='beam',hand=p==='hand'
 for(let k of p==='pillar'?[-130,0,130]:[0]){
 let x=g.targetX+k,r=hand?78:30
 c.save()
 if(beam){c.translate(0,-95);c.rotate(Math.PI/2);x=0;r=96}
 box(x-r,-660,2*r,1320,warning?'#ff8b223b':'#ffa300ac')
 for(let u of [-1,1]){box(x+u*r,-660,2,1320,gold);box(x+u*r*(1-strength),-660,2,1320,cream)}
 if(impact&&!hand){box(x-r*.68,-660,r*1.36,1320,'#ffec82');box(x-r*.42,-660,r*.84,1320,'white')}
 c.restore()
 if(beam&&impact){star(R,y,46,gold);star(R-48,-96,33,cream)}
 if(hand)piece(455,239,130,180,x-86,-555+ease((10-d)/15)*462,1.34)
 if(beam)line(R,y,R-48,-96,gold,impact?9:2)
 }
 c.restore()
}
enemy();actor(0,A,J,evolved&&!g.kairo&&t-g.half<30?g.jy-26*Math.sin(pi*(t-g.half)/30):g.jy)
if(frame>=0&&frame<3){c.save();c.globalCompositeOperation='source-atop';c.filter='none';box(cam-400,-800,800,1400,frame===1?'#fff':'#08070a')
 c.save();c.filter=frame===1?'brightness(0%)':'brightness(0%) invert(100%)';enemy();actor(0,A,J,g.jy||0);c.restore();c.restore()}

spectacle(c,g,'front')
c.restore();c.restore()
if(frame<0&&g.flash>.01)box(0,0,W,H,'rgba(255,215,164,'+g.flash*.49+')')
if(z>210)box(0,0,W,H,'rgba(8,5,16,'+cl((z-210)/15)+')')
if(g.scene){
 if(t<64){
 c.save();c.globalAlpha=cl((64-t)/14);box(0,0,W,H,ink)
 eye(5-Math.floor(cl((t-8)/30)*5),270,398,870-2*t)
 if(t>26)star(270,398,86*cl((t-26)/14),gold)
 c.restore()
 }
 box(0,0,W,82,ink);box(0,878,W,82,ink)
 if(t>=218){txt('K A I R O',270,194,35,gold);txt('F L Y',270,715,21,cream)}
}
if(z>=165&&z<211){box(85,680,370,76,'#120715ce');txt('HALF ECLIPSE',270,716,28,cream);txt('DEMI HEVEN DIVINE',270,743,14,red)}
if(g.divine&&t<85){
 box(0,632,540,119,'#080514de')
 txt('FLAWLESS',270,663,14,gold)
 txt('FULL DIVINE FORM',270,709,28,cream)
 txt('TWO TAPS   /   S1',270,737,14,red)
}
if(hud&&!(g.divine&&t<85)&&!g.scene&&z<36&&!(frame>=0&&frame<3)){
gradient(0,178,'#090714f8','#0d0c1800')
txt('E C L I P S E',270,58,21,cream)
for(let i=0;i<2;i++){
 let a=i?290:36,b=i?gold:red
 txt(i?(g.divine?'SPACE GOD':g.kairo?'KAIRO':'RAI'):'JIN',i?504:36,92,21,cream,i?'right':'left')
 box(a,105,214,11,'#0a0712');let w=210*(i?g.boss:g.life)/100;box(a+2+(i?210-w:0),107,w,7,b)
 for(let q=1;q<5;q++)box(a+q*43,106,2,9,'#17111da1')
}
poly(gold,270,95,279,110,270,125,261,110);poly(ink,270,101,275,110,270,119,265,110)
box(38,121,210,4,'#221223');box(38,121,evolved?210:g.energy*2.1,4,evolved?'#ff3455':cream)
if(evolved||g.ready)txt(g.divine?'FULL DIVINE':evolved?'HALF ECLIPSE':'ECLIPSE READY',37,148,14,'#ff8390','left')
if(g.halos)txt('THREE HALOS',503,148,14,gold,'right')
if(g.divine&&fin<0){
 txt(g.strikes+' / 10',503,148,14,gold,'right')
 const ready=cl(1-(g.nextAttack-t)/(g.nextAttack-g.stamp))
 box(38,121,210,4,'#29132f');box(38,121,210*ready,4,ready===1?'#98ffff':red)
 txt(ready===1?'STRIKE':g.due-t>0&&g.due-t<=42?'DODGE':'CHARGING',37,177,14,ready===1?'#98ffff':cream,'left')
}
if(g.combo>=2&&fin<0){txt(g.combo+' HIT',34,218,24,'#180812','left');txt(g.combo+' HIT',32,216,24,cream,'left')}
let note=g.divine&&fin>=0&&!g.boss?'GODSLAYER':fin>=0?(g.boss?'DEFEAT':'K O'):g.note
if(note){let z=note.length*9+17;poly('#140a17cf',270-z-8,685,270+z+8,685,270+z,722,270-z,722);txt(note,270,714,21,/GOLD|SOLAR|HALOS/.test(note)?gold:cream)}
if(fin>35&&!ending){txt(g.boss?(g.divine?'SPACE GOD':g.kairo?'KAIRO':'RAI'):'JIN KUROSE',270,769,28,cream);txt('E C L I P S E    /    0 4',270,805,13,gold)}
}
}

;(()=>{
const el=id=>document.getElementById(id),canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d'),pad=document.querySelector('nav')
const keyMap={ArrowLeft:'left',ArrowRight:'right',KeyA:'left',KeyD:'right',KeyJ:'light',KeyK:'heavy',Space:'jump',ArrowUp:'jump',KeyW:'jump',KeyL:'dodge',KeyX:'dodge',KeyE:'mode'}
const down=new Map(),edges=new Set(),voices=new Set(),tick=1000/60
let art,g,demo=false,active=false,paused=false,acc=0,last=0,ac,sounds
let divineUnlocked=false
const divineKey='eclipse.divine.v1'
try{divineUnlocked=localStorage.getItem(divineKey)==='1'}catch{}
const saveKey='eclipse.bridge.half.v1'
let unlocked=false,firstRound=false,firstVictory=false,saved=false
try{unlocked=saved=localStorage.getItem(saveKey)==='1'}catch{}
function grant(){
 if(demo||unlocked||!firstRound||!g.win||g.boss!==0||g.t-g.win<165)return
 unlocked=true;firstVictory=true
 try{localStorage.setItem(saveKey,'1');saved=true}catch{}
}
function audioOn(){
 try{
 if(!ac){ac=new AudioContext()
 fetch(files.audio).then(r=>r.arrayBuffer()).then(b=>ac.decodeAudioData(b)).then(s=>sounds=s).catch(()=>{})}
 ac.resume().catch(()=>{})
 }catch{}
}
function fx(t,i,v=1,rate=1){
 if(!sounds||!active||!ac||!Number.isFinite(cues[i+1]))return
 let n=ac.createBufferSource(),amp=ac.createGain()
 n.buffer=sounds;n.playbackRate.value=rate;amp.gain.value=.72*v;n.connect(amp);amp.connect(ac.destination)
 voices.add(n);n.onended=()=>{voices.delete(n);amp.disconnect()};n.start(0,cues[i],cues[i+1]-cues[i])
}
function updateButtons(){
 const live=!!g.half,ready=!!g.ready&&!live,b=el('mode')
 if(el('jump').dataset.flight!==String(!!g.kairo)){
 el('jump').dataset.flight=String(!!g.kairo)
 el('jump').innerHTML=g.kairo?'Up<kbd>W / ↑</kbd>':'Jump<kbd>Space</kbd>'
 b.innerHTML=g.kairo?'<strong>Down</strong><kbd>S / ↓</kbd>':'<strong>Half Eclipse</strong><kbd>E</kbd>'
 }
 b.classList.toggle('ready',!g.kairo&&ready);b.classList.toggle('live',!g.kairo&&live)
 if(g.kairo){b.disabled=false;return}
 b.disabled=firstRound||live||!ready
 let label=firstRound?(firstVictory?'Unlocked':'Locked'):live?'Eclipse active':ready?'Activate Eclipse':'Half Eclipse'
 if(b.firstElementChild.textContent!==label)b.firstElementChild.textContent=label
}
function reset(){
 down.clear();edges.clear()
 for(let b of pad.children)b.classList.remove('down')
 for(let n of voices)n.stop()
 voices.clear()
}
function enterIntro(){
 firstRound=false
 down.clear();edges.clear()
 for(let b of pad.children)b.classList.remove('down')
 g=new Transition(fx);pad.hidden=true
 canvas.setAttribute('aria-label','The worlds collide. Kairo appears.')
}
function enterKairo(){
 firstRound=false
 down.clear();edges.clear()
 for(let b of pad.children)b.classList.remove('down')
 g=new KairoFight(fx);pad.hidden=demo;updateButtons()
 canvas.setAttribute('aria-label','Jin faces Kairo. Half Eclipse is active.')
}
function enterDivine(){
 firstRound=false;down.clear();edges.clear()
 for(let b of pad.children)b.classList.remove('down')
 g=new DivineFight(fx);pad.hidden=true;updateButtons()
 canvas.setAttribute('aria-label','Full Divine Jin against the Space God. Land ten hits.')
}
function run(auto,resume=false,bossOnly=false){
 if(!art)return
 reset();audioOn();demo=auto;active=true;paused=false
 if(!resume){
 firstVictory=false
 if(bossOnly===2&&divineUnlocked)enterDivine()
 else if(bossOnly&&unlocked&&!auto)enterKairo()
 else{
 firstRound=auto||!unlocked;g=new Fight(fx,!firstRound)
 canvas.setAttribute('aria-label','Jin faces Rai on the railway bridge.')
 }
 }
 el('veil').hidden=true;el('menu').hidden=false;pad.hidden=demo||!!(g.divine&&g.t<85)||!!g.win||!!g.scene;updateButtons()
 acc=0;last=performance.now()
}
function menu(pause=false){
 active=false;paused=pause;reset()
 el('veil').hidden=false;pad.hidden=el('menu').hidden=true;el('resume').hidden=!pause
 const foe=g.divine?'Space God':g.kairo||g.scene?'Kairo':'Rai'
 el('title').innerHTML='Jin <i>vs.</i> '+foe
 el('status').textContent=pause?'Paused':demo?'Demo complete':g.win?(g.boss?foe+' wins':'Jin wins'):'Railway Bridge  /  06'
 el('start').textContent=unlocked?'Fight Rai':pause||g.win&&!demo?'Retry':'Play'
 el('watch').textContent='Demo'
 el('secret').hidden=!divineUnlocked;el('boss').hidden=!unlocked
 el('boss').textContent=g.kairo&&!g.divine&&!demo?'Retry Kairo':'Fight Kairo'
 el('tip').textContent=(g.kairo||g.scene)?'WASD fly · J light · K heavy · Space boost · L dodge':'A/D move · J light · K heavy · Space jump · L dodge · E mode'
 el('guide').textContent=g.divine?(g.win&&!g.boss?'Ten hits. The Space God has fallen.':'Full Divine Form. Dodge the hand and strike the core ten times.'):pause&&demo?'The demo plays automatically. Defeat Rai yourself to unlock Half Eclipse and fight Kairo.':!unlocked?'Defeat Rai to unlock Half Eclipse and face Kairo. Try Heavy, then Jump, then Light.':
 (g.kairo||g.scene)?'Fly with Up and Down or WASD. Press Space to boost. Half Eclipse is active.'+(saved?'':' Progress lasts for this session only.'):
 'Chain attacks to charge Half Eclipse against Rai. Use WASD or Up and Down to fly against Kairo.'
}
el('start').onclick=()=>run(false)
el('watch').onclick=()=>run(true)
el('secret').onclick=()=>{if(divineUnlocked)run(false,false,2)}
el('boss').onclick=()=>{if(unlocked)run(false,false,true)}
el('resume').onclick=()=>run(demo,true)
el('menu').onclick=()=>menu(true)
function mapped(code){
 if(g?.kairo){
 if(code==='ArrowUp'||code==='KeyW')return 'jump'
 if(code==='ArrowDown'||code==='KeyS')return 'mode'
 if(code==='Space')return 'boost'
 if(code==='KeyE')return
 }
 return keyMap[code]
}
function press(id,button){
 if(!active||demo||g.scene||!button||down.has(id))return
 if(![...down.values()].includes(button))edges.add(button)
 down.set(id,button);if(button!=='boost')el(button).classList.add('down')
}
function release(id){
 const b=down.get(id);down.delete(id)
 if(b&&b!=='boost'&&![...down.values()].includes(b))el(b).classList.remove('down')
}
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey)return
 if(e.code==='Escape'){if(!e.repeat){if(active)menu(true);else if(paused)run(demo,true)}return}
 if(active&&mapped(e.code)){e.preventDefault();if(!e.repeat)press(e.code,mapped(e.code))}
})
window.addEventListener('keyup',e=>release(e.code))
for(let b of pad.children){
 b.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();b.setPointerCapture(e.pointerId);press(e.pointerId,b.id)}
 b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>release(e.pointerId)
 b.oncontextmenu=e=>e.preventDefault()
 b.onclick=e=>{if(e.detail===0&&active&&!demo&&!g.scene)edges.add(b.id)}
}
function blur(){if(active)menu(true)}
window.addEventListener('blur',blur)
document.addEventListener('visibilitychange',()=>{if(document.hidden)blur()})
function player(){
 const keys=[...down.values()],has=k=>keys.includes(k)||edges.has(k)
 let b={dir:Number(has('right'))-Number(has('left')),light:edges.has('light'),heavy:edges.has('heavy'),fly:g.kairo?Number(has('mode'))-Number(has('jump')):0,jump:edges.has(g.kairo?'boost':'jump'),dodge:edges.has('dodge'),mode:!g.kairo&&!firstRound&&!!g.ready&&edges.has('mode')}
 edges.clear();return b
}
function frame(now){
 if(active){
 acc+=Math.max(0,Math.min(100,now-last));last=now
 if(acc>=tick){
 while(acc>=tick){
 acc-=tick
 if(g.scene){
 g.step()
 if(g.t>=INTRO_TOTAL)enterKairo()
 continue
 }
 g.step(demo?(g.kairo?bossInput:firstInput)(g.t+1):player())
 if(g.divine&&g.t===85){pad.hidden=false;down.clear();edges.clear()}
 if(g.win)pad.hidden=true
 if(demo){
 if(!g.kairo&&g.t>=FIRST_KILL+225)enterIntro()
 else if(g.kairo&&g.t>=BOSS_TOTAL){menu();break}
 }else if(g.win){
 if(perfectKairo(g,demo)&&g.t>=g.win+72){
 divineUnlocked=true
 try{localStorage.setItem(divineKey,'1')}catch{}
 enterDivine()
 }else if(!g.kairo&&g.boss===0){
 grant()
 if(g.t>=g.win+225)enterIntro()
 }else if(g.t>=g.win+110){menu();break}
 }
 }
 render(ctx,art,g);if(!demo)updateButtons()
 }
 }
 requestAnimationFrame(frame)
}
Promise.all(files.images.map(src=>new Promise((resolve,reject)=>{
 let a=new Image();a.onload=()=>resolve(a);a.onerror=reject;a.src=src
}))).then(images=>{
 art=prep(images,(w,h)=>{let c=document.createElement('canvas');c.width=w;c.height=h;return c})
 firstRound=!unlocked;g=new Fight(()=>{},unlocked);g.step(firstInput(1));render(ctx,art,g);menu()
 el('start').disabled=el('watch').disabled=false
 requestAnimationFrame(frame)
}).catch(err=>{console.error(err);el('status').textContent='Could not load the game. Refresh the page to retry.'})
})()
