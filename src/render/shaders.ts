const HEAD = `#version 300 es
precision highp float;
`;

const NOISE = `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }
// distance to nearest Voronoi edge, and the cell id
vec3 voro(vec2 x){ vec2 n=floor(x), f=fract(x), mg=vec2(0), mr=vec2(0); float md=8.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+hash2(n+g)-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mg=g; } }
  md=8.;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j), r=g+hash2(n+g)-f; if(dot(mr-r,mr-r)>1e-5) md=min(md,dot(.5*(mr+r),normalize(r-mr))); }
  return vec3(md,n+mg); }
`;

/** Full-screen triangle. v_uv has y up, matching GL textures. */
export const FULLSCREEN_VS = `${HEAD}
out vec2 v_uv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); v_uv=p; gl_Position=vec4(p*2.-1.,0,1); }`;

/**
 * The room: stone wall, window frame, tracery and dark playfield.
 * Coordinates are board cells, (0,0) = top-left of the visible field, y down.
 * Alpha carries how much coloured light the surface catches in the composite.
 */
export const ROOM_FS = `${HEAD}${NOISE}
in vec2 v_uv; out vec4 o;
uniform vec2 u_res, u_origin; uniform float u_cell, u_niches;
uniform vec3 u_top, u_low, u_sun, u_light; uniform float u_sunY, u_strength;

const float ARCH=4., K=3., CX=1.5, R=7.1589; // two arcs meeting at a point
float archSd(vec2 p){ // p relative to spring-line centre, y up
  float d=max(length(p-vec2(CX,-K))-R, length(p-vec2(-CX,-K))-R);
  return p.y>0. ? d : abs(p.x)-5.;
}
float openingSd(vec2 c){ vec2 p=vec2(c.x-5.,-c.y); return max(archSd(p), c.y-20.); }
float boxSd(vec2 p, vec2 c, vec2 h, float r){ vec2 q=abs(p-c)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float aa(float d){ return clamp(.5-d*u_cell,0.,1.); }

vec3 sky(vec2 p){ // p: spring-line centred, y up, arch interior
  float h=clamp(p.y/ARCH,0.,1.);
  return mix(u_low,u_top,smoothstep(0.,1.,h));
}

void main(){
  vec2 px=vec2(v_uv.x,1.-v_uv.y)*u_res, c=(px-u_origin)/u_cell;
  float open=openingSd(c);

  // --- ashlar wall
  float rowH=2.1, row=floor(c.y/rowH), w=4.2;
  vec2 b=vec2(c.x+(mod(row,2.)<.5?0.:w*.5)+hash(vec2(row,3.))*.6, c.y-row*rowH);
  float col=floor(b.x/w); vec2 q=vec2(b.x-col*w,b.y);
  float joint=min(min(q.x,w-q.x),min(q.y,rowH-q.y))+(vnoise(c*2.7)-.5)*.05;
  float stoneId=hash(vec2(col,row));
  float n=fbm(c*1.3+stoneId*9.), grit=vnoise(c*14.)*.5+vnoise(c*31.)*.5;
  float alb=(.62+.28*stoneId)*(.7+.5*n)*(.88+.24*grit);
  float seam=smoothstep(.02,.09,joint);
  alb*=mix(.42,1.,seam);
  // upper edge of each block catches a little light
  alb+=.10*smoothstep(.16,.06,q.y)*seam;
  float dist=max(open,0.);
  float fall=exp(-dist*.20);
  vec3 stone=vec3(.074,.068,.076)*alb;
  vec3 wall=stone*(.17+(.95*fall+.55*exp(-dist*.75))*u_light*u_strength);
  float catchL=alb*.9;

  // --- recessed niches behind hold and next
  float hold=boxSd(c,vec2(-4.35,1.95),vec2(2.45,1.75),.22), next=boxSd(c,vec2(14.35,7.35),vec2(2.45,7.15),.22);
  float ni=min(hold,next);
  float inN=aa(ni)*u_niches;
  vec3 nc=vec3(.012,.0115,.016)*(.8+.4*n);
  float lip=smoothstep(.16,.0,abs(ni))*u_niches;
  wall=mix(wall,nc,inN*.93);
  wall+=lip*vec3(.030,.027,.030)*(.4+.9*fall*u_light)*alb;
  catchL*=1.-inN*.86;

  // --- moulded frame
  float fr=open/.62;
  if(open>0. && open<.95){
    float m=smoothstep(.95,.80,open);
    float prof=sin(clamp(fr,0.,1.)*9.42)*.5+.5;
    vec3 fc=vec3(.105,.095,.100)*(.35+.75*prof)*(.75+.5*n)*(.45+.75*u_light*u_strength);
    fc*=mix(.35,1.,smoothstep(0.,.14,open));
    wall=mix(wall,fc,m); catchL=mix(catchL,.75*(.4+.6*prof),m);
  }
  // sill
  float sill=boxSd(c,vec2(5.,20.72),vec2(6.35,.36),.08);
  float sa=aa(sill);
  float sTop=smoothstep(20.62,20.36,c.y);
  vec3 sc=vec3(.110,.100,.104)*(.45+.9*sTop)*(.75+.5*n)*(.4+.7*u_light*u_strength);
  if(c.y>20.30){ wall=mix(wall,sc,sa); catchL=mix(catchL,.9,sa); }
  wall*=1.-.45*smoothstep(1.2,0.,abs(c.y-21.5))*step(21.08,c.y)*smoothstep(7.2,5.4,abs(c.x-5.));

  vec3 colr=wall;

  // --- window opening
  if(open<.02){
    vec3 inside; vec2 p=vec2(c.x-5.,-c.y);
    if(c.y>=0.){
      // playfield: smoked glass, calm on purpose
      float g=c.y/20.;
      inside=mix(vec3(.0075,.0075,.0115),vec3(.0045,.0045,.0070),g)+mix(u_top,u_low,g)*.0065*u_strength;
      inside*=.92+.16*fbm(c*.7+3.);
      vec2 f=abs(fract(c+.5)-.5);
      float line=max(1.-f.x*u_cell/.75, 1.-f.y*u_cell/.75);
      inside+=clamp(line,0.,1.)*vec3(.0105,.0100,.0125);
      inside*=mix(.55,1.,smoothstep(0.,.35,-open));
      catchL=0.;
    } else {
      // tracery: panes fanned round a sun that climbs and falls with the day
      vec2 s=vec2(0.,mix(.35,2.35,u_sunY));
      vec2 r=p-s; float len=length(r), ang=atan(r.y,r.x);
      float disc=len-.78;
      float ring=floor((len-.78)/1.15), k=ring<1.?14.:22.;
      float a=ang/6.28318*k+ring*.5, ai=floor(a), af=abs(fract(a)-.5);
      float spoke=(.5-af)*6.28318/k*len;
      float rd=abs(fract((len-.78)/1.15+.5)-.5)*1.15;
      float lead=min(rd,disc>0.?spoke:9.);
      lead=min(lead,abs(disc)); lead=min(lead,-open); lead=min(lead,-c.y);
      float id=disc<0.?0.:hash(vec2(ai,ring+5.));
      vec3 g=sky(p);
      g=mix(g,g.gbr*vec3(.9,.8,1.1)+.03,.22*id);
      g*=.55+.75*id;
      g+=u_sun*exp(-max(disc,0.)*1.1)*.42;
      if(disc<0.) g=u_sun*(1.15-.25*smoothstep(-.78,0.,disc));
      g*=.82+.36*vnoise(p*3.+id*30.);
      g*=u_strength*.60;
      g*=mix(.55,1.,smoothstep(.05,.30,lead));
      inside=mix(g,vec3(.010),aa(lead-.055));
      catchL=0.;
    }
    colr=mix(colr,inside,aa(open)); catchL*=1.-aa(open);
  }
  // iron edge between stone and glass
  float iron=abs(open-.05)-.07;
  colr=mix(colr,vec3(.012,.012,.015)+vec3(.05)*smoothstep(.02,-.04,abs(open-.03)-.01)*u_light*.5,aa(iron)*step(c.y,20.1));
  o=vec4(colr,catchL);
}`;

/** Shared instance layout: 12 floats in three vec4s. */
export const GLASS_VS = `${HEAD}
layout(location=0) in vec4 a0; // x, y, size, rotation
layout(location=1) in vec4 a1; // piece, links, brightness, alpha
layout(location=2) in vec4 a2; // style (0 solid, 1 ghost), flash, crack, seed
uniform vec2 u_res, u_origin; uniform float u_cell;
out vec2 v_p, v_c; flat out vec4 v1, v2; flat out float v_px;
void main(){
  vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)-.5;
  v_p=q; v1=a1; v2=a2; v_px=u_cell*a0.z;
  float s=sin(a0.w), k=cos(a0.w);
  vec2 c=a0.xy+mat2(k,s,-s,k)*q*a0.z; v_c=c;
  vec2 n=(u_origin+c*u_cell)/u_res*2.-1.;
  gl_Position=vec4(n.x,-n.y,0,1);
}`;

export const GLASS_FS = `${HEAD}${NOISE}
in vec2 v_p, v_c; flat in vec4 v1, v2; flat in float v_px; out vec4 o;
uniform vec3 u_glass[8]; uniform vec3 u_light; uniform float u_strength, u_time;

float etch(int id, vec2 p){ // each piece has its own engraved mark
  float d;
  if(id==1) d=abs(abs(p.y+.035*sin(p.x*6.28318))-.13);                  // twin waves
  else if(id==2) d=min(abs(length(p)-.24),abs(length(p)-.10));           // roundel
  else if(id==3) d=min(max(abs(p.x),abs(p.y)-.26),max(abs(p.y),abs(p.x)-.26)); // cross
  else if(id==4) d=max(abs(abs(p.x+p.y)-.12)*.7071,(abs(p.x-p.y)-.42)*.7); // rising bars
  else if(id==5) d=max(abs(abs(p.x-p.y)-.12)*.7071,(abs(p.x+p.y)-.42)*.7); // falling bars
  else if(id==6) d=abs((abs(p.x)+abs(p.y))-.25)*.7071;                    // lozenge
  else d=min(abs(max(abs(p.x),abs(p.y))-.21),length(p)-.045);            // framed dot
  return d;
}

void main(){
  int id=int(v1.x+.5), lk=int(v1.y+.5); vec2 p=v_p;
  float n=float(lk&1), e=float((lk>>1)&1), s=float((lk>>2)&1), w=float((lk>>3)&1);
  // Rounded box pushed out past joined sides, so only real borders are drawn.
  vec2 lo=vec2(-.5-w,-.5-n), hi=vec2(.5+e,.5+s);
  const float r=.13;
  vec2 q=abs(p-(lo+hi)*.5)-(hi-lo)*.5+r;
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r; // negative inside
  float px=1./v_px, cover=clamp(.5-(d+.5*px)*v_px,0.,1.);
  const float LW=.075;
  float in_=-d;
  // Solder joint where two joined sides meet, closing the lead round inner corners.
  float j=1e3;
  if(n*e>0.) j=min(j,length(vec2(.5-p.x,.5+p.y)));
  if(e*s>0.) j=min(j,length(vec2(.5-p.x,.5-p.y)));
  if(s*w>0.) j=min(j,length(vec2(.5+p.x,.5-p.y)));
  if(w*n>0.) j=min(j,length(vec2(.5+p.x,.5+p.y)));
  float edge=min(in_,j);
  float lead=clamp(.5+(LW-edge)*v_px,0.,1.);

  vec3 base=u_glass[id], lit=mix(vec3(1),u_light,.35)*(.75+.25*u_strength);
  float flash=v2.y;

  if(v2.x>.5){ // ghost: a glowing outline and a breath of colour
    float line=clamp(.5+(.055-edge)*v_px,0.,1.);
    float a=(line*.62+.085)*v1.w;
    vec3 g=(base*.75+.16)*1.05;
    o=vec4(g*a,a*.75)*cover; return;
  }

  vec2 np=p*2.6+v2.w*vec2(17.,31.);
  float rip=vnoise(np)*.6+vnoise(np*2.7)*.4;
  float shimmer=.93+.14*vnoise(v_c*.32+vec2(u_time*.12,-u_time*.07));
  vec3 g=base*(.52+.92*rip)*shimmer;
  g*=1.12-.30*(p.y+.5);
  // painted shading toward the lead
  g*=mix(.36,1.,smoothstep(LW,.30,edge));
  g+=(base*.6+.04)*.42*smoothstep(.52,.0,length(p-vec2(-.10,-.13)));
  // engraved mark
  float m=clamp(.5+(.020-etch(id,p))*v_px,0.,1.);
  g*=1.+.50*m; g+=m*.028;
  // hairline between joined cells
  float join=1e3;
  if(n>0.) join=min(join,.5+p.y); if(s>0.) join=min(join,.5-p.y);
  if(w>0.) join=min(join,.5+p.x); if(e>0.) join=min(join,.5-p.x);
  g*=1.-.42*clamp(.5+(.016-join)*v_px,0.,1.);
  g*=lit*v1.z*1.05;
  // light catching the surface
  float sp=smoothstep(.055,.0,abs(p.x+p.y+.42))*smoothstep(.34,.05,abs(p.x-p.y));
  g+=sp*.085*v1.z*(.6+.8*rip);

  // bevelled lead came
  float t=clamp(edge/LW,0.,1.);
  float bev=sin(t*3.14159);
  vec3 lc=vec3(.0055,.0055,.0075)+vec3(.030,.030,.036)*bev*bev*bev*(.45+.55*u_light*u_strength)*(p.x+p.y<0.?1.25:.7);

  if(v2.z>0.){ // cracking just before it bursts
    vec3 v=voro(p*3.2+v2.w*40.);
    float ck=clamp(.5+(.035*v2.z-v.x)*v_px*.32,0.,1.);
    g=mix(g,vec3(1.6,1.5,1.35),ck*v2.z);
  }
  g=mix(g,g*1.3+base*1.5+vec3(.9,.86,.78),flash);
  lc+=flash*base*.35;
  vec3 c=mix(g,lc,lead);
  o=vec4(c,1.)*cover*v1.w;
}`;

export const FX_VS = `${HEAD}
layout(location=0) in vec4 a0; // x, y, width, height
layout(location=1) in vec4 a1; // r, g, b, alpha
layout(location=2) in vec4 a2; // rotation, kind, p1, p2
uniform vec2 u_res, u_origin; uniform float u_cell;
out vec2 v_p; flat out vec4 v1, v2; flat out vec2 v_px;
void main(){
  vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)-.5;
  v_p=q*2.; v1=a1; v2=a2; v_px=max(a0.zw*u_cell*.5,vec2(.5));
  float s=sin(a2.x), k=cos(a2.x);
  vec2 c=a0.xy+mat2(k,s,-s,k)*(q*a0.zw);
  vec2 n=(u_origin+c*u_cell)/u_res*2.-1.;
  gl_Position=vec4(n.x,-n.y,0,1);
}`;

export const FX_FS = `${HEAD}
in vec2 v_p; flat in vec4 v1, v2; flat in vec2 v_px; out vec4 o;
float edge(vec2 p, vec2 a, vec2 b){ vec2 d=b-a; vec2 n=vec2(d.y,-d.x); vec2 np=n/v_px; return dot(p-a,n)/max(length(np),1e-4); }
void main(){
  int kind=int(v2.y+.5); vec2 p=v_p;
  if(kind==0){ // shard: a triangle whose corners vary with p1, glinting by p2
    float h=v2.z*6.28318;
    vec2 a=vec2(sin(h),cos(h))*.95, b=vec2(sin(h+1.7+v2.z),cos(h+1.7+v2.z))*.92, c=vec2(sin(h+3.9+v2.z*.6),cos(h+3.9+v2.z*.6))*.95;
    float d=min(edge(p,a,b),min(edge(p,b,c),edge(p,c,a)));
    float d2=min(-edge(p,a,b),min(-edge(p,b,c),-edge(p,c,a)));
    d=max(d,d2);
    float cov=clamp(d+.5,0.,1.); if(cov<=0.) discard;
    float rim=smoothstep(2.6,.6,d);
    vec3 col=v1.rgb*(.62+.9*rim)+vec3(1.,.97,.9)*v2.w;
    float al=v1.a*(.80+.20*rim);
    o=vec4(col*al,al*.9)*cov;
  } else if(kind==1){ // spark: additive soft point
    float r=length(p), g=max(0.,1.-r); g=g*g*g;
    o=vec4(v1.rgb*g*v1.a*3.,0.);
  } else if(kind==2){ // trail: fades upward and to the sides
    float t=p.y*.5+.5, x=1.-smoothstep(.72,1.,abs(p.x));
    o=vec4(v1.rgb*v1.a*t*t*x,0.);
  } else if(kind==3){ // expanding ring
    float r=length(p), w=v2.z, g=smoothstep(w,0.,abs(r-(1.-w)));
    o=vec4(v1.rgb*v1.a*g*g,0.);
  } else { // horizontal beam across a cleared row
    float y=1.-abs(p.y); float x=1.-smoothstep(.55,1.,abs(p.x));
    o=vec4(v1.rgb*v1.a*y*y*y*x,0.);
  }
}`;

export const COPY_FS = `${HEAD}
in vec2 v_uv; out vec4 o; uniform sampler2D u_tex;
void main(){ o=vec4(texture(u_tex,v_uv).rgb,1.); }`;

/** First step keeps only what is bright; later steps just shrink. */
export const DOWN_FS = `${HEAD}
in vec2 v_uv; out vec4 o; uniform sampler2D u_tex; uniform vec2 u_texel; uniform float u_first;
vec3 s(vec2 d){ return min(texture(u_tex,v_uv+d*u_texel).rgb,vec3(12.)); }
void main(){
  vec3 a=s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1));
  vec3 b=s(vec2(-2,-2))+s(vec2(2,-2))+s(vec2(-2,2))+s(vec2(2,2));
  vec3 e=s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2));
  vec3 c=a*.125+b*.03125+e*.0625+s(vec2(0))*.125;
  if(u_first>.5){ float m=max(c.r,max(c.g,c.b)); c*=smoothstep(.10,.95,m); }
  o=vec4(c,1.);
}`;

export const UP_FS = `${HEAD}
in vec2 v_uv; out vec4 o; uniform sampler2D u_tex; uniform vec2 u_texel; uniform float u_gain;
vec3 s(float x,float y){ return texture(u_tex,v_uv+vec2(x,y)*u_texel).rgb; }
void main(){
  vec3 c=s(0.,0.)*4.+(s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))*2.+s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.);
  o=vec4(c/16.*u_gain,1.);
}`;

export const COMPOSITE_FS = `${HEAD}${NOISE}
in vec2 v_uv; out vec4 o;
uniform sampler2D u_scene, u_bloom, u_wide, u_room;
uniform vec2 u_res, u_origin, u_shift; uniform float u_cell, u_time, u_dim, u_danger, u_flash;
void main(){
  vec2 uv=v_uv+u_shift;
  vec3 c=texture(u_scene,uv).rgb+texture(u_bloom,uv).rgb*.10;
  // Coloured light thrown on the wall by whatever glass is nearest.
  vec2 px=vec2(uv.x,1.-uv.y)*u_res, cell=(px-u_origin)/u_cell;
  float room=texture(u_room,uv).a;
  if(room>.003){
    vec2 near=clamp(cell,vec2(1.4,1.),vec2(8.6,18.6));
    float d=length(cell-near);
    near.y=clamp(near.y-d*.28,1.,18.6);
    vec2 nuv=(u_origin+near*u_cell)/u_res; nuv.y=1.-nuv.y;
    c+=texture(u_wide,nuv).rgb*room*.62*exp(-max(d-1.4,0.)*.24);
  }
  // danger: a slow red breath at the top of the field
  if(cell.x>0.&&cell.x<10.&&cell.y>0.&&cell.y<20.)
    c+=vec3(.16,.010,.012)*u_danger*smoothstep(8.,0.,cell.y)*(.55+.45*sin(u_time*4.2));
  c*=1.+u_flash*.35;
  vec2 v=v_uv-.5; c*=1.-.42*smoothstep(.30,.95,length(v*vec2(1.05,.95))*1.25);
  c*=u_dim;
  // soft shoulder that holds hue, easing toward white only when very hot
  float m=max(c.r,max(c.g,c.b));
  if(m>.7){ float t=.7+.3*(1.-exp(-(m-.7)/.55)); c*=t/m; c=mix(c,vec3(t),smoothstep(1.2,4.5,m)*.75); }
  c=mix(c*12.92,1.055*pow(max(c,vec3(0)),vec3(1./2.4))-.055,step(.0031308,c));
  c+=(hash(gl_FragCoord.xy+fract(u_time)*61.)-.5)/255.;
  o=vec4(c,1.);
}`;
