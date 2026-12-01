import sharp from "sharp";
import crypto from "crypto";
import { execSync } from "child_process";

const SHOT = "/home/samwise/.openclaw/workspace/media/inbound/openclaw-staged-892b1bc8-088b-4336-889f-d77f807534f7/image---9a4dd192-adb2-418a-9065-fb7f601e52f0.png";
const ORIG = "public/maps/celebration-terrain.png";
const MAPID = "map-celebration";
const LAYER = `${MAPID}:default`;
const USERID = process.env.ADMIN_ID;
const BS = 16;

// ---- chip (same as codec.ts) ----
const SECRET = process.env.WATERMARK_SECRET;
function chipFor(version, userId, bx, by) {
  const h = crypto.createHash("sha256")
    .update(`${SECRET}:watermark-chip:${version}:${MAPID}:${LAYER}:${userId}:${bx}:${by}`)
    .digest();
  return (h[0] & 1) ? 1 : -1;
}

function rgbToYcbcr(r, g, b) {
  return {
    y: 0.299*r + 0.587*g + 0.114*b,
    cb: 128 - 0.168736*r - 0.331264*g + 0.5*b,
    cr: 128 + 0.5*r - 0.418688*g - 0.081312*b,
  };
}

function integral(vals, w, h) {
  const ii = new Float64Array((w+1)*(h+1));
  const s = w+1;
  for (let y=1; y<=h; y++) {
    let rs = 0;
    for (let x=1; x<=w; x++) {
      rs += vals[(y-1)*w+(x-1)];
      ii[y*s+x] = ii[(y-1)*s+x] + rs;
    }
  }
  return ii;
}
function boxAvg(ii, w, x, y, size) {
  const s = w+1, x2=x+size, y2=y+size;
  return (ii[y2*s+x2] - ii[y*s+x2] - ii[y2*s+x] + ii[y*s+x]) / (size*size);
}

async function loadChroma(buf, scale=1) {
  let p = sharp(buf).ensureAlpha();
  if (scale !== 1) {
    const m = await p.metadata();
    p = p.resize(Math.round(m.width*scale), Math.round(m.height*scale));
  }
  const { data, info } = await p.raw().toBuffer({ resolveWithObject: true });
  const w=info.width, h=info.height, ch=info.channels;
  const cb = new Float64Array(w*h), cr = new Float64Array(w*h);
  for (let i=0;i<w*h;i++){
    const c = rgbToYcbcr(data[i*ch], data[i*ch+1], data[i*ch+2]);
    cb[i]=c.cb; cr[i]=c.cr;
  }
  return { w, h, iiCb: integral(cb,w,h), iiCr: integral(cr,w,h) };
}

function pearson(a, b) {
  const n=a.length; let ma=0,mb=0;
  for(let i=0;i<n;i++){ma+=a[i];mb+=b[i];}
  ma/=n;mb/=n;
  let num=0,da=0,db=0;
  for(let i=0;i<n;i++){const xa=a[i]-ma,xb=b[i]-mb;num+=xa*xb;da+=xa*xa;db+=xb*xb;}
  return num/Math.sqrt(da*db||1);
}

// scan a scale: search positions (stride for speed) + sub-block offsets at top position
function scanScale(orig, shot, version, userId) {
  const oBW = Math.floor(orig.w/BS), oBH = Math.floor(orig.h/BS);
  const sBW = Math.floor(shot.w/BS), sBH = Math.floor(shot.h/BS);
  if (sBW<1||sBH<1) return {score:0,pos:null};
  const maxBx = Math.max(0, oBW-sBW+1), maxBy = Math.max(0, oBH-sBH+1);
  const stride = Math.max(1, Math.floor(Math.min(maxBx,maxBy)/24));
  // coarse
  let coarse=[];
  for(let by=0;by<maxBy;by+=stride){
    for(let bx=0;bx<maxBx;bx+=stride){
      let n=0; const dCb=[],dCr=[],ch=[];
      for(let sy=0;sy<sBH;sy++)for(let sx=0;sx<sBW;sx++){
        const ox=(bx+sx)*BS, oy=(by+sy)*BS;
        if(ox+BS>orig.w||oy+BS>orig.h)continue;
        dCb.push(boxAvg(shot.iiCb,shot.w,sx*BS,sy*BS,BS)-boxAvg(orig.iiCb,orig.w,ox,oy,BS));
        dCr.push(boxAvg(shot.iiCr,shot.w,sx*BS,sy*BS,BS)-boxAvg(orig.iiCr,orig.w,ox,oy,BS));
        ch.push(chipFor(version,userId,bx+sx,by+sy)); n++;
      }
      if(n<4)continue;
      const sc=(pearson(dCb,ch)+pearson(dCr,ch))/2;
      coarse.push({bx,by,sc});
    }
  }
  coarse.sort((a,b)=>b.sc-a.sc);
  // refine top 3 with full sub-block offsets
  let best={score:0};
  for(const c of coarse.slice(0,3)){
    for(let oy=0;oy<BS;oy++)for(let ox=0;ox<BS;ox++){
      let n=0; const dCb=[],dCr=[],ch=[];
      for(let sy=0;sy<sBH;sy++)for(let sx=0;sx<sBW;sx++){
        const oxq=(bx=>bx)(0);
        const oxx=(c.bx+sx)*BS+ox, oyy=(c.by+sy)*BS+oy;
        const sxx=sx*BS, syy=sy*BS;
        if(oxx+BS>orig.w||oyy+BS>orig.h||sxx+BS>shot.w||syy+BS>shot.h)continue;
        dCb.push(boxAvg(shot.iiCb,shot.w,sxx,syy,BS)-boxAvg(orig.iiCb,orig.w,oxx,oyy,BS));
        dCr.push(boxAvg(shot.iiCr,shot.w,sxx,syy,BS)-boxAvg(orig.iiCr,orig.w,oxx,oyy,BS));
        ch.push(chipFor(version,userId,c.bx+sx,c.by+sy)); n++;
      }
      if(n<4)continue;
      const sc=(pearson(dCb,ch)+pearson(dCr,ch))/2;
      if(sc>best.score)best={score:sc,bx:c.bx,by:c.by,ox,oy};
    }
  }
  return best;
}

const shotBuf = await sharp(SHOT).png().toBuffer();
const shotMeta = await sharp(SHOT).metadata();
console.log("shot", shotMeta.width, shotMeta.height);

// Q1: is the screenshot the whole map? compare downscaled original to screenshot
const origSmall = await sharp(ORIG).resize(shotMeta.width, shotMeta.height).raw().toBuffer({resolveWithObject:true});
const shotRaw = await sharp(SHOT).ensureAlpha().raw().toBuffer({resolveWithObject:true});
let mse=0;
for(let i=0;i<origSmall.data.length;i+=4){const d=origSmall.data[i]-shotRaw.data[i];mse+=d*d;}
console.log("full-map MSE (luma):", (mse/(origSmall.data.length/4)).toFixed(2));

const orig = await loadChroma(await sharp(ORIG).png().toBuffer());
console.log("original loaded", orig.w, orig.h);

// Q2: fine scale search for v7 chroma signal
console.log("--- v7 chroma scan ---");
for(let s=2.0;s<=8.01;s+=0.25){
  const shot = await loadChroma(shotBuf, s);
  const r = scanScale(orig, shot, 7, USERID);
  if(r.score>0.25) console.log(`scale ${s.toFixed(2)}: score ${r.score.toFixed(4)} pos(${r.bx},${r.by}) off(${r.ox},${r.oy})`);
}
console.log("--- v7 chroma fine scan around best ---");

// Q3: v6 luma check at discrete scales (in case cached image is old)
function lumaVals(buf){const{data,info}=buf;const w=info.width,h=info.height;const l=new Float64Array(w*h);for(let i=0;i<w*h;i++){l[i]=0.299*data[i*4]+0.587*data[i*4+1]+0.114*data[i*4+2];}return{w,h,ii:integral(l,w,h)};}
const origL = lumaVals(await sharp(ORIG).ensureAlpha().raw().toBuffer({resolveWithObject:true}));
console.log("--- v6 luma scan ---");
for(const s of [1,1.5,2,3,4,6,8]){
  const sh = lumaVals(await sharp(shotBuf).ensureAlpha().resize(Math.round(shotMeta.width*s),Math.round(shotMeta.height*s)).raw().toBuffer({resolveWithObject:true}));
  const oBW=Math.floor(origL.w/BS),oBH=Math.floor(origL.h/BS);
  const sBW=Math.floor(sh.w/BS),sBH=Math.floor(sh.h/BS);
  if(sBW<1||sBH<1){console.log(`scale ${s}: too small`);continue;}
  const maxBx=Math.max(0,oBW-sBW+1),maxBy=Math.max(0,oBH-sBH+1);
  const stride=Math.max(1,Math.floor(Math.min(maxBx,maxBy)/24));
  let best=0;
  for(let by=0;by<maxBy;by+=stride)for(let bx=0;bx<maxBx;bx+=stride){
    let n=0;const d=[],ch=[];
    for(let sy=0;sy<sBH;sy++)for(let sx=0;sx<sBW;sx++){
      const ox=(bx+sx)*BS,oy=(by+sy)*BS;
      if(ox+BS>origL.w||oy+BS>origL.h)continue;
      d.push(boxAvg(sh.ii,sh.w,sx*BS,sy*BS,BS)-boxAvg(origL.ii,origL.w,ox,oy,BS));
      ch.push(chipFor(6,USERID,bx+sx,by+sy));n++;
    }
    if(n<4)continue;
    const sc=pearson(d,ch);
    if(sc>best)best=sc;
  }
  console.log(`scale ${s}: best ${best.toFixed(4)}`);
}
