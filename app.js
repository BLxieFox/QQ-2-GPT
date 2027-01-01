const $=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s));
const root=document.documentElement, movie=$('#guide'), orbit=$('#orb'), hero=$('.hero'), visual=$('.visual'), intro=$('.intro');
let reduced=matchMedia('(prefers-reduced-motion: reduce)').matches, staticMode=reduced||navigator.connection?.saveData===true;
let followY=window.scrollY,prevTime=0;
let heroVisible=true, animation=0,px=0,py=0,dx=0,dy=0;
const canv=$('#sky'),ctx=canv.getContext('2d');
const dots=Array.from({length:125},()=>[Math.random(),Math.random(),.25+Math.random()*.75]);
function resize(){canv.width=hero.clientWidth;canv.height=hero.clientHeight}
resize();window.addEventListener('resize',resize);
function tick(now){
 const w=canv.width,h=canv.height;
 const dt=prevTime?Math.min(65,now-prevTime):16;
 prevTime=now;
 const damping=1-Math.exp(-dt/116);
 px+=(dx-px)*damping;py+=(dy-py)*damping;
 followY+=(window.scrollY-followY)*(1-Math.exp(-dt/90));
 const s=followY,wide=w>760;
 visual.style.transform=(wide?'translate(-50%,-48%) ':'')+'translate3d('+px*34+'px,'+(py*28+s*(wide?.21:.09))+'px,0) rotate('+(-px*4+s*.009)+'deg)';
 intro.style.transform='translate3d('+(-px*5)+'px,'+s*(wide?.095:.04)+'px,0)';
 ctx.clearRect(0,0,w,h);
 for(const [x,y,r] of dots){
   ctx.fillStyle='rgba(161,238,236,'+(.25+.21*Math.sin(r*69+now*.001))+')';
   ctx.beginPath();ctx.arc((w*x+px*14*r+now*.002*r+w)%w,(h*y+py*18*r+s*r*.32+h)%h,r*1.2,0,Math.PI*2);ctx.fill()
 }
 animation=requestAnimationFrame(tick)
}
function animate(){
 cancelAnimationFrame(animation);
 root.classList.toggle('static',staticMode);
 $('#motion').textContent=staticMode?'开启动效 ▷':'暂停动效 Ⅱ';
 if(staticMode||document.hidden||!heroVisible){orbit.pause();return}
 followY=window.scrollY;prevTime=0;
 orbit.muted=true;orbit.play().catch(()=>{});animation=requestAnimationFrame(tick)
}
$('#motion').onclick=()=>{staticMode=!staticMode;animate()};
new IntersectionObserver(e=>{heroVisible=e[0].isIntersecting;animate()}).observe(hero);
document.addEventListener('visibilitychange',animate);
hero.onpointermove=e=>{dx=e.clientX/innerWidth-.5;dy=e.clientY/innerHeight-.5};
hero.onpointerleave=()=>{dx=dy=0};
const reveal=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('seen');reveal.unobserve(e.target)}}),{rootMargin:'0px 0px 5% 0px'});
root.classList.add('fx');all('.reveal,article').forEach(el=>reveal.observe(el));
const menu=$('#menu'),nav=$('nav');
function menuState(state){menu.setAttribute('aria-expanded',String(state));nav.classList.toggle('open',state);menu.textContent=state?'×':'☰'}
menu.onclick=()=>menuState(!nav.classList.contains('open'));
nav.onclick=()=>menuState(false);document.addEventListener('keydown',e=>{if(e.key==='Escape')menuState(false)});
const anchors=all('aside a,nav a[href^="#"]').map(a=>[a,$(a.hash)]);
function scroll(){
 const s=scrollY;
 $('#progress').style.transform='scaleX('+Math.min(1,s/(root.scrollHeight-innerHeight))+')';
 for(const [a,el] of anchors){
   const r=el.getBoundingClientRect();
   a.classList.toggle(a.closest('aside')?'on':'active',r.top<165&&r.bottom>165)
 }
}
addEventListener('scroll',scroll,{passive:true});scroll();
const img=$('#shot'),frame=$('.frame'),viewer=$('#viewer');
function swap(btn){
 all('.tab').forEach(el=>{el.classList.toggle('active',el===btn);el.setAttribute('aria-pressed',String(el===btn))});
 img.src=btn.dataset.img+'.webp';img.alt=btn.firstChild.textContent;
 if(!staticMode) img.animate([{transform:'scale(1.04)',opacity:.3},{transform:'none',opacity:1}],{duration:480,easing:'ease-out'})
}
all('.tab').forEach(b=>b.onclick=()=>swap(b));
frame.onpointermove=e=>{
 if(staticMode||e.pointerType!=='mouse')return;
 const r=frame.getBoundingClientRect();
 frame.style.transform='perspective(1300px) rotateX('+(2-4*(e.clientY-r.top)/r.height)+'deg) rotateY('+(6*(e.clientX-r.left)/r.width-3)+'deg)'
};
frame.onpointerleave=()=>frame.style.transform='';
function show(src){$('#viewer img').src=src;viewer.showModal()}
viewer.onclick=()=>viewer.close();
$('#preview').onclick=()=>show(img.src);
all('.illustration').forEach(b=>b.onclick=()=>show(b.dataset.img+'.webp'));
function jump(t){
 movie.currentTime=t;movie.play().catch(()=>{});
 movie.scrollIntoView({block:'center',behavior:staticMode?'instant':'smooth'})
}
$('#watch').onclick=e=>{e.preventDefault();jump(0)};
const chapters=all('.chapters button');
chapters.forEach(btn=>btn.onclick=()=>jump(+btn.dataset.t));
movie.ontimeupdate=()=>{const current=chapters.filter(b=>+b.dataset.t<=movie.currentTime).pop();chapters.forEach(b=>b.classList.toggle('active',b===current))};
all('pre').forEach(pre=>{
 const str=pre.textContent.replace(/^SHA-256\s+/,'');
 const b=document.createElement('button');b.textContent='复制';
 b.onclick=async()=>{try{await navigator.clipboard.writeText(str);b.textContent='已复制'}catch{b.textContent='请手动复制'}setTimeout(()=>b.textContent='复制',1600)};
 pre.append(b)
});