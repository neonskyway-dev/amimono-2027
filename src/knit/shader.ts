export const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

// 1目 = V字に寄り添う2本の毛糸。高さ・撚り・毛羽立ちを式で作り、光を当てる
export const FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uCells; uniform vec2 uRes; uniform float uDpr, uTime, uS, uGlow, uCalm, uRod;
uniform vec2 uOrg, uDims; uniform vec4 uPoke[4]; uniform vec4 uNeedle; uniform vec4 uYarnA; uniform vec4 uYarnB; uniform vec4 uBall;
uniform vec3 uYarnCol;
out vec4 o;
const float R = .82;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec4 cell(vec2 c){ if (c.x < 0. || c.y < 0. || c.x >= uDims.x || c.y >= uDims.y) return vec4(0); return texelFetch(uCells, ivec2(c), 0); }
vec3 lin(vec3 c){ return c * c; }
const vec3 L = vec3(-.46, -.58, .67);
float lit(vec3 n){ return .30 + .92 * pow(clamp(dot(n, L) * .5 + .5, 0., 1.), 1.7); }

// 毛糸の1本（円柱）。ac: 横ずれ -1..1, al: 長さ方向（糸の太さを1とする）
vec3 strand(vec3 col, float ac, float al, vec2 dir, float det){
  float z = sqrt(max(0., 1. - ac*ac)); vec2 nrm = vec2(-dir.y, dir.x);
  float ph = al * 2.3 + ac * 2.1; float tw = cos(ph * 2.2);
  vec3 n = normalize(vec3(nrm * ac * .95 + dir * tw * .42 * det * z, z + .12));
  float f = noise(vec2(al * 7., ac * 5.)) ;
  return col * lit(n) * mix(.5, 1., smoothstep(0., .62, z)) * (1. - det * .24 * smoothstep(.1, 1., -sin(ph * 2.2 + .6))) * (1. + (f - .5) * .30 * det) + col * pow(1. - z, 2.) * .10;
}

// ---- 壁（生成りの布）と、布が落とす影
vec3 ground(vec2 P, vec2 size, vec2 q){
  float lg = length((P - size * vec2(.5, .36)) / max(size.x, size.y));
  vec3 wall = lin(mix(vec3(.985, .945, .880), vec3(.925, .855, .765), smoothstep(.05, .75, lg)));
  float weave = sin(P.x * 2.1) * sin(P.y * 2.1); wall *= 1. + weave * .012 + (noise(P * .55) - .5) * .035;

  float sh = 0.;
  for (int i = 0; i < 9; i++) { vec2 j = vec2(float(i % 3) - 1., float(i / 3) - 1.) * 11.; vec2 h = (q - vec2(9., 15.) + j + (hash(P + float(i)) - .5) * 9.) / vec2(uS, uS * R); sh += step(.02, cell(floor(h)).a); }
  wall *= mix(vec3(1), vec3(.52, .44, .42), sh / 9. * .8);
  return wall;
}

void main(){
  vec2 P = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr, size = uRes / uDpr;
  // ---- 布のゆれ・触れたところの波
  vec2 q = P - uOrg; vec2 slope = vec2(0); float hi = 0.;
  float sw = uCalm * min(uS * .22, 2.2);
  vec2 k1 = vec2(.0105, .0040), k2 = vec2(-.0058, .0120);
  float w1 = sin(dot(P, k1) + uTime * .9), w2 = sin(dot(P, k2) - uTime * .7);
  q += vec2(w2, w1) * sw; slope += (k1 * cos(dot(P, k1) + uTime * .9) + k2 * cos(dot(P, k2) - uTime * .7)) * 9.;
  for (int i = 0; i < 4; i++) { float a = uPoke[i].z; if (a > 1.6 || a < 0.) continue;
    vec2 d = P - uPoke[i].xy; float r = length(d) + .001, w = uPoke[i].w, x = (r - a * 300.) / w; float e = exp(-x * x) * exp(-a * 2.6) ;
    q += d / r * e * 7. * sin(x * 2.5 + 1.); slope += d / r * e * cos(x * 2.5) * .55; hi += e; }
  vec2 g = q / vec2(uS, uS * R);

  // ---- 編み目
  float det = smoothstep(6., 20., uS * uDpr), fine = smoothstep(30., 70., uS * uDpr);
vec3 col; float cx = floor(g.x), ry = floor(g.y), top = -1.; vec4 here = cell(vec2(cx, ry)); bool knit = here.a > .02;
  bool up = cell(vec2(cx, ry - 1.)).a > .02, dn = cell(vec2(cx, ry + 1.)).a > .02; float fy = fract(g.y);
  if (knit && (up || fy > .5) && (dn || fy < .5)) col = lin(here.rgb) * .16; // 布の内側では壁と影を計算しない
  else { col = ground(P, size, q); if (knit) col *= .62; }
  if (knit) top = -.9;
  for (int i = -1; i <= 1; i++) {
    float r = ry + float(i); vec4 c = cell(vec2(cx, r)); if (c.a < .02) continue;
    float grow = min(1., c.a / .7), pop = max(0., (c.a - .7) / .3);
    vec2 u = g - vec2(cx, r); float sgn = u.x < .5 ? -1. : 1.; float m = abs(u.x - .5), y = (u.y - .5) * R;
    vec2 v = vec2(m - .245, y); vec2 dir = normalize(vec2(-.36, 1.));
    float al = dot(v, dir), ac = dot(v, vec2(dir.y, -dir.x)); ac += .16 * al * al - .03;
    float len = .76 * grow, wid = .262 * mix(.5, 1., grow) * (1. + pop * .28);
    float fz = (noise(vec2(u.x * 26. + cx * 7., (u.y + r) * 22.)) - .5) * .17 * fine + (hash(vec2(cx, r)) - .5) * .04;
    float e = pow(abs(al / len), 2.6) + pow(ac / wid, 2.) + fz; if (e >= 1.) continue;
    float z = sqrt(1. - e), d = z * .5 + al * .42 + pop * .3; if (d < top) continue; top = d;
    float ph = al * 15. - ac * 10.; float tw = cos(ph * 1.25);
    vec2 nn = vec2(dir.y, -dir.x) * (ac / wid) * .95 + dir * (al / len) * .42 + dir * tw * .40 * det * z;
    vec3 n = normalize(vec3(nn.x * sgn, nn.y, z + .14) + vec3(-slope, 0.));
    vec3 b = lin(c.rgb) * (1. + (hash(vec2(cx, r) + 5.) - .5) * .10);
    float ao = mix(.34, 1., smoothstep(0., .7, z)) * mix(.62, 1., smoothstep(-.62, -.05, al));
    float fib = noise(vec2(al * 46. - ac * 30., ac * 90. * sgn)) - .5;
    col = b * lit(n) * ao * (1. - det * .26 * smoothstep(.0, 1., -sin(ph * 1.25 + .5))) * (1. + fib * .42 * fine) + b * pow(1. - z, 2.) * .12 + pop * b * .30;
  }
  if (top > -1.) col *= 1. + dot(-slope, vec2(.5, .7)) * .5 + hi * .10;

  // ---- 竹の編み針
  if (uNeedle.w > 0.) {
    vec2 a = uNeedle.xy; vec2 d = normalize(vec2(1., uNeedle.z)), v = P - a; float w = uNeedle.w, ac = dot(v, vec2(-d.y, d.x)), al = dot(v, d);
    vec2 v2 = v - vec2(w * .5, w * 1.1); float s2 = abs(dot(v2, vec2(-d.y, d.x))) / w; if (al > 0. && al < uRod) col *= 1. - .42 * (1. - smoothstep(.5, 1.7, s2));
    float tip = clamp(al / (w * 7.), .12, 1.), wn = w * sqrt(tip); 
    if (uRod < 9e4) { vec2 kv = (v - d * uRod) / (w * 2.1); float kr = dot(kv, kv); if (kr < 1.) { vec3 n = vec3(kv, sqrt(1. - kr)); col = lin(vec3(.80, .20, .15)) * lit(n) + pow(max(0., dot(reflect(-L, n), vec3(0, 0, 1))), 30.) * .5; al = -1.; } }
    if (al > 0. && al < uRod && abs(ac) < wn) { float x = ac / wn, z = sqrt(1. - x * x); vec3 n = normalize(vec3(vec2(-d.y, d.x) * x, z));
      float gr = noise(vec2(al * .035, ac / w * 7.)) ; vec3 b = lin(mix(vec3(.93, .74, .47), vec3(.82, .58, .33), gr)); 
      col = b * lit(n) * mix(.6, 1., z) + pow(max(0., dot(reflect(-L, n), vec3(0, 0, 1))), 26.) * .45; } }

  // ---- ほどけた毛糸・これから編む毛糸（2次ベジエ）
  if (uYarnB.w > 0.) {
    vec2 a = uYarnA.xy, b = uYarnA.zw, c = uYarnB.xy; float w = uYarnB.w, best = 1e9, sb = 1e9, tl = 0., al = 0., ac = 0.; vec2 pr = a, bd = vec2(1, 0);
    for (int i = 1; i <= 22; i++) { float t = float(i) / 22.; vec2 p = mix(mix(a, b, t), mix(b, c, t), t) + vec2(0., sin(t * 9. + uTime * 5.) * uYarnB.z * t * (1. - t) * 4.);
      vec2 s = p - pr; float ls = length(s) + .0001; vec2 dd = s / ls, v = P - pr; float h = clamp(dot(v, dd), 0., ls); float di = length(v - dd * h);
      if (di < best) { best = di; al = tl + h; ac = dot(v, vec2(-dd.y, dd.x)); bd = dd; }
      vec2 vs = v - vec2(w * .9, w * 1.6); sb = min(sb, length(vs - dd * clamp(dot(vs, dd), 0., ls))); tl += ls; pr = p; }
    col *= 1. - .36 * (1. - smoothstep(w * .3, w * 2.1, sb));
    float fz = (noise(P * 1.3) - .5) * w * .22; if (best + fz < w) col = strand(lin(uYarnCol), clamp(ac / w, -1., 1.), al / w, bd, smoothstep(2., 5., w)); }

  // ---- 毛糸玉
  if (uBall.z > 0.) {
    vec2 v = (P - uBall.xy) / uBall.z; float sr = length((P - uBall.xy - uBall.z * vec2(.20, .34)) / uBall.z); col *= 1. - .40 * (1. - smoothstep(.72, 1.28, sr));
    float rr = length(v); if (rr < 1.) { vec3 n = vec3(v, sqrt(1. - rr * rr)); float cs = cos(uBall.w), sn = sin(uBall.w); vec3 m = vec3(n.x * cs - n.y * sn, n.x * sn + n.y * cs, n.z);
      vec3 b = lin(uYarnCol) * .2; float tt = 0., den = 7.5;
      for (int i = 0; i < 5; i++) { float fi = float(i); vec3 ax = normalize(vec3(sin(fi * 2.4 + .5), cos(fi * 1.9 + 1.1), .55 * sin(fi * 3.1))); float u = dot(m, ax); float band = abs(u - (hash(vec2(fi, 3.)) - .5) * .55); if (band > .52 - fi * .07) continue;
        float s = u * den, fr = fract(s) * 2. - 1.; vec2 dr = normalize(vec2(-ax.y, ax.x) + .001); float an = atan(dot(m, cross(ax, vec3(.3, .5, .8))), dot(m, vec3(.3, .5, .8)));
        b = strand(lin(uYarnCol), fr, an * den * 1.9 + floor(s) * 3.1, dr, 1.) * smoothstep(0., .08, .52 - fi * .07 - band + .05); }
      col = b * (.42 + .95 * pow(clamp(dot(n, L) * .5 + .5, 0., 1.), 1.4)); } }

  col *= 1. + uGlow * .35; col = mix(col, lin(vec3(1., .96, .88)), clamp(uGlow * .25, 0., .5));
  o = vec4(pow(clamp(col, 0., 1.), vec3(.5)) + (hash(P * uDpr) - .5) / 255., 1.);
}`;
