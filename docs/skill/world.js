const local = (en, es) => document.documentElement.lang === "es" ? es : en;
// Mushroom Post. Coordinates, animation and exports share one indexed grid.
(() => {
  'use strict';
  const $ = q => document.querySelector(q);
  const W = 384, H = 184, chars = 'abcdefghijklmnopqrstuvwx';
  const canvas = $('#view'), ctx = canvas.getContext('2d', {alpha:false});
  const detail = $('#crop').getContext('2d', {alpha:false});
  const frame = ctx.createImageData(W,H);
  const sunset = [
    '201420','321b2c','50263d','77334b','a84b55','da6250','fa8450','ffb258',
    'ffd67c','fff2bd','df9670','b45647','832637','bb3031','ea4831','ff7050',
    '532c2b','844035','b6683c','ea9845','43302b','645034','96903d','e6bb43'
  ];
  const midnight = [
    '140f1a','211421','321f38','4c2b4d','713d61','945376','b66a89','d99091',
    'ffbf73','fff4cd','ad7272','70394a','501e36','882039','bf3246','e85653',
    '352032','543043','854455','c97353','271928','412938','735347','c28c42'
  ];
  const pixels = new Uint8Array(W*H), mask = new Uint8Array(W*H);
  let focus = 0, seed, night = false, mode = 'color', palette, base, cutout;
  let tick = 0, sent = false, journey = -1, courierX, courierY;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduce.matches;
  function rand(n) {
    seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * n);
  }
  function dot(x,y,c) {
    if(x<0 || x>=W || y<0 || y>=H) return;
    const i = y*W+x;
    pixels[i]=c;
    mask[i]=focus;
  }
  function box(x,y,w,h,c) {
    const l=Math.max(0,x), r=Math.min(W,x+w);
    if(r<=l) return;
    for(let j=Math.max(0,y);j<Math.min(y+h,H);j++) {
      pixels.fill(c,j*W+l,j*W+r);
      mask.fill(focus,j*W+l,j*W+r);
    }
  }
  function line(x,y,ex,ey,c,thickness=1) {
    const steps=Math.max(Math.abs(ex-x),Math.abs(ey-y),1);
    for(let s=0;s<=steps;s++) box(Math.round(x+(ex-x)*s/steps),Math.round(y+(ey-y)*s/steps),thickness,thickness,c);
  }
  function oval(x,y,w,h,c) {
    for(let j=-h;j<=h;j++) {
      const r=Math.round(w*Math.sqrt(1-(j/(h+.35))**2));
      box(x-r,y+j,2*r+1,1,c);
    }
  }
  function poly(points,c) {
    const ys=points.map(p=>p[1]);
    for(let y=Math.min(...ys);y<Math.max(...ys);y++) {
      const xs=[];
      for(let n=0;n<points.length;n++) {
        const [u,v]=points[n], [a,b]=points[(n+1)%points.length];
        if((v<=y && b>y)||(b<=y && v>y)) xs.push(Math.round(u+(a-u)*(y-v)/(b-v)));
      }
      xs.sort((a,b)=>a-b);
      for(let j=0;j<xs.length;j+=2) box(xs[j],y,xs[j+1]-xs[j]+1,1,c);
    }
  }
  function stamp(x,y,rows) {
    rows.forEach((row,j)=>[...row].forEach((a,i)=>{if(a!=='.') dot(x+i,y+j,chars.indexOf(a))}));
  }
  function star(x,y,c,d=1) {
    box(x-d,y,2*d+1,1,c);
    box(x,y-d,1,2*d+1,c);
  }
  function sky() {
    box(0,0,W,H,1);
    const bands=[0,5,13,20,29,39,51,68,91,109];
    for(let i=1;i<bands.length;i++) {
      box(0,bands[i],W,H-bands[i],Math.min(i+1,8));
      for(let k=0;k<28;k++) box(rand(W),bands[i]+rand(5)-2,3+rand(23),1,Math.min(i+rand(2),8));
    }
    oval(207,66,38,38,7);
    oval(207,66,33,33,night?9:8);
    oval(207,66,30,30,9);
    if(night) {
      oval(218,57,27,27,5);
      for(let i=0;i<94;i++) {
        const x=rand(W),y=rand(65);
        if((x-207)**2+(y-66)**2>1200) star(x,y,rand(2)?8:9,rand(7)?0:1);
      }
    }
    // Low streaks leave slices of sun showing through the cloud bank.
    for(const [x,y,w,h] of [[157,29,40,4],[232,17,34,3],[357,35,46,6],[162,58,43,6],[238,70,29,4],[342,67,51,9],[181,84,42,4]]) {
      for(let i=0;i<14;i++) {
        const dx=rand(w*2)-w;
        oval(x+dx,y,3+rand(10),Math.max(1,Math.round((h+rand(h))*(1-Math.abs(dx/w)))),y>50?7:5);
      }
      box(x-w-7,y+2,w*2+18,2,y>50?8:6);
      box(x-w+9,y+5,w*2-3,1,y>50?8:6);
    }
    for(const [x,y,s] of [[176,43,2],[166,47,1],[187,40,1],[351,57,2],[361,52,1]]) {
      line(x-s-1,y-s,x,y,2); line(x,y,x+s+1,y-s,2);
    }
    // Stepped mountain ridges and conifers.
    for(let layer=0;layer<3;layer++) {
      const c=[5,4,3][layer];
      let noise=0;
      for(let x=0;x<W;x++) {
        noise=Math.max(-5,Math.min(5,noise+rand(3)-1));
        const y=Math.round(89+layer*13+noise+Math.sin(x/18+layer*3)*8+Math.sin(x/8+layer*5)*4);
        box(x,y,1,H-y,c);
        if(rand(6)===0) {
          const h=2+rand(5+layer*4);
          box(x,y-h,1,h,c);
          box(x-1,y-Math.floor(h*.6),3,h,c);
          if(h>8) box(x-2,y-4,5,8,c);
        }
      }
      for(let i=0;i<15;i++) box(130+rand(100),99+layer*12+rand(6),rand(36),1,c+1);
    }
    box(0,122,W,54,4);
    for(let j=0;j<110;j++) {
      const x=rand(260);
      box(x,122+rand(47),2+rand(13),1,x>172?[6,7,8][rand(3)]:3);
    }
    // Distant outcrop and ribbon falls.
    poly([[130,62],[155,84],[162,99],[181,106],[177,134],[167,140],[141,141]],2);
    box(169,106,4,30,5);box(170,106,1,29,7);
    for(let j=0;j<15;j++) box(166+rand(10),135+rand(4),rand(10),1,6);
    // The dark understory makes room for the lettering.
    poly([[0,0],[100,0],[140,35],[135,71],[156,91],[163,117],[180,142],[193,184],[0,184]],1);
    for(let i=0;i<96;i++) {
      const y=rand(166),x=105+Math.round(y*.37)+rand(16);
      oval(x,y,rand(14)+3,rand(10)+2,rand(4)?1:2);
    }
    for(let i=0;i<45;i++) oval(rand(144),rand(20)-8,4+rand(15),3+rand(10),0);
    for(let i=0;i<60;i++) oval(rand(18)-8,rand(160),2+rand(10),rand(15)+1,0);
    for(let j=0;j<60;j++) {
      const x=129+rand(38),y=rand(105);
      if(x<148 && y>25) continue;
      star(x,y,rand(2)?7:6,rand(7)?0:1);
    }
  }
  function pine(x,y,h,c,light) {
    box(x-1,y-h,3,h,c);
    for(let j=3;j<h-3;j+=3) {
      const l=rand(4)+Math.floor(j*.22);
      line(x,y-h+j-4,x-l,y-h+j+3,c,2);
      line(x,y-h+j-4,x+l,y-h+j+2,c,2);
      box(x-l,y-h+j+2,rand(3)+1,1,light);
      box(x-l+2,y-h+j+1,l*2-2,4,c);
    }
  }
  function bushes(x,y,r) {
    for(let k=0;k<14;k++) {
      const dx=rand(2*r)-r;
      const top=y-Math.round(Math.sqrt(r*r-dx*dx)*.62)-rand(4);
      oval(x+dx,top,4+rand(5),6,21);
      box(x+dx-3,top-6,rand(6)+2,2,22);
      box(x+dx-5,top-5,2,1,23);
      box(x+dx-3,top-2,3,2,20);
    }
  }
  function ground() {
    for(const [x,h] of [[228,45],[236,56],[244,41],[335,52],[345,70],[358,60],[368,91],[377,73],[388,97]]) pine(x,132,h,2,4);
    for(const [x,h] of [[219,25],[227,34],[339,40],[356,62],[377,63]]) pine(x,130,h,1,3);
    for(let x=218;x<389;x+=13) bushes(x,136-rand(12),9+rand(7));
    poly([[164,153],[182,144],[205,139],[242,135],[264,126],[338,126],[381,135],[384,184],[155,184]],0);
    for(let x=163;x<385;x+=6) {
      const y=133+Math.max(0,Math.round((236-x)/3.4))+rand(9);
      const h=10+rand(24),w=6+rand(13);
      box(x,y,w,h,16);
      box(x,y,2,h-3,17);
      box(x+1,y+rand(9),w-2,rand(9)+1,2);
      box(x+rand(4),y+rand(8),rand(3)+1,12,1);
    }
    poly([[151,153],[182,142],[227,132],[259,125],[335,123],[383,120],[383,156],[338,152],[287,160],[230,158],[179,162],[155,159]],21);
    for(let x=159;x<389;x+=3) {
      const y=126+Math.round(Math.max(0,245-x)*.28)+rand(4);
      box(x,y,4,6+rand(8),22);
      box(x,y,4,rand(3)+1,23);
      line(x,y,x-2,y-2-rand(4),22);
    }
    // A worn path bends from the door towards the left ridge.
    poly([[275,124],[294,124],[308,134],[304,139],[269,144],[251,149],[261,153],[279,155],[244,157],[218,151],[187,149],[191,143],[213,139],[250,139],[279,135],[285,133]],18);
    poly([[277,125],[290,125],[298,134],[294,137],[254,142],[224,144],[209,147],[183,146],[209,141],[259,139],[285,135],[289,133]],19);
    for(let i=0;i<135;i++) {
      const x=188+rand(179),y=132+rand(20);
      const c=pixels[y*W+x];
      if(c===18 || c===19) box(x,y,rand(5)+1,1,rand(2)?10:17);
      if(c===22 || c===21) box(x,y,rand(3)+1,1,rand(2)?23:20);
    }
  }
  function lantern(x,y) {
    box(x-2,y-1,5,7,0); box(x-1,y,3,4,7);box(x-1,y,2,3,9);
    box(x-3,y-1,7,1,1); box(x-1,y-3,3,2,16); dot(x,y+5,8);
  }
  function windowArch(x,y) {
    oval(x,y,7,8,1);
    box(x-7,y,15,9,1);
    oval(x,y,5,6,7);
    box(x-5,y,11,7,8);
    box(x-4,y-3,8,8,night?9:8);
    box(x,y-6,1,14,17);box(x-5,y,11,1,17);
    box(x-9,y+8,19,3,16);box(x-9,y+8,19,1,19);
    for(let i=0;i<13;i++) {
      const dx=rand(18)-9;
      box(x+dx,y+5+rand(3),2,2,rand(3)?22:14);
    }
  }
  function cottage() {
    focus=1;
    // Chimney and flue stones.
    box(301,28,11,39,1);
    box(302,27,8,33,17);
    for(let y=30;y<49;y+=4) {
      box(302,y,8,1,16); box(302,y,3,1,18); box(304+rand(5),y,1,4,16);
    }
    box(299,24,15,5,1);box(300,24,13,3,17);box(300,24,13,1,10);
    oval(283,128,44,5,16);
    // Stem walls flare slightly towards the stone footing.
    poly([[250,79],[314,77],[317,99],[324,122],[323,128],[244,128],[247,116],[252,96]],0);
    poly([[253,80],[311,80],[315,102],[321,123],[247,123],[251,105]],18);
    poly([[254,87],[297,91],[304,124],[249,124],[253,104]],10);
    poly([[254,93],[268,91],[267,116],[248,122]],8);
    for(let i=0;i<34;i++) {
      const x=251+rand(63),y=100+rand(22);
      box(x,y,rand(4)+1,1,x<270?10:18);
    }
    for(const x of [253,271,297,314]) {
      line(x,86,x+(x>280?3:-3),126,16,3);
      line(x,87,x+(x>280?3:-3),126,17);
    }
    box(247,121,74,5,16);
    for(let x=247;x<322;x+=7) {
      box(x,122,6,3,17);box(x,122,5,1,18);
    }
    oval(284,112,11,14,1);box(273,112,23,15,1);
    oval(284,112,9,12,17);box(275,112,19,14,17);
    for(let x=276;x<=292;x+=4) box(x,110,1,16,16);
    oval(284,108,6,6,16);oval(284,108,5,5,7);oval(283,107,3,4,9);
    box(284,103,1,11,17);box(279,108,11,1,17);
    box(280,117,8,2,0);box(280,117,8,1,19);box(290,121,2,2,8);
    for(let j=0;j<3;j++) {
      box(272-j*2,126+j*2,25+j*4,3,16);
      box(272-j*2,126+j*2,25+j*4-1,1,10);
    }
    windowArch(261,108);windowArch(307,108);
    // Cap underside, radial gills and scalloped rim.
    oval(282,79,56,18,0);oval(282,78,54,16,16);
    oval(282,78,50,14,11);
    for(let i=-48;i<=48;i+=5) line(282+i,78,282+Math.round(i*.55),91-Math.round(i*i/220),17,2);
    oval(282,78,38,11,16);
    const cap=[[224,79],[225,73],[230,65],[239,56],[245,46],[257,35],[268,30],[282,28],[295,30],[307,36],[316,45],[326,60],[335,68],[340,79],[338,84],[328,86],[300,83],[269,82],[242,86],[229,86]];
    poly(cap,0);
    poly([[226,79],[227,74],[234,64],[241,57],[248,45],[258,36],[269,31],[282,30],[294,31],[305,37],[314,46],[323,60],[333,69],[338,79],[337,83],[325,84],[298,81],[269,80],[238,84],[227,84]],12);
    poly([[227,76],[240,59],[248,46],[258,36],[269,31],[282,30],[294,31],[304,37],[312,46],[317,58],[324,68],[331,76],[316,79],[290,76],[266,77],[241,81],[226,82]],13);
    poly([[227,75],[239,61],[248,46],[259,36],[269,31],[282,30],[294,31],[303,37],[310,49],[307,56],[318,69],[294,66],[282,70],[261,70],[241,77],[227,80]],14);
    poly([[228,75],[241,58],[249,45],[260,36],[271,31],[285,30],[299,34],[304,39],[286,35],[267,41],[260,51],[247,57],[244,65]],15);
    line(242,56,250,44,7);line(250,44,261,35,7);line(261,35,271,31,8);
    for(let i=0;i<68;i++) {
      const x=230+rand(100),y=32+rand(47);
      if(pixels[y*W+x]===14) box(x,y,1+rand(3),1,rand(3)?15:13);
    }
    for(const [x,y,w,h] of [[237,71,5,3],[254,55,6,5],[270,37,5,2],[284,51,9,7],[300,42,4,3],[315,62,6,6],[327,75,4,2],[293,72,4,3],[264,67,3,3]]) {
      oval(x+1,y+2,w,h,12);oval(x,y,w,h,10);oval(x-1,y-1,w-1,h-1,8);
      oval(x-2,y-1,Math.max(1,w-3),Math.max(1,h-2),9);
    }
    // Porthole and postal sign set into the eaves.
    oval(277,74,12,12,0); oval(277,74,10,10,17);
    oval(277,74,8,8,16);oval(277,74,7,7,7);oval(276,73,5,5,9);
    box(276,67,2,15,17);box(270,73,15,2,17);
    box(264,84,26,3,0);box(264,84,26,1,18);
    box(269,87,2,6,0);box(291,87,2,6,0);box(266,90,30,10,0);box(267,91,28,8,17);
    stamp(270,92,['jjj..jjj..jjjj.jjjjj','j..j.j..j.j......j..','jjj..j..j.jjjj...j..','j....j..j....j...j..','j....jjj..jjjj...j..']);
    box(237,85,1,12,1);lantern(237,97);box(328,84,1,11,1);lantern(328,95);
    focus=0;
  }
  function toadstool(x,y,size) {
    box(x-1,y-size,3,size+1,10);
    box(x-1,y-size,1,size,8);
    oval(x,y-size,size,Math.ceil(size*.58),12);
    oval(x-1,y-size-1,size-1,Math.floor(size*.5),14);
    box(x-size-1,y-size+1,size*2+2,2,16);
    box(x-2,y-size-2,2,2,9);
    dot(x+2,y-size-1,8);
  }
  function fern(x,y,h,c,shine,direction) {
    for(let j=0;j<h;j++) {
      const u=x+Math.floor(direction*j*j/h*.58);
      box(u,y-j,2,2,c);
      if(j%4===1) for(const d of [-1,1]) {
        const w=Math.floor((h-j)*.25)+2;
        line(u,y-j,u+d*w,y-j-4,c,2);
        box(u+d*w,y-j-4,2,1,shine);
      }
    }
  }
  function foreground() {
    focus=1;
    for(let i=0;i<160;i++) {
      const x=rand(400),y=154+rand(20);
      oval(x,y+13,rand(16)+5,rand(12)+6,rand(4)?0:1);
    }
    for(let i=0;i<23;i++) bushes(153+rand(234),166+rand(16),rand(12)+5);
    for(let i=0;i<12;i++) bushes(325+rand(67),135+rand(16),rand(15)+4);
    for(let i=0;i<52;i++) {
      const x=rand(400),y=168+rand(19);
      fern(x,y,x<134?rand(13)+5:rand(18)+6,rand(2),rand(2)?17:2,rand(2)?1:-1);
    }
    for(let i=0;i<39;i++) {
      const x=165+rand(211),y=152+rand(8);
      line(x,y,x-1,y-4,20);
      box(x-2,y-5,3,2,rand(2)?7:15);
      dot(x-2,y-5,9);
    }
    for(const a of [[184,155,5],[176,159,3],[315,150,8],[304,153,4],[352,134,4],[337,139,7],[235,163,4]]) toadstool(...a);
    for(let i=0;i<20;i++) fern(361+rand(28),142+rand(24),rand(42)+8,0,21,-1);
    for(let i=0;i<51;i++) {
      const x=rand(393);
      oval(x,184+rand(5),rand(15)+4,rand(11)+3,0);
    }
    // An old branch frames the valley on the right.
    poly([[329,0],[383,0],[383,91],[378,83],[373,49],[361,26],[343,17],[366,23],[354,11],[320,6]],0);
    line(343,34,379,17,0,3);line(352,29,335,27,0,2);
    for(let i=0;i<53;i++) {
      const x=315+rand(78),y=rand(13)+Math.floor((x-325)*.4);
      oval(x,y,rand(9)+3,rand(7)+2,1);
      oval(x+2,y-2,rand(10)+4,rand(8)+3,0);
    }
    for(let i=0;i<21;i++) {
      const x=333+rand(51),y=8+Math.floor((x-325)*.38),h=rand(20)+4;
      box(x,y,1,h,0);
      for(let j=0;j<h;j+=4) box(x+(rand(2)?0:-1),y+j,2,2,1);
    }
    focus=0;
  }
  function build() {
    seed=585444;
    sky();ground();cottage();foreground();
    base=pixels.slice();cutout=mask.slice();
    palette=(night?midnight:sunset).map(hex=>{
      const rgb=hex.match(/../g).map(s=>parseInt(s,16));
      if(mode==='values') return Array(3).fill(Math.round(.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]));
      return rgb;
    });
    if(mode==='ink') palette=[[32,20,32],[255,242,217]];
    $('.swatches').replaceChildren(...palette.map(c=>{
      const i=document.createElement('i');
      i.style.backgroundColor='rgb('+c.join(',')+')';
      return i;
    }));
    $('.swatches').style.gridTemplateColumns=mode==='ink'?'repeat(2,12%)':'';
    draw();
  }
  function mailbox() {
    focus=1;
    box(237,125,5,16,0);box(238,125,2,15,18);
    box(232,130,15,2,16);
    oval(237,121,6,6,0);box(231,121,16,9,0);
    box(237,115,6,5,0);oval(242,121,5,5,0);
    box(236,116,7,12,14);box(242,118,4,10,13);
    oval(236,121,4,5,15);box(232,121,9,7,15);
    box(233,121,7,2,0);box(234,123,5,1,10);
    if(sent) {
      box(244,109,1,14,16);box(245,109,6,4,14);box(245,109,6,1,9);
    } else box(244,122,6,2,17);
    box(243,121,2,2,8);
    focus=0;
  }
  const rabbit=[
    '...aa..aa.......','..ajja.aja......','..ajka.ajka.....','..ajka.ajka.....',
    '..ajka.ajka.....','..ajka.ajja.....','...ajjajjjja....','...ajjjjjjjja...',
    '..ajjjjjjjjjja..','..ajjjjjjjajja..','..ajjjjjjjajjaa.','...ajjkkjjjjjja.',
    '.aaammmmmjjjja..','aabbppppppmma...','..aarrrajjja....','.akarttajjjja...',
    'ajjarttaijjja...','ajkaqqqakjjja...','.aaajjjkkkjaa...','...ajjjajjjja...',
    '...aaaa.aaaaa...'
  ];
  function drawCourier() {
    const travel=journey<0?0:Math.min(1,journey/13,(32-journey)/13);
    courierX=199+Math.round(18*travel);
    const groundY=145-Math.round(travel*4);
    const jump=Math.round(4*Math.abs(Math.sin(travel*Math.PI*2)));
    courierY=groundY-20-jump;
    oval(courierX+8,groundY,9,1,16);
    focus=1;
    stamp(courierX,courierY,rabbit);
    if(tick%45===11) box(courierX+10,courierY+9,1,2,9);
    if(!sent) {
      const flight=Math.max(0,journey-13);
      stamp(courierX+11+flight,courierY+13-flight*2,['aaaaaaaa','ajjjjjja','akjjjjka','ajkkkkja','ajjjjjja','aaaaaaaa']);
    } else {
      stamp(230,103+(paused?0:Math.round(Math.cos(tick/4))),['.pp..pp.','phpppppp','pppppppp','.pppppp.','..pppp..','...pp...']);
    }
    focus=0;
  }
  function draw() {
    pixels.set(base);mask.set(cutout);
    for(let j=0;j<4;j++) {
      const age=(tick+12*j)%48;
      const x=306-Math.floor(age/3)+Math.round(2*Math.sin(age/6)),y=21-Math.floor(age/2);
      oval(x,y,1+Math.floor(age/9),1+Math.floor(age/16),age>36?4:night?6:8);
    }
    for(let i=0;i<(night?66:24);i++) {
      const t=tick+i*23, x=151+(i*47)%215+Math.round(Math.cos(t/14)*3);
      const y=58+(i*31)%106+Math.round(Math.sin(t/12)*4);
      if((x<227||x>338||y>134)&&t%21<16) star(x,y,t%21<8?8:9,t%21===13?1:0);
    }
    mailbox();drawCourier();
    const indices=mode==='ink'?mask:pixels, data=frame.data;
    for(let i=0;i<indices.length;i++) {
      const [r,g,b]=palette[indices[i]];
      data[4*i]=r;data[4*i+1]=g;data[4*i+2]=b;data[4*i+3]=255;
    }
    ctx.putImageData(frame,0,0);
    detail.putImageData(frame,4-courierX,5-courierY);
  }
  function arrived() {
    sent=true;
    $('#receipt').textContent=local("Delivered! The flag is up.", "¡Llegó! La bandera está levantada.");
    $('#deliver span').textContent=local("Send another", "Mandá otra");
  }
  function finish() {
    journey=-1;
    $('#deliver').disabled=false;
  }
  function updateMotion() {
    const label=paused?local("Resume animation", "Reanudar animación"):local("Pause animation", "Pausar animación");
    $('.motion').setAttribute('aria-label',label);
    $('.motion').title=label;
    $('.motion path').setAttribute('d',paused?'M2 0v14l11-7z':'M2 1h4v12H2zm7 0h4v12H9z');
    if(paused && journey>=0) {arrived();finish();draw()}
    clearInterval(timer);
    if(!paused && !document.hidden) timer=setInterval(()=>{
      tick++;
      if(journey>=0) {
        journey++;
        if(journey===19) arrived();
        if(journey===32) finish();
      }
      draw();
    },85);
  }
  $('#deliver').onclick=()=>{
    sent=false;
    if(paused) arrived();
    else {
      journey=0;
      $('#receipt').textContent=local("On the way\u2026", "En camino…");
      $('#deliver').disabled=true;
    }
    draw();
  };
  $('#time').onclick=()=>{
    night=!night;
    describeScene();
    setView('color');
  };
  function describeScene() {
    $('#time span').textContent=night?local("Sunset", "Atardecer"):local("Night", "Noche");
    $('#time path').setAttribute('d',night?'M7 0h2v3H7zM7 13h2v3H7zM0 7h3v2H0zM13 7h3v2h-3zM5 4h6v1h1v6h-1v1H5v-1H4V5h1zM2 2h2v2H2zM12 2h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2z':'M6 1h4v2H8v6h2v2h4V9h1v3h-2v2h-2v1H5v-1H3v-2H1V5h2V3h3zM12 2h1v2h2v1h-2v2h-1V5h-2V4h2z');
    canvas.setAttribute('aria-label',local("A rabbit, a mailbox and a mushroom post office above a valley ", "Un conejo, un buzón y una oficina de correos en un hongo sobre el valle ")+(night?local("by moonlight.", "a la luz de la luna."):local("at sunset.", "al atardecer.")));
  }
  const views=[...document.querySelectorAll('[data-view]')];
  function setView(next) {
    mode=next;
    for(const el of views) el.setAttribute('aria-pressed',el.dataset.view===mode);
    build();
  }
  for(const el of views) el.onclick=()=>setView(el.dataset.view);
  for(const el of document.querySelectorAll('[data-jump]')) el.onclick=()=>setView(el.dataset.jump);
  function download(href,type) {
    const anchor=document.createElement('a');
    anchor.download='mushroom-post-'+(night?'night':'sunset')+'-'+mode+'.'+type;
    anchor.href=href;anchor.click();
  }
  $('#png').onclick=()=>download(canvas.toDataURL('image/png'),'png');
  $('#json').onclick=()=>{
    const source=mode==='ink'?mask:pixels;
    const colors=Object.fromEntries(palette.map((rgb,i)=>[chars[i],'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('')]));
    const grid=Array.from({length:H},(_,row)=>Array.from(source.subarray(row*W,(row+1)*W),i=>chars[i]).join(''));
    const spec={title:'Mushroom Post',width:W,height:H,evidence_tier:'draft',palette:colors,grid};
    const url=URL.createObjectURL(new Blob([JSON.stringify(spec,null,2)],{type:'application/json'}));
    download(url,'json');
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  $('#copy').onclick=async()=>{
    try {
      await navigator.clipboard.writeText($('#prompt').textContent);
      $('#copy').textContent=local("Copied!", "¡Copiado!");
    } catch {
      const range=document.createRange();range.selectNodeContents($('#prompt'));
      getSelection().removeAllRanges();getSelection().addRange(range);
      $('#copy').textContent=local("Text selected", "Texto seleccionado");
    }
    setTimeout(()=>$('#copy').textContent=local("Copy brief", "Copiar pedido"),2200);
  };
  let timer;
  $('.motion').onclick=()=>{paused=!paused;updateMotion()};
  reduce.addEventListener('change',e=>{paused=e.matches;updateMotion()});
  document.addEventListener('visibilitychange',updateMotion);
  document.addEventListener('site-language', () => {
    describeScene();
    if (sent) arrived();
    else if (journey >= 0) $('#receipt').textContent = local('On the way…', 'En camino…');
    const label = paused ? local('Resume animation', 'Reanudar animación') : local('Pause animation', 'Pausar animación');
    $('.motion').setAttribute('aria-label', label);
    $('.motion').title = label;
  });
  build();updateMotion();
})();
