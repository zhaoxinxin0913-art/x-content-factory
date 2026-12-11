const http=require('http'),fs=require('fs'),path=require('path'),puppeteer=require('puppeteer');
// Chrome 可执行文件路径
// Chrome 路径：环境变量 CHROME_PATH 优先（Linux服务器可留空用puppeteer自带Chromium），否则默认mac路径
const CHROME_PATH = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// puppeteer启动选项：有CHROME_PATH且文件存在才指定executablePath，否则用自带Chromium
const _fsCheck = require('fs');
function chromeOpts(extra){
  const o = Object.assign({headless:'new'}, extra||{});
  if(CHROME_PATH && _fsCheck.existsSync(CHROME_PATH)) o.executablePath = CHROME_PATH;
  return o;
}
// 加载环境变量
if(fs.existsSync(path.join(__dirname,'.env'))){
  fs.readFileSync(path.join(__dirname,'.env'),'utf8').split('\n').forEach(line=>{
    const [key,val]=line.trim().split('=');
    if(key&&val)process.env[key]=val;
  });
}
const PORT=5050,OUTPUT=path.join(__dirname,'output');
fs.existsSync(OUTPUT)||fs.mkdirSync(OUTPUT);
const{uploadToFeishu,listTables,parseFeishuUrl}=require('./feishu.js');
const{searchImagesForPosts}=require('./image-search.js');
const handleBatchMedia=require('./batch-media-handler.js');

// ============================================================
const STYLES=[{cls:'s1',css:'background:#fafafa',txt:'color:#333'},
{cls:'s2',css:'background:#0a0a0a',txt:'color:#ff6ec7;text-shadow:0 0 30px #ff6ec7'},
{cls:'s3',css:'background:linear-gradient(135deg,#e0c3fc,#8ec5fc)',txt:'color:#2d1b69'},
{cls:'s4',css:'background:linear-gradient(135deg,#a8edea,#fed6e3)',txt:'color:#2c3e50'},
{cls:'s5',css:'background:linear-gradient(135deg,#ff9a9e,#fecfef 50%,#a1c4fd)',txt:'color:#fff;text-shadow:0 2px 20px rgba(0,0,0,.3)'},
{cls:'s6',css:'background:#f4e4c1',txt:'color:#5d4037;font-style:italic'},
{cls:'s7',css:'background:#0f0f23',txt:'color:#00f2fe;text-shadow:0 0 40px rgba(0,242,254,.5)'}];
// 排除：纯个人状态 + 引流其他平台
const EXCLUDE_PERSONAL=/^(สวัสดี|good morning|good night|กู?ด(มอร์นิ่ง|ไนท์)|อรุณสวัสดิ์|ราตรีสวัสดิ์|นอนดึก|ง่วง|เหนื่อย|ตื่นสาย|วันนี้เหนื่อย|ปวดหัว|ไม่สบาย).{0,80}$/i;
const EXCLUDE_PLATFORM=/(?:ig|instagram|tiktok|ติ๊กต๊อก|line ?@|ไลน์|youtube|yt|subscribe|ซับ|ช่อง|คลิป(?:ลิ้งค์|ลิงก์)|bio|link in|linktree)/i;
const INTERACT_SIGNALS=/มั้ย|ไหม|อะไร|ไหน|ยังไง|ใคร|ทำไม|คิดว่า|ชอบ|แนะนำ|เคย|หรือ|บ้าง|\?/;
const EXCLUDE_STATUS=/^.{0,50}$/.source; // very short = likely personal update
function isGoodPost(t){
  if(t.length<30)return false;
  if(EXCLUDE_PLATFORM.test(t))return false;
  // 个人状态：仅排除没有互动信号的短碎碎念
  if(EXCLUDE_PERSONAL.test(t)&&!INTERACT_SIGNALS.test(t))return false;
  return true;
}
// (legacy) question keywords for backward compat
const Q=['มั้ย','ไหม','อะไร','ไหน','ยังไง','ใคร','เมื่อไหร่','ทำไม','กี่','?','ม้าย','ป้ะ','คะ','หรือ'];

function tagText(t){
  const r=[];
  if(/ความรัก|แฟน|โสด|จีบ|เลิก|ความสัมพันธ์|อกหัก/.test(t))r.push('#情感','#ความรัก');
  if(/งาน|ที่ทำงาน|เจ้านาย|เพื่อนร่วมงาน|ลาออก|ออฟฟิศ/.test(t))r.push('#职场','#ที่ทำงาน');
  if(/อาหาร|กิน|ขนม|เซเว่น|อร่อย|ผัดไทย/.test(t))r.push('#美食','#อาหาร');
  if(/ฟิค|นิยาย|อ่าน|เรื่อง/.test(t))r.push('#同人小说','#ฟิค');
  if(/ท่องเที่ยว|เที่ยว|บิน|เกาหลี|ญี่ปุ่น|ต่างประเทศ/.test(t))r.push('#旅行','#ท่องเที่ยว');
  if(/AI|เทคโนโลยี|เว็บ|แอพ/.test(t))r.push('#科技','#เทคโนโลยี');
  if(/เพลง|ฟัง/.test(t))r.push('#音乐','#เพลง');
  if(/วิ่ง|กีฬา|ออกกำลัง/.test(t))r.push('#运动','#กีฬา');
  if(/เพื่อน|กลุ่มเพื่อน/.test(t))r.push('#友情','#เพื่อน');
  if(/รอยสัก|สัก/.test(t))r.push('#纹身','#รอยสัก');
  if(/ลูก|สัตว์เลี้ยง/.test(t))r.push('#生活方式','#ไลฟ์สไตล์');
  if(!r.length)r.push('#生活','#ชีวิตประจำวัน');
  return [...new Set(r)].join(' ');
}

function basicCN(t){
  // 保留作为 fallback，实际翻译在 translatePosts() 中完成
  if(!t)return '';
  const m={แฟน:'对象',โสด:'单身',ความรัก:'爱情',เลิก:'分手',จีบ:'追',แต่งงาน:'结婚',คบ:'交往',คิดถึง:'想念',รัก:'爱',
  งาน:'工作',ลาออก:'辞职',เจ้านาย:'老板',เงินเดือน:'工资',
  อาหาร:'美食',กิน:'吃',ร้าน:'店',คาเฟ่:'咖啡馆',เค้ก:'蛋糕',อร่อย:'好吃',
  เพื่อน:'朋友',ครอบครัว:'家人',พ่อ:'爸爸',แม่:'妈妈',
  ชีวิต:'人生',ประสบการณ์:'经验',มาตรฐาน:'标准',อยากรู้:'想知道',วันเกิด:'生日'};
  let cn='';
  for(const[k,v] of Object.entries(m)) if(t.includes(k)) cn+=v+' ';
  return cn.trim()||'';
}

// Google Translate 免费 API 翻译
const https=require('https');
function translateText(text,sl='th',tl='zh-CN'){
  return new Promise((resolve)=>{
    const encoded=encodeURIComponent(text.substring(0,500));
    const url=`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encoded}`;
    https.get(url,(res)=>{
      let d='';res.on('data',c=>d+=c);res.on('end',()=>{
        try{const j=JSON.parse(d);resolve(j[0].map(x=>x[0]).join(''))}catch(e){resolve('')}
      });
    }).on('error',()=>resolve(''));
  });
}

// 判断是否为"纯链接"内容：去掉所有URL和@提及后无实际文字 → 不翻译，保持原文
function isPureLink(text){
  if(!text)return false;
  let t=text
    .replace(/https?:\/\/\S+/gi,'')   // http(s) 链接
    .replace(/www\.\S+/gi,'')          // www 链接
    .replace(/\S+\.(com|net|org|io|co|ly|me|tv|cn)\/?\S*/gi,'') // 裸域名链接
    .replace(/@\w+/g,'')               // @提及
    .replace(/[\s\u200b-\u200d]+/g,'');// 空白/零宽字符
  return t.length===0;  // 去掉链接后啥也不剩=纯链接
}

async function translatePosts(posts){
  // 并行翻译（每批5条）
  for(let i=0;i<posts.length;i+=5){
    const batch=posts.slice(i,i+5).filter(p=>!p.cn||p.cn.length<=20);
    await Promise.all(batch.map(async p=>{
      try{
        // 纯链接内容不翻译，保持原文
        if(isPureLink(p.q)){p.cn=p.q;return;}
        const translated=await translateText(p.q);
        if(translated&&translated.length>5)p.cn=translated;
      }catch(e){}
    }));
    if(i+5<posts.length)await new Promise(r=>setTimeout(r,200));
  }
}

function analyzeStyle(posts){
  // 话题分布（中文标签）
  const tc={};posts.forEach(p=>p.tags.split(' ').filter(t=>/[\u4e00-\u9fa5]/.test(t)).forEach(t=>{tc[t]=(tc[t]||0)+1}));
  const topTags=Object.entries(tc).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([t,n])=>({t,n}));
  // 互动均值
  let tl=0,tr=0,tv=0,ve=0;
  posts.forEach(p=>{const a=p.aria||'',l=parseInt(((a.match(/(\d[\d,]*)\s*like/)||['','0'])[1]).replace(/,/g,'')),r=parseInt(((a.match(/(\d[\d,]*)\s*repost/)||['','0'])[1]).replace(/,/g,'')),v=parseInt(((a.match(/(\d[\d,]*)\s*view/)||['','0'])[1]).replace(/,/g,''));if(l||r||v){tl+=l;tr+=r;tv+=v;ve++}});
  const n=ve||1;
  // 提问词频
  const qw={'มั้ย/ไหม':['มั้ย','ไหม'],'อะไร':['อะไร'],'ทำไม':['ทำไม'],'ใคร':['ใคร'],'ยังไง':['ยังไง']};
  const qs={};posts.forEach(p=>Object.entries(qw).forEach(([l,ws])=>{if(p.q&&ws.some(w=>p.q.includes(w)))qs[l]=(qs[l]||0)+1}));
  const topQ=Object.entries(qs).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([w,c])=>({w,c}));
  // 内容调性
  const all=posts.map(p=>p.q).join(' ');const tones=[];
  if(/ขอบคุณ|รัก|น่ารัก|ซึ้ง|อบอุ่น/.test(all))tones.push('温暖亲和');
  if(/555|ฮา|ตลก|ขำ|เฮฮา/.test(all))tones.push('幽默风趣');
  if(/ชีวิต|ความรู้สึก|ความหมาย|จริงๆ|ลึกๆ/.test(all))tones.push('深度思考');
  if(/กิน|อาหาร|คาเฟ่|ร้าน|ขนม/.test(all))tones.push('生活分享');
  if(!tones.length)tones.push('轻松互动');
  // 最热帖
  let bp=null,bs=0;posts.forEach(p=>{const v=parseInt(((p.aria||'').match(/(\d[\d,]*)\s*view/)||['','0'])[1].replace(/,/g,''));if(v>bs){bs=v;bp=p}});
  return{topTags,avgLikes:Math.round(tl/n),avgReposts:Math.round(tr/n),avgViews:Math.round(tv/n),topQ,tone:tones.slice(0,3).join(' · '),bestPost:bp?{q:bp.q.substring(0,60)+(bp.q.length>60?'…':''),views:bs}:null};
}

// ============================================================
async function scrapeX(url,token,maxCount){
  const b=await puppeteer.launch(chromeOpts({args:['--no-sandbox','--disable-setuid-sandbox','--disable-blink-features=AutomationControlled','--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36']}));
  const p=await b.newPage();await p.setViewport({width:1280,height:900});
  await p.setExtraHTTPHeaders({'Accept-Language':'en-US,en;q=0.9'});
  // CDP层注入cookie（避免SecurityError，省去首页导航）
  await p.setCookie(
    { name:'auth_token', value:token, domain:'.x.com', path:'/', secure:true, httpOnly:false },
    { name:'auth_token', value:token, domain:'.twitter.com', path:'/', secure:true, httpOnly:false }
  );
  const m=url.match(/x\.com\/(\w+)/),handle=m?m[1]:'unknown';
  await p.goto(`https://x.com/${handle}`,{waitUntil:'domcontentloaded',timeout:60000});
  await p.waitForSelector('[data-testid="tweet"]',{timeout:30000});
  await new Promise(r=>setTimeout(r,1500));
  const posts=new Map();
  for(let s=0;s<15&&posts.size<maxCount;s++){
    const np=await p.evaluate(()=>{
      const f=[];document.querySelectorAll('[data-testid="tweet"]').forEach(a=>{
        const t=a.querySelector('[data-testid="tweetText"]')?.innerText||'';
        if(!t||f.some(x=>x.text===t))return;
        const link=a.querySelector('a[href*="/status/"]');
        const href=link?link.getAttribute('href'):'';
        // 提取媒体信息
        const imgs=[];
        a.querySelectorAll('img[src*="pbs.twimg.com/media"]').forEach(img=>{
          const src=img.src;
          if(src&&!src.includes('profile_images'))imgs.push(src);
        });
        const hasVideo=!!a.querySelector('video') || !!a.querySelector('[data-testid="videoPlayer"]');
        f.push({text:t,date:(a.querySelector('time')?.getAttribute('datetime')||'').split('T')[0],aria:a.querySelector('[role="group"]')?.getAttribute('aria-label')||'',href,images:imgs,hasVideo});
      });return f;
    });
    np.filter(x=>isGoodPost(x.text)).forEach(x=>{const k=x.text.substring(0,50);if(!posts.has(k))posts.set(k,x)});
    if(posts.size>=maxCount)break;
    await p.evaluate(()=>window.scrollBy(0,3000));await new Promise(r=>setTimeout(r,1200));
  }
  await b.close();
  const postList=[...posts.values()].slice(0,maxCount).map(x=>({q:x.text.trim().replace(/\n+/g,' '),date:x.date,aria:x.aria,tags:tagText(x.text),cn:basicCN(x.text),link:x.href?`https://x.com${x.href}`:'',comments:[],images:x.images||[],hasVideo:x.hasVideo||false}));
  return{handle,posts:postList};
}

// ============================================================
function genCards(jobDir,posts){
  let css='',cards='',fullCards='';
  const fontCSS=fs.readFileSync(path.join(__dirname,'fonts','font-face.css'),'utf8');
  STYLES.forEach(s=>css+=`.${s.cls}{${s.css}}.${s.cls} .q{${s.txt}}\n`);
  posts.forEach((p,i)=>{const s=STYLES[i%STYLES.length];
    cards+=`<div class="card ${s.cls}"><div class="q">${p.q}</div></div>\n`;
    fullCards+=`<div class="card ${s.cls}"><div class="q">${p.q}</div></div>\n`;
  });
  // 截图用 HTML（900×1200 原始尺寸）
  fs.writeFileSync(path.join(jobDir,'cards_full.html'),`<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><style>
${fontCSS}
*{margin:0;padding:0;box-sizing:border-box}body{background:#111;display:flex;flex-wrap:wrap;gap:20px;padding:20px;justify-content:center}
.card{width:900px;height:1200px;border-radius:36px;display:flex;align-items:center;justify-content:center;font-family:'Noto Sans Thai',sans-serif;padding:80px 70px;overflow:hidden}
.q{font-size:60px;font-weight:800;line-height:1.4;text-align:center;overflow:hidden;display:-webkit-box;-webkit-line-clamp:10;-webkit-box-orient:vertical}
${css}</style></head><body>${fullCards}</body></html>`,'utf8');
  // 浏览用 HTML（缩略图网格）
  fs.writeFileSync(path.join(jobDir,'cards.html'),`<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><style>
${fontCSS}
*{margin:0;padding:0;box-sizing:border-box}body{background:#111;display:flex;flex-wrap:wrap;gap:14px;padding:20px;justify-content:center}
.card{width:280px;height:373px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-family:'Noto Sans Thai',sans-serif;padding:24px 20px;cursor:pointer;transition:transform .2s;overflow:hidden}
.card:hover{transform:scale(1.03)}
.q{font-size:18px;font-weight:800;line-height:1.4;text-align:center;overflow:hidden;display:-webkit-box;-webkit-line-clamp:12;-webkit-box-orient:vertical}
.modal{display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,.85);z-index:999;align-items:center;justify-content:center}
.modal.show{display:flex}
.modal .big{width:900px;height:1200px;max-width:90vw;max-height:90vh;border-radius:36px;display:flex;align-items:center;justify-content:center;font-family:'Noto Sans Thai',sans-serif;padding:80px 70px;object-fit:contain}
.modal .big .q{font-size:60px}
.modal .close{position:fixed;top:20px;right:30px;color:#fff;font-size:32px;cursor:pointer;z-index:1000}
${css}</style></head><body>${cards}
<div class="modal" id="modal" onclick="this.classList.remove('show')"><span class="close">✕</span><div class="big" id="bigCard"></div></div>
<script>document.querySelectorAll('.card').forEach(c=>c.onclick=()=>{const m=document.getElementById('modal'),b=document.getElementById('bigCard');b.className='big '+c.className.replace('card ','');b.innerHTML=c.innerHTML;m.classList.add('show')})</script></body></html>`,'utf8');
}

async function screenshotCards(jobDir){
  const cp=path.join(jobDir,'cards_full.html'),id=path.join(jobDir,'imgs');fs.existsSync(id)||fs.mkdirSync(id,{recursive:true});
  const b=await puppeteer.launch(chromeOpts({args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage']})),p=await b.newPage();
  await p.setViewport({width:1200,height:900});await p.goto(`file://${cp}`,{waitUntil:'networkidle0',timeout:30000});
  await p.evaluate(()=>document.fonts.ready);
  const cards=await p.$$('.card');
  for(let i=0;i<cards.length;i++)await cards[i].screenshot({path:path.join(id,`card_${String(i+1).padStart(3,'0')}.png`)});
  await b.close();return cards.length;
}

function genPreview(jobDir,handle,posts){
  const fontCSS=fs.readFileSync(path.join(__dirname,'fonts','font-face.css'),'utf8');
  let blocks='';
  posts.forEach((p,i)=>{const n=String(i+1).padStart(3,'0');
    // 优先使用真实配图，没有则用AI生成卡片
    const hasRealImage = p.imageSearch && p.imageSearch.images && p.imageSearch.images.length > 0;
    const imgSrc = hasRealImage ? p.imageSearch.images[0].url : `imgs/card_${n}.png`;
    const imgCredit = hasRealImage ? `<a href="${p.imageSearch.images[0].authorUrl}" target="_blank" style="font-size:10px;color:#999;text-decoration:none">📷 ${p.imageSearch.images[0].author}</a>` : '';
    const imgDownload = hasRealImage ? p.imageSearch.images[0].downloadUrl : `/api/download/${handle}/imgs/card_${n}.png`;
    
    // 从X抓取的媒体附件
    const hasXMedia = (p.images && p.images.length > 0) || p.hasVideo;
    let xMediaHTML = '';
    if(hasXMedia){
      xMediaHTML += '<div style="margin-top:8px;padding:8px;background:#f0f8ff;border-radius:6px;border:1px solid #d0e8ff">';
      xMediaHTML += '<div style="font-size:11px;color:#1d9bf0;font-weight:600;margin-bottom:4px">📎 帖子附件:</div>';
      if(p.images && p.images.length > 0){
        xMediaHTML += `<div style="font-size:11px;color:#666">${p.images.length} 张图片</div>`;
        p.images.forEach((img,idx)=>{
          xMediaHTML += `<a href="${img}" target="_blank" style="font-size:11px;color:#1d9bf0;margin-right:8px">图${idx+1}</a>`;
        });
      }
      if(p.hasVideo){
        xMediaHTML += `<div style="font-size:11px;color:#666;margin-top:4px">🎬 含视频</div>`;
      }
      xMediaHTML += '</div>';
    }
    
    blocks+=`<div class="post" id="post${i}">
  <div style="position:relative;width:200px;flex-shrink:0">
    <img src="${imgSrc}" style="width:200px;height:267px;object-fit:cover;border-radius:8px 0 0 8px" onerror="this.src='imgs/card_${n}.png'">
    ${imgCredit?`<div style="position:absolute;bottom:4px;left:4px;background:rgba(0,0,0,0.7);padding:2px 6px;border-radius:3px">${imgCredit}</div>`:''}
  </div>
  <div class="body">
    <div class="th">🇹🇭 ${p.q}</div>
    <div class="cn">🇨🇳 ${p.cn||'—'}</div>
    ${hasRealImage?`<div style="font-size:11px;color:#999;margin:4px 0">🔍 关键词: ${p.imageSearch.query}</div>`:''}\n    ${xMediaHTML}\n    ${p.comments&&p.comments.length?`<div class="cmts"><div class="cmts-title">💬 热门评论</div>${p.comments.map(c=>`<div class="cmt"><span class="cmt-text">${c.text.replace(/\n/g,' ').substring(0,100)}</span><span class="cmt-likes">❤️${c.likes}</span></div>`).join('')}</div>`:''}\n    <div class="aria">${p.aria}</div>
    <div class="tags">${p.tags.split(' ').map(t=>`<span class="t">${t}</span>`).join('')}</div>
    <div class="actions">
      <a class="dl" href="${imgDownload}" target="_blank">⬇️ 图片</a>
      ${p.link?`<a class="dl" href="${p.link}" target="_blank" style="background:#1d9bf0">🔗</a>`:''}
      ${hasRealImage?`<a class="dl" href="imgs/card_${n}.png" download style="background:#666">🎨 AI卡片</a>`:''}\n      <button class="pub" onclick="togglePub(${i})" id="btn${i}">📌</button>
    </div>
  </div></div>
`});
  const html=`<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>@${handle} 素材包</title><style>
${fontCSS}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#fafafa;color:#1a1a1a;font-family:'Noto Sans Thai',-apple-system,sans-serif;padding:24px}
h1{font-size:24px;text-align:center;color:#000;margin-bottom:4px}
.sub{text-align:center;color:#999;margin-bottom:18px;font-size:14px}
.top-bar{display:flex;gap:8px;justify-content:center;margin-bottom:28px;flex-wrap:wrap}
.top-bar a,.top-bar button{background:#000;color:#fff;padding:8px 18px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;border:none;cursor:pointer}
.top-bar .zip{background:#333}
.grid{max-width:900px;margin:0 auto;display:flex;flex-direction:column;gap:20px}
.post{background:#fff;border:1px solid #e5e5e5;border-radius:12px;overflow:hidden;display:flex}
.post img{width:200px;height:267px;object-fit:cover;flex-shrink:0;border-right:1px solid #f0f0f0}
.body{padding:18px 22px;display:flex;flex-direction:column;gap:8px;min-width:0;flex:1}
.th{font-size:16px;font-weight:700;line-height:1.5;color:#000;word-break:break-word}
.cn{font-size:14px;color:#666;line-height:1.5;border-left:3px solid #e0e0e0;padding-left:10px;margin:4px 0}
.cmts{background:#f8f8f8;border-radius:8px;padding:10px 12px;margin:4px 0}
.cmts-title{font-size:11px;color:#999;font-weight:600;margin-bottom:6px}
.cmt{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:5px;font-size:12px;line-height:1.4}
.cmt-text{color:#333;flex:1}
.cmt-likes{color:#999;font-size:11px;white-space:nowrap}
.aria{color:#bbb;font-size:11px}
.tags{display:flex;flex-wrap:wrap;gap:4px}
.t{background:#f3f3f3;color:#888;padding:2px 8px;border-radius:4px;font-size:11px}
.actions{display:flex;gap:8px;margin-top:auto;padding-top:4px}
.dl{background:#000;color:#fff;padding:5px 12px;border-radius:5px;text-decoration:none;font-size:12px}
.pub{background:#fff;color:#000;border:1.5px solid #ddd;padding:5px 12px;border-radius:5px;cursor:pointer;font-size:12px}
.pub.done{background:#000;color:#fff;border-color:#000}
</style></head><body>
<h1>🐱 @${handle} 发帖素材包</h1>
<p class="sub">${posts.length} 条提问帖</p>
<div class="top-bar">
  <a class="zip" href="/api/zip/${handle}">📦 下载全部 ZIP</a>
  <a href="/output/${handle}/cards.html">🎨 纯卡片页</a>
  <button onclick="showPublished()">✅ 只看已发布</button>
  <button onclick="showAll()">📋 查看全部</button>
</div>
<div class="grid">
${blocks}</div>
<script>
const total=${posts.length};
let published=new Set(JSON.parse(localStorage.getItem('pub_${handle}')||'[]'));
function togglePub(i){
  const btn=document.getElementById('btn'+i);
  if(published.has(i)){published.delete(i);btn.textContent='📌 标记发布';btn.classList.remove('done')}
  else{published.add(i);btn.textContent='✅ 已发布';btn.classList.add('done')}
  localStorage.setItem('pub_${handle}',JSON.stringify([...published]));
}
function showPublished(){document.querySelectorAll('.post').forEach((p,i)=>{p.style.display=published.has(i)?'':'none'})}
function showAll(){document.querySelectorAll('.post').forEach(p=>p.style.display='')}
// restore state
published.forEach(i=>{const btn=document.getElementById('btn'+i);if(btn){btn.textContent='✅ 已发布';btn.classList.add('done')}});
</script></body></html>`;
  fs.writeFileSync(path.join(jobDir,'preview.html'),html,'utf8');
}

// ============================================================
const INDEX=`<!DOCTYPE html><html lang="zh"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>X 内容工厂</title><style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#fff;color:#1a1a1a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;min-height:100vh}
.c{max-width:680px;margin:0 auto;padding:60px 20px}
.hero{text-align:center;margin-bottom:40px}
.hero h1{font-size:32px;font-weight:800;color:#000}
.hero p{color:#999;font-size:15px;margin-top:6px}
.box{border:1.5px solid #e5e5e5;border-radius:14px;padding:28px;margin-bottom:16px}
.box h2{font-size:15px;font-weight:700;margin-bottom:4px;color:#000}
.box .dsc{color:#999;font-size:12px;margin-bottom:14px}
.inp{width:100%;padding:12px 14px;border:1.5px solid #ddd;border-radius:8px;font-size:14px;outline:none;margin-bottom:10px;transition:border .2s}
.inp:focus{border-color:#000}
.btn{width:100%;padding:14px;border-radius:10px;border:none;font-size:16px;font-weight:700;cursor:pointer;transition:all .2s}
.btn-go{background:#000;color:#fff}.btn-go:hover{background:#333}
.btn-go:disabled{opacity:.3}
.result{border:1.5px solid #e5e5e5;border-radius:14px;padding:28px;margin-top:16px;display:none}
.result.show{display:block}
.result h3{font-size:16px;margin-bottom:14px}
.stats{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:14px}
.st{border:1.5px solid #eee;border-radius:10px;padding:14px 18px;text-align:center;min-width:80px}
.st .n{font-size:24px;font-weight:800;color:#000}
.st .l{font-size:11px;color:#999;margin-top:2px}
.btns{display:flex;gap:8px;flex-wrap:wrap}
.btns a{background:#000;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:600}
.btns a.png{background:#fff;color:#000;border:1.5px solid #000}
.log{border:1.5px solid #eee;border-radius:10px;padding:14px;margin-top:14px;max-height:260px;overflow-y:auto;font-family:monospace;font-size:12px;display:none}
.log.show{display:block}
.log .ln{margin:2px 0;color:#999}.log .ok{color:#000}.log .err{color:#c00}.log .info{color:#666}
.range-wrap{margin:10px 0}.range-wrap label{font-size:12px;color:#999;display:flex;justify-content:space-between}
.range-wrap input[type=range]{width:100%;margin-top:4px}
.note{background:#f9f9f9;border:1px solid #eee;border-radius:8px;padding:10px 14px;font-size:11px;color:#999;margin-top:10px}
details summary{color:#999;font-size:12px;cursor:pointer}
details div{background:#f9f9f9;padding:10px;border-radius:6px;margin-top:6px;font-size:11px;color:#666;line-height:1.7}
.analysis{border:1.5px solid #e5e5e5;border-radius:14px;padding:24px;margin-top:14px}
.analysis h4{font-size:14px;font-weight:700;color:#000;margin-bottom:14px}
.an-row{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:14px}
.an-stat{background:#f7f7f7;border-radius:8px;padding:10px 16px;text-align:center;min-width:70px}
.an-stat .v{font-size:20px;font-weight:800;color:#000}
.an-stat .k{font-size:10px;color:#999;margin-top:2px}
.an-tags{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.an-tag{background:#f0f0f0;border-radius:20px;padding:3px 10px;font-size:12px;color:#555}
.an-tag span{color:#000;font-weight:700;margin-left:4px}
.an-tone{font-size:13px;color:#555;margin-bottom:12px}
.an-qrow{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.an-qw{background:#000;color:#fff;border-radius:20px;padding:3px 10px;font-size:12px}
.an-best{background:#f9f9f9;border-radius:8px;padding:10px 14px;font-size:12px;color:#333;line-height:1.5}
.an-best .bv{color:#999;font-size:11px;margin-top:3px}
</style></head><body><div class="c">
<div style="text-align:right;margin-bottom:-30px"><select id="langSel" onchange="setLang(this.value)" style="width:auto;padding:6px 10px;background:#f0f0f0;color:#333;font-size:12px;border:1px solid #ddd;border-radius:6px;cursor:pointer">
  <option value="zh">🇨🇳 中文</option>
  <option value="en">🇬🇧 English</option>
  <option value="th">🇹🇭 ไทย</option>
  <option value="vi">🇻🇳 Tiếng Việt</option>
  <option value="id">🇮🇩 Indonesia</option>
  <option value="tr">🇹🇷 Türkçe</option>
  <option value="ar">🇸🇦 العربية</option>
  <option value="fil">🇵🇭 Filipino</option>
</select></div>
<div class="hero"><h1 data-i18n="title">X 内容工厂</h1><p data-i18n="subtitle">输入链接 → 自动抓取 → 配图下载</p></div>
<div style="display:flex;gap:8px;justify-content:center;margin-bottom:20px;position:relative;z-index:10">
  <button class="btn" id="tabBatchBtn" style="width:auto;padding:10px 24px;background:#000;color:#fff;font-size:13px;cursor:pointer" data-i18n="tabBatch">📋 批量抓取</button>
  <button class="btn" id="tabMediaBtn" style="width:auto;padding:10px 24px;background:#fff;color:#000;border:1.5px solid #000;font-size:13px;cursor:pointer" data-i18n="tabMedia">🎬 媒体搬运</button>
  <button class="btn" id="tabMonitorBtn" style="width:auto;padding:10px 24px;background:#fff;color:#000;border:1.5px solid #000;font-size:13px;cursor:pointer" data-i18n="tabMonitor">📡 监控</button>
</div>
<div id="tab-batch">
<div class="box">
  <h2 data-i18n="lblUrl">🔗 X 博主链接</h2>
  <input class="inp" id="url" data-ph="phUrl" placeholder="https://x.com/博主用户名">
  <h2 style="margin-top:14px" data-i18n="lblToken">🔐 Auth Token</h2>
  <p class="dsc" data-i18n="lblTokenDesc">不知道 token 是什么？→ <a href="/get-token" target="_blank" style="color:#1d9bf0;font-weight:700">点这里获取</a></p>
  <div style="display:flex;gap:8px;margin-bottom:10px">
    <input class="inp" id="token" data-ph="phToken" placeholder="粘贴 auth_token" style="flex:1;margin-bottom:0">
    <button class="btn" data-i18n="btnGetToken" style="width:auto;padding:12px 14px;background:#1d9bf0;color:#fff;font-size:13px;white-space:nowrap" onclick="window.open('https://x.com','_blank');alert(i18n[curLang].alertToken||i18n.en.alertToken)">🔐 获取Token</button>
    <button class="btn" data-i18n="btnPaste" style="width:auto;padding:12px 14px;background:#333;color:#fff;font-size:13px;white-space:nowrap" onclick="pasteToken('token',this)">📋 粘贴</button>
  </div>
  <details><summary data-i18n="howTo">📖 怎么获取？</summary>
  <div data-i18n="howToDetail">1. 打开 x.com 并登录<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. 找到 auth_token → 双击 Value 复制</div></details>
  <div class="range-wrap"><label><span data-i18n="lblCount">数量</span><span id="cnt">30</span></label><input type="range" id="count" min="10" max="100" value="30" oninput="document.getElementById('cnt').textContent=this.value"></div>
  <div style="margin:12px 0;display:flex;align-items:center;gap:8px">
    <input type="checkbox" id="downloadMedia" style="width:auto;margin:0">
    <label for="downloadMedia" data-i18n="dlMedia" style="font-size:13px;color:#333;cursor:pointer">📦 同时下载帖子附件（图片/视频）</label>
  </div>
  <button class="btn btn-go" id="goBtn" onclick="run()" data-i18n="btnRun">🚀 开始抓取</button>
  <div class="note" data-i18n="note">仅用于访问公开帖子，不会存储</div>
</div>
<div class="result" id="result"></div><div class="log" id="log"></div></div>
<div id="tab-media" style="display:none">
<div class="box">
  <h2 data-i18n="mediaTitle">🎬 媒体搬运</h2>
  <p class="dsc" data-i18n="mediaDesc">输入单条或多条帖子链接，提取文案、图片/视频、优质评论</p>
  <div style="display:flex;gap:8px;margin-bottom:10px">
    <button class="btn" data-i18n="modeSingle" style="width:auto;padding:8px 16px;background:#000;color:#fff;font-size:12px" onclick="switchMediaMode('single')" id="modeSingle">单条</button>
    <button class="btn" data-i18n="modeBatch" style="width:auto;padding:8px 16px;background:#fff;color:#000;border:1.5px solid #000;font-size:12px" onclick="switchMediaMode('batch')" id="modeBatch">批量 (最多40条·自动分波)</button>
  </div>
  <div id="single-mode">
    <input class="inp" id="murl" data-ph="phMediaUrl" placeholder="https://x.com/用户名/status/帖子ID">
  </div>
  <div id="batch-mode" style="display:none">
    <textarea class="inp" id="burls" rows="8" style="resize:vertical;font-family:monospace;font-size:12px" data-ph="phBurls" placeholder="每行一个链接，最多40条，例如：&#10;https://x.com/user1/status/123&#10;https://x.com/user2/status/456&#10;https://x.com/user3/status/789"></textarea>
    <p data-i18n="batchHint" style="font-size:11px;color:#999;margin:4px 0">💡 支持同时处理多个帖子，自动并发下载</p>
  </div>
  <h2 style="margin-top:14px" data-i18n="lblToken2">🔐 Auth Token</h2>
  <div style="display:flex;gap:8px;margin-bottom:10px">
    <input class="inp" id="mtoken" data-ph="phToken" placeholder="粘贴 auth_token" style="flex:1;margin-bottom:0">
    <button class="btn" data-i18n="btnGetToken" style="width:auto;padding:12px 14px;background:#1d9bf0;color:#fff;font-size:13px;white-space:nowrap" onclick="window.open('https://x.com','_blank');alert(i18n[curLang].alertToken||i18n.en.alertToken)">🔐 获取Token</button>
    <button class="btn" data-i18n="btnPaste" style="width:auto;padding:12px 14px;background:#333;color:#fff;font-size:13px;white-space:nowrap" onclick="pasteToken('mtoken',this)">📋 粘贴</button>
  </div>
  <details style="margin:10px 0;border:1px solid #eee;border-radius:8px;padding:10px 12px">
    <summary data-i18n="feishuTitle" style="cursor:pointer;font-size:13px;font-weight:600;color:#333">🗂️ 飞书表格设置（可选，默认传到原表格）</summary>
    <div style="margin-top:10px">
      <p data-i18n="feishuDesc" style="font-size:11px;color:#999;margin-bottom:6px">粘贴飞书多维表格链接，点「加载子表」后选择要传入的数据表。留空则使用默认表格。</p>
      <div style="display:flex;gap:8px;margin-bottom:8px">
        <input class="inp" id="feishuUrl" placeholder="https://xxx.feishu.cn/base/xxxxx?table=xxxxx" style="flex:1;margin-bottom:0">
        <button class="btn" data-i18n="btnLoadTables" style="width:auto;padding:12px 14px;background:#00ba7c;color:#fff;font-size:13px;white-space:nowrap" onclick="loadFeishuTables()">📋 加载子表</button>
      </div>
      <select id="feishuTableSelect" style="width:100%;padding:10px;border:1.5px solid #ddd;border-radius:8px;font-size:13px;display:none"></select>
      <p id="feishuTableStatus" style="font-size:11px;color:#666;margin-top:6px"></p>
    </div>
  </details>
  <button class="btn btn-go" id="mBtn" onclick="runMedia()" data-i18n="btnMedia">🎬 开始搬运</button>
</div>
<div class="result" id="mresult"></div><div class="log" id="mlog"></div></div>
<div id="tab-monitor" style="display:none">
<div class="box">
  <h2 data-i18n="monTitle">📡 博主监控</h2>
  <p class="dsc" data-i18n="monDesc">输入博主列表（每行一个用户名），自动监控新帖并存档</p>
  <textarea class="inp" id="monList" rows="5" style="resize:vertical" data-ph="phMon" placeholder="每行一个用户名，如：&#10;m4ilboq&#10;wtffrio&#10;pastloverwarm_"></textarea>
  <h2 style="margin-top:14px" data-i18n="lblToken3">🔐 Auth Token</h2>
  <div style="display:flex;gap:8px;margin-bottom:10px">
    <input class="inp" id="monToken" data-ph="phToken" placeholder="粘贴 auth_token" style="flex:1;margin-bottom:0">
    <button class="btn" data-i18n="btnGetToken" style="width:auto;padding:12px 14px;background:#1d9bf0;color:#fff;font-size:13px;white-space:nowrap" onclick="window.open('https://x.com','_blank');alert(i18n[curLang].alertToken||i18n.en.alertToken)">🔐 获取Token</button>
    <button class="btn" data-i18n="btnPaste" style="width:auto;padding:12px 14px;background:#333;color:#fff;font-size:13px;white-space:nowrap" onclick="pasteToken('monToken',this)">📋 粘贴</button>
  </div>
  <div style="display:flex;gap:10px;margin:10px 0;align-items:center">
    <span style="font-size:12px;color:#666" data-i18n="monFreq">监控频率：</span>
    <select id="monFreq" style="padding:6px 12px;border-radius:6px;border:1.5px solid #ddd;font-size:13px">
      <option value="60" data-i18n="freq1">每小时</option><option value="180" data-i18n="freq3">每3小时</option><option value="360" data-i18n="freq6">每6小时</option><option value="720" data-i18n="freq12">每12小时</option><option value="1440" data-i18n="freq24">每天</option>
    </select>
  </div>
  <button class="btn btn-go" id="monBtn" data-i18n="btnSaveMon" onclick="saveMonitor()">💾 保存监控</button>
  <button class="btn" data-i18n="btnRunNow" style="margin-top:8px;background:#fff;color:#000;border:1.5px solid #000" onclick="runMonitorNow()">▶️ 立即执行一次</button>
</div>
<div class="result" id="monresult"></div><div class="log" id="monlog"></div></div></div>
<script>
const i18n={
  zh:{title:'X 内容工厂',subtitle:'输入链接 → 自动抓取 → 配图下载',tabBatch:'📋 批量抓取',tabMedia:'🎬 媒体搬运',tabMonitor:'📡 监控',lblUrl:'🔗 X 博主链接',phUrl:'https://x.com/博主用户名',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:'不知道 token 是什么？→ <a href="/get-token" target="_blank" style="color:#1d9bf0;font-weight:700">点这里获取</a>',phToken:'粘贴 auth_token',howTo:'📖 怎么获取？',howToDetail:'1. 打开 x.com 并登录<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. 找到 auth_token → 双击 Value 复制',lblCount:'数量',btnRun:'🚀 开始抓取',note:'仅用于访问公开帖子，不会存储',mediaTitle:'🎬 媒体搬运',mediaDesc:'输入单条或多条帖子链接，提取文案、图片/视频、优质评论',phMediaUrl:'https://x.com/用户名/status/帖子ID',btnMedia:'🎬 开始搬运',btnGetToken:'🔐 获取Token',btnPaste:'📋 粘贴',alertToken:'登录后按 F12 → Application → Cookies → x.com → 找到 auth_token → 双击复制',dlMedia:'📦 同时下载帖子附件（图片/视频）',modeSingle:'单条',modeBatch:'批量 (最多40条·自动分波)',phBurls:'每行一个链接，最多40条，例如：\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 支持同时处理多个帖子，自动并发下载',feishuTitle:'🗂️ 飞书表格设置（可选，默认传到原表格）',feishuDesc:'粘贴飞书多维表格链接，点「加载子表」后选择要传入的数据表。留空则使用默认表格。',btnLoadTables:'📋 加载子表',monTitle:'📡 博主监控',monDesc:'输入博主列表（每行一个用户名），自动监控新帖并存档',phMon:'每行一个用户名，如：\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'监控频率：',freq1:'每小时',freq3:'每3小时',freq6:'每6小时',freq12:'每12小时',freq24:'每天',btnSaveMon:'💾 保存监控',btnRunNow:'▶️ 立即执行一次',fillLinkToken:'请填写链接和 auth_token',fillPostToken:'请填写帖子链接和 auth_token',fillListToken:'请填写博主列表和 auth_token',fillToken:'请填写 auth_token',atLeastOne:'请至少输入一个链接',max40:'单次最多处理40条',serverErr:'服务器返回异常，请稍后重试',serverErr2:'服务器返回异常',scraping:'⏳ 抓取中...',extracting:'⏳ 搬运中...',runningState:'⏳ 执行中...',batchProcessing:'⏳ 批量处理中 ({n}条)...',startLog:'开始...',startExtractLog:'开始搬运...',doneScrape:'完成: {a} 条帖, {b} 张图',doneExtract:'完成: {n} 张图',withVideo:' + 视频',checkingToken:'🔑 正在检查 Token 有效性...',tokenInvalid:'❌ Token 已失效或无法验证，请重新获取 auth_token 后再试！',tokenValid:'✅ Token 有效，开始抓取',tokenCheckFail:'⚠️ Token 检查失败({n})，仍继续尝试抓取...',reasonLogin:'跳转到登录页',reasonNoContent:'未加载到内容',splitInfo:'📦 共 {a} 条，自动分 {b} 波处理（每波{n}条）...',waveStart:'🚀 第 {a}/{b} 波开始（{n}条）...',waveProcessing:'⏳ 处理中 (第{a}/{b}波)...',waveNetErr:'⚠️ 第 {n} 波网络异常，该波跳过',waveRetErr:'⚠️ 第 {n} 波返回错误',waveDone:'✅ 第 {a}/{b} 波完成: {n} 成功',retryStart:'🔁 对 {n} 条失败链接发起二次重试...',retryBtn:'🔁 重试失败项 ({n}条)...',retryDone:'🔁 重试完成，挽回 {n} 条',allDone:'🎉 全部完成: {a} 成功, {b} 失败',batchDoneTitle:'✅ 批量搬运完成',successLbl:'成功',failLbl:'失败',sendFeishuBtn:'📤 批量发送到飞书 ({n}条)',extractResults:'📋 提取结果',failListTitle:'❌ 失败列表',noResults:'没有可发送的结果',sending:'⏳ 正在发送 ({n})...',netError:'网络异常',retryNetError:'重试网络异常',unknownError:'未知错误',sendDone:'批量发送完成！',failDetailTitle:'失败详情：',moreFailed:'... 还有 {n} 个失败',saveDone:'已保存 {a} 个博主监控（每{b}分钟检查）',monDone:'监控完成：{n} 个博主有新内容',saveMonBtn:'💾 保存监控',imgsLbl:'张图片',doneTitle:'✅ 完成',creatorLbl:'博主',qPostLbl:'提问帖',cardPngLbl:'配图PNG',viewMaterial:'🔗 查看素材',pureCard:'🎨 纯卡片',cnTransLbl:'🇨🇳 中文翻译：',origTextLbl:'📝 原文：',pasteFeishuFirst:'⚠️ 请先粘贴飞书多维表格链接',loadingTables:'⏳ 正在加载子表...',noTables:'⚠️ 该表格下没有找到子表',willSendTo:'✅ 将发送到子表：{n}',tablesLoaded:'✅ 已加载 {a} 个子表（当前：{n}）',loadFail:'❌ 加载失败'},
  en:{title:'X Content Factory',subtitle:'Paste link → Auto scrape → Download cards',tabBatch:'📋 Batch Scrape',tabMedia:'🎬 Media Extract',tabMonitor:'📡 Monitor',lblUrl:'🔗 X Profile URL',phUrl:'https://x.com/username',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:"Don't know what a token is? → <a href='/get-token-en' target='_blank' style='color:#1d9bf0;font-weight:700'>Get it here</a>",phToken:'Paste auth_token',howTo:'📖 How to get it?',howToDetail:'1. Open x.com and log in<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. Find auth_token → double-click Value to copy',lblCount:'Count',btnRun:'🚀 Start Scraping',note:'Only accesses public posts. Nothing is stored.',mediaTitle:'🎬 Media Extract',mediaDesc:'Paste one or more post URLs to extract text, images/video, and top comments',phMediaUrl:'https://x.com/username/status/postID',btnMedia:'🎬 Start Extracting',btnGetToken:'🔐 Get Token',btnPaste:'📋 Paste',alertToken:'After logging in press F12 → Application → Cookies → x.com → find auth_token → double-click to copy',dlMedia:'📦 Also download post attachments (images/video)',modeSingle:'Single',modeBatch:'Batch (up to 40, auto-split)',phBurls:'One link per line, up to 40, e.g.:\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 Processes multiple posts, auto concurrent download',feishuTitle:'🗂️ Feishu Table Settings (optional, defaults to original)',feishuDesc:'Paste a Feishu Bitable link, click "Load Tables" to choose the target table. Leave empty to use the default.',btnLoadTables:'📋 Load Tables',monTitle:'📡 Creator Monitor',monDesc:'Enter a list of creators (one username per line) to auto-monitor and archive new posts',phMon:'One username per line, e.g.:\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'Frequency:',freq1:'Hourly',freq3:'Every 3h',freq6:'Every 6h',freq12:'Every 12h',freq24:'Daily',btnSaveMon:'💾 Save Monitor',btnRunNow:'▶️ Run Once Now',fillLinkToken:'Please enter the link and auth_token',fillPostToken:'Please enter the post link and auth_token',fillListToken:'Please enter the creator list and auth_token',fillToken:'Please enter auth_token',atLeastOne:'Please enter at least one link',max40:'Up to 40 items per batch',serverErr:'Server returned an error, please try again later',serverErr2:'Server returned an error',scraping:'⏳ Scraping...',extracting:'⏳ Transferring...',runningState:'⏳ Running...',batchProcessing:'⏳ Batch processing ({n} items)...',startLog:'Starting...',startExtractLog:'Starting transfer...',doneScrape:'Done: {a} posts, {b} images',doneExtract:'Done: {n} images',withVideo:' + video',checkingToken:'🔑 Checking token validity...',tokenInvalid:'❌ Token has expired or cannot be verified, please get a new auth_token and try again!',tokenValid:'✅ Token valid, starting scrape',tokenCheckFail:'⚠️ Token check failed ({n}), continuing to scrape anyway...',reasonLogin:'Redirected to login page',reasonNoContent:'No content loaded',splitInfo:'📦 {a} items total, auto-split into {b} waves ({n} per wave)...',waveStart:'🚀 Wave {a}/{b} starting ({n} items)...',waveProcessing:'⏳ Processing (wave {a}/{b})...',waveNetErr:'⚠️ Wave {n} network error, skipping this wave',waveRetErr:'⚠️ Wave {n} returned an error',waveDone:'✅ Wave {a}/{b} done: {n} succeeded',retryStart:'🔁 Retrying {n} failed links...',retryBtn:'🔁 Retry failed items ({n})...',retryDone:'🔁 Retry done, recovered {n} items',allDone:'🎉 All done: {a} succeeded, {b} failed',batchDoneTitle:'✅ Batch transfer complete',successLbl:'Success',failLbl:'Failed',sendFeishuBtn:'📤 Batch send to Feishu ({n})',extractResults:'📋 Extraction results',failListTitle:'❌ Failed list',noResults:'No results to send',sending:'⏳ Sending ({n})...',netError:'Network error',retryNetError:'Retry network error',unknownError:'Unknown error',sendDone:'Batch send complete!',failDetailTitle:'Failure details:',moreFailed:'... and {n} more failed',saveDone:'Saved monitoring for {a} creators (checking every {b} minutes)',monDone:'Monitoring complete: {n} creators have new content',saveMonBtn:'💾 Save monitoring',imgsLbl:'images',doneTitle:'✅ Done',creatorLbl:'Creator',qPostLbl:'Question post',cardPngLbl:'Image PNG',viewMaterial:'🔗 View material',pureCard:'🎨 Card only',cnTransLbl:'🇨🇳 Chinese translation:',origTextLbl:'📝 Original:',pasteFeishuFirst:'⚠️ Please paste a Feishu Bitable link first',loadingTables:'⏳ Loading tables...',noTables:'⚠️ No tables found in this base',willSendTo:'✅ Will send to table: {n}',tablesLoaded:'✅ Loaded {a} tables (current: {n})',loadFail:'❌ Load failed'},
  th:{title:'X โรงงานคอนเทนต์',subtitle:'วางลิงก์ → ดึงอัตโนมัติ → ดาวน์โหลดการ์ด',tabBatch:'📋 ดึงหลายรายการ',tabMedia:'🎬 ดึงสื่อ',tabMonitor:'📡 ติดตาม',lblUrl:'🔗 ลิงก์โปรไฟล์ X',phUrl:'https://x.com/ชื่อผู้ใช้',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:'ไม่รู้ว่า token คืออะไร? → <a href="/get-token-en" target="_blank" style="color:#1d9bf0;font-weight:700">รับที่นี่</a>',phToken:'วาง auth_token',howTo:'📖 รับยังไง?',howToDetail:'1. เปิด x.com และเข้าสู่ระบบ<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. หา auth_token → ดับเบิลคลิกเพื่อคัดลอก',lblCount:'จำนวน',btnRun:'🚀 เริ่มดึง',note:'เข้าถึงเฉพาะโพสต์สาธารณะ ไม่มีการจัดเก็บ',mediaTitle:'🎬 ดึงสื่อ',mediaDesc:'วางลิงก์โพสต์เพื่อดึงข้อความ รูปภาพ/วิดีโอ และคอมเมนต์เด่น',phMediaUrl:'https://x.com/ชื่อผู้ใช้/status/รหัสโพสต์',btnMedia:'🎬 เริ่มดึงสื่อ',btnGetToken:'🔐 รับ Token',btnPaste:'📋 วาง',alertToken:'หลังเข้าสู่ระบบกด F12 → Application → Cookies → x.com → หา auth_token → ดับเบิลคลิกเพื่อคัดลอก',dlMedia:'📦 ดาวน์โหลดไฟล์แนบของโพสต์ด้วย (รูป/วิดีโอ)',modeSingle:'รายการเดียว',modeBatch:'หลายรายการ (สูงสุด 40)',phBurls:'ลิงก์ละหนึ่งบรรทัด สูงสุด 40 เช่น:\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 ประมวลผลหลายโพสต์พร้อมกัน ดาวน์โหลดอัตโนมัติ',feishuTitle:'🗂️ ตั้งค่าตาราง Feishu (ไม่บังคับ)',feishuDesc:'วางลิงก์ Feishu Bitable แล้วคลิก "โหลดตาราง" เพื่อเลือกตารางเป้าหมาย เว้นว่างเพื่อใช้ค่าเริ่มต้น',btnLoadTables:'📋 โหลดตาราง',monTitle:'📡 ติดตามครีเอเตอร์',monDesc:'ใส่รายชื่อครีเอเตอร์ (บรรทัดละหนึ่งชื่อ) เพื่อติดตามและเก็บโพสต์ใหม่อัตโนมัติ',phMon:'ชื่อผู้ใช้บรรทัดละหนึ่งชื่อ เช่น:\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'ความถี่:',freq1:'ทุกชั่วโมง',freq3:'ทุก 3 ชม.',freq6:'ทุก 6 ชม.',freq12:'ทุก 12 ชม.',freq24:'ทุกวัน',btnSaveMon:'💾 บันทึกการติดตาม',btnRunNow:'▶️ รันทันที',fillLinkToken:'กรุณากรอกลิงก์และ auth_token',fillPostToken:'กรุณากรอกลิงก์โพสต์และ auth_token',fillListToken:'กรุณากรอกรายชื่อครีเอเตอร์และ auth_token',fillToken:'กรุณากรอก auth_token',atLeastOne:'กรุณาใส่ลิงก์อย่างน้อยหนึ่งลิงก์',max40:'ประมวลผลได้สูงสุด 40 รายการต่อครั้ง',serverErr:'เซิร์ฟเวอร์ตอบกลับผิดปกติ กรุณาลองใหม่ภายหลัง',serverErr2:'เซิร์ฟเวอร์ตอบกลับผิดปกติ',scraping:'⏳ กำลังดึงข้อมูล...',extracting:'⏳ กำลังย้ายข้อมูล...',runningState:'⏳ กำลังดำเนินการ...',batchProcessing:'⏳ กำลังประมวลผลเป็นชุด ({n} รายการ)...',startLog:'เริ่มต้น...',startExtractLog:'เริ่มย้ายข้อมูล...',doneScrape:'เสร็จสิ้น: {a} โพสต์, {b} รูป',doneExtract:'เสร็จสิ้น: {n} รูป',withVideo:' + วิดีโอ',checkingToken:'🔑 กำลังตรวจสอบความถูกต้องของ Token...',tokenInvalid:'❌ Token หมดอายุหรือไม่สามารถยืนยันได้ กรุณารับ auth_token ใหม่แล้วลองอีกครั้ง!',tokenValid:'✅ Token ใช้ได้ เริ่มดึงข้อมูล',tokenCheckFail:'⚠️ ตรวจสอบ Token ล้มเหลว ({n}) แต่ยังคงพยายามดึงข้อมูลต่อ...',reasonLogin:'เปลี่ยนเส้นทางไปหน้าเข้าสู่ระบบ',reasonNoContent:'ไม่มีเนื้อหาโหลดขึ้นมา',splitInfo:'📦 ทั้งหมด {a} รายการ แบ่งอัตโนมัติเป็น {b} รอบ (รอบละ {n} รายการ)...',waveStart:'🚀 รอบที่ {a}/{b} เริ่มต้น ({n} รายการ)...',waveProcessing:'⏳ กำลังประมวลผล (รอบที่ {a}/{b})...',waveNetErr:'⚠️ รอบที่ {n} เครือข่ายผิดปกติ ข้ามรอบนี้',waveRetErr:'⚠️ รอบที่ {n} ส่งคืนข้อผิดพลาด',waveDone:'✅ รอบที่ {a}/{b} เสร็จสิ้น: สำเร็จ {n} รายการ',retryStart:'🔁 กำลังลองใหม่กับลิงก์ที่ล้มเหลว {n} รายการ...',retryBtn:'🔁 ลองใหม่รายการที่ล้มเหลว ({n} รายการ)...',retryDone:'🔁 ลองใหม่เสร็จสิ้น กู้คืนได้ {n} รายการ',allDone:'🎉 เสร็จทั้งหมด: สำเร็จ {a}, ล้มเหลว {b}',batchDoneTitle:'✅ ย้ายข้อมูลเป็นชุดเสร็จสิ้น',successLbl:'สำเร็จ',failLbl:'ล้มเหลว',sendFeishuBtn:'📤 ส่งไปยัง Feishu เป็นชุด ({n} รายการ)',extractResults:'📋 ผลการดึงข้อมูล',failListTitle:'❌ รายการที่ล้มเหลว',noResults:'ไม่มีผลลัพธ์ให้ส่ง',sending:'⏳ กำลังส่ง ({n})...',netError:'เครือข่ายผิดปกติ',retryNetError:'เครือข่ายผิดปกติขณะลองใหม่',unknownError:'ข้อผิดพลาดที่ไม่รู้จัก',sendDone:'ส่งเป็นชุดเสร็จสิ้น!',failDetailTitle:'รายละเอียดความล้มเหลว:',moreFailed:'... และอีก {n} รายการที่ล้มเหลว',saveDone:'บันทึกการติดตาม {a} ครีเอเตอร์แล้ว (ตรวจสอบทุก {b} นาที)',monDone:'ติดตามเสร็จสิ้น: {n} ครีเอเตอร์มีเนื้อหาใหม่',saveMonBtn:'💾 บันทึกการติดตาม',imgsLbl:'รูป',doneTitle:'✅ เสร็จสิ้น',creatorLbl:'ครีเอเตอร์',qPostLbl:'โพสต์คำถาม',cardPngLbl:'รูปภาพ PNG',viewMaterial:'🔗 ดูวัสดุ',pureCard:'🎨 การ์ดล้วน',cnTransLbl:'🇨🇳 คำแปลภาษาจีน:',origTextLbl:'📝 ต้นฉบับ:',pasteFeishuFirst:'⚠️ กรุณาวางลิงก์ Feishu Bitable ก่อน',loadingTables:'⏳ กำลังโหลดตาราง...',noTables:'⚠️ ไม่พบตารางย่อยในฐานนี้',willSendTo:'✅ จะส่งไปยังตาราง: {n}',tablesLoaded:'✅ โหลด {a} ตารางแล้ว (ปัจจุบัน: {n})',loadFail:'❌ โหลดล้มเหลว'},
  vi:{title:'X Xưởng Nội Dung',subtitle:'Dán link → Tự động thu thập → Tải thẻ',tabBatch:'📋 Thu thập hàng loạt',tabMedia:'🎬 Trích xuất media',tabMonitor:'📡 Theo dõi',lblUrl:'🔗 Link hồ sơ X',phUrl:'https://x.com/tên_người_dùng',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:'Không biết token là gì? → <a href="/get-token-en" target="_blank" style="color:#1d9bf0;font-weight:700">Lấy tại đây</a>',phToken:'Dán auth_token',howTo:'📖 Cách lấy?',howToDetail:'1. Mở x.com và đăng nhập<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. Tìm auth_token → nhấp đúp để sao chép',lblCount:'Số lượng',btnRun:'🚀 Bắt đầu thu thập',note:'Chỉ truy cập bài đăng công khai, không lưu trữ',mediaTitle:'🎬 Trích xuất media',mediaDesc:'Dán một hoặc nhiều link bài đăng để trích xuất nội dung, ảnh/video và bình luận nổi bật',phMediaUrl:'https://x.com/tên/status/ID',btnMedia:'🎬 Bắt đầu trích xuất',btnGetToken:'🔐 Lấy Token',btnPaste:'📋 Dán',alertToken:'Sau khi đăng nhập nhấn F12 → Application → Cookies → x.com → tìm auth_token → nhấp đúp để sao chép',dlMedia:'📦 Tải cả tệp đính kèm (ảnh/video)',modeSingle:'Đơn',modeBatch:'Hàng loạt (tối đa 40)',phBurls:'Mỗi dòng một link, tối đa 40, ví dụ:\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 Xử lý nhiều bài cùng lúc, tải đồng thời',feishuTitle:'🗂️ Cài đặt bảng Feishu (tùy chọn)',feishuDesc:'Dán link Feishu Bitable, nhấn "Tải bảng" để chọn bảng đích. Để trống dùng mặc định.',btnLoadTables:'📋 Tải bảng',monTitle:'📡 Theo dõi nhà sáng tạo',monDesc:'Nhập danh sách nhà sáng tạo (mỗi dòng một tên) để tự động theo dõi và lưu bài mới',phMon:'Mỗi dòng một tên, ví dụ:\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'Tần suất:',freq1:'Mỗi giờ',freq3:'Mỗi 3 giờ',freq6:'Mỗi 6 giờ',freq12:'Mỗi 12 giờ',freq24:'Hằng ngày',btnSaveMon:'💾 Lưu theo dõi',btnRunNow:'▶️ Chạy ngay',fillLinkToken:'Vui lòng nhập liên kết và auth_token',fillPostToken:'Vui lòng nhập liên kết bài đăng và auth_token',fillListToken:'Vui lòng nhập danh sách người sáng tạo và auth_token',fillToken:'Vui lòng nhập auth_token',atLeastOne:'Vui lòng nhập ít nhất một liên kết',max40:'Tối đa 40 mục mỗi lần',serverErr:'Máy chủ trả về lỗi, vui lòng thử lại sau',serverErr2:'Máy chủ trả về lỗi',scraping:'⏳ Đang thu thập...',extracting:'⏳ Đang chuyển...',runningState:'⏳ Đang thực hiện...',batchProcessing:'⏳ Đang xử lý hàng loạt ({n} mục)...',startLog:'Bắt đầu...',startExtractLog:'Bắt đầu chuyển...',doneScrape:'Hoàn tất: {a} bài đăng, {b} ảnh',doneExtract:'Hoàn tất: {n} ảnh',withVideo:' + video',checkingToken:'🔑 Đang kiểm tra tính hợp lệ của Token...',tokenInvalid:'❌ Token đã hết hạn hoặc không thể xác minh, vui lòng lấy auth_token mới rồi thử lại!',tokenValid:'✅ Token hợp lệ, bắt đầu thu thập',tokenCheckFail:'⚠️ Kiểm tra Token thất bại ({n}), vẫn tiếp tục thử thu thập...',reasonLogin:'Chuyển hướng đến trang đăng nhập',reasonNoContent:'Không tải được nội dung',splitInfo:'📦 Tổng {a} mục, tự động chia thành {b} đợt ({n} mục mỗi đợt)...',waveStart:'🚀 Đợt {a}/{b} bắt đầu ({n} mục)...',waveProcessing:'⏳ Đang xử lý (đợt {a}/{b})...',waveNetErr:'⚠️ Đợt {n} lỗi mạng, bỏ qua đợt này',waveRetErr:'⚠️ Đợt {n} trả về lỗi',waveDone:'✅ Đợt {a}/{b} hoàn tất: {n} thành công',retryStart:'🔁 Đang thử lại {n} liên kết thất bại...',retryBtn:'🔁 Thử lại mục thất bại ({n})...',retryDone:'🔁 Thử lại hoàn tất, khôi phục {n} mục',allDone:'🎉 Hoàn tất tất cả: {a} thành công, {b} thất bại',batchDoneTitle:'✅ Chuyển hàng loạt hoàn tất',successLbl:'Thành công',failLbl:'Thất bại',sendFeishuBtn:'📤 Gửi hàng loạt đến Feishu ({n})',extractResults:'📋 Kết quả trích xuất',failListTitle:'❌ Danh sách thất bại',noResults:'Không có kết quả để gửi',sending:'⏳ Đang gửi ({n})...',netError:'Lỗi mạng',retryNetError:'Lỗi mạng khi thử lại',unknownError:'Lỗi không xác định',sendDone:'Gửi hàng loạt hoàn tất!',failDetailTitle:'Chi tiết lỗi:',moreFailed:'... và {n} lỗi nữa',saveDone:'Đã lưu giám sát {a} người sáng tạo (kiểm tra mỗi {b} phút)',monDone:'Giám sát hoàn tất: {n} người sáng tạo có nội dung mới',saveMonBtn:'💾 Lưu giám sát',imgsLbl:'ảnh',doneTitle:'✅ Hoàn tất',creatorLbl:'Người sáng tạo',qPostLbl:'Bài đăng câu hỏi',cardPngLbl:'Ảnh PNG',viewMaterial:'🔗 Xem tư liệu',pureCard:'🎨 Chỉ thẻ',cnTransLbl:'🇨🇳 Bản dịch tiếng Trung:',origTextLbl:'📝 Bản gốc:',pasteFeishuFirst:'⚠️ Vui lòng dán liên kết Feishu Bitable trước',loadingTables:'⏳ Đang tải bảng...',noTables:'⚠️ Không tìm thấy bảng nào',willSendTo:'✅ Sẽ gửi đến bảng: {n}',tablesLoaded:'✅ Đã tải {a} bảng (hiện tại: {n})',loadFail:'❌ Tải thất bại'},
  id:{title:'X Pabrik Konten',subtitle:'Tempel link → Ambil otomatis → Unduh kartu',tabBatch:'📋 Ambil massal',tabMedia:'🎬 Ekstrak media',tabMonitor:'📡 Pantau',lblUrl:'🔗 Link Profil X',phUrl:'https://x.com/namapengguna',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:'Tidak tahu apa itu token? → <a href="/get-token-en" target="_blank" style="color:#1d9bf0;font-weight:700">Dapatkan di sini</a>',phToken:'Tempel auth_token',howTo:'📖 Cara dapat?',howToDetail:'1. Buka x.com dan login<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. Cari auth_token → klik dua kali untuk menyalin',lblCount:'Jumlah',btnRun:'🚀 Mulai Ambil',note:'Hanya mengakses postingan publik, tidak disimpan',mediaTitle:'🎬 Ekstrak Media',mediaDesc:'Tempel satu atau beberapa link postingan untuk ekstrak teks, gambar/video, dan komentar teratas',phMediaUrl:'https://x.com/nama/status/ID',btnMedia:'🎬 Mulai Ekstrak',btnGetToken:'🔐 Dapatkan Token',btnPaste:'📋 Tempel',alertToken:'Setelah login tekan F12 → Application → Cookies → x.com → cari auth_token → klik dua kali untuk menyalin',dlMedia:'📦 Unduh juga lampiran postingan (gambar/video)',modeSingle:'Tunggal',modeBatch:'Massal (maks 40)',phBurls:'Satu link per baris, maks 40, contoh:\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 Memproses banyak postingan sekaligus, unduh bersamaan',feishuTitle:'🗂️ Pengaturan Tabel Feishu (opsional)',feishuDesc:'Tempel link Feishu Bitable, klik "Muat Tabel" untuk pilih tabel tujuan. Kosongkan untuk default.',btnLoadTables:'📋 Muat Tabel',monTitle:'📡 Pantau Kreator',monDesc:'Masukkan daftar kreator (satu nama per baris) untuk memantau dan mengarsipkan postingan baru otomatis',phMon:'Satu nama per baris, contoh:\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'Frekuensi:',freq1:'Tiap jam',freq3:'Tiap 3 jam',freq6:'Tiap 6 jam',freq12:'Tiap 12 jam',freq24:'Harian',btnSaveMon:'💾 Simpan Pantau',btnRunNow:'▶️ Jalankan Sekarang',fillLinkToken:'Harap isi tautan dan auth_token',fillPostToken:'Harap isi tautan postingan dan auth_token',fillListToken:'Harap isi daftar kreator dan auth_token',fillToken:'Harap isi auth_token',atLeastOne:'Harap masukkan setidaknya satu tautan',max40:'Maksimal 40 item per proses',serverErr:'Server mengembalikan kesalahan, silakan coba lagi nanti',serverErr2:'Server mengembalikan kesalahan',scraping:'⏳ Mengambil...',extracting:'⏳ Memindahkan...',runningState:'⏳ Menjalankan...',batchProcessing:'⏳ Memproses secara massal ({n} item)...',startLog:'Memulai...',startExtractLog:'Mulai memindahkan...',doneScrape:'Selesai: {a} postingan, {b} gambar',doneExtract:'Selesai: {n} gambar',withVideo:' + video',checkingToken:'🔑 Memeriksa validitas Token...',tokenInvalid:'❌ Token telah kedaluwarsa atau tidak dapat diverifikasi, harap dapatkan auth_token baru lalu coba lagi!',tokenValid:'✅ Token valid, mulai mengambil',tokenCheckFail:'⚠️ Pemeriksaan Token gagal ({n}), tetap mencoba mengambil...',reasonLogin:'Dialihkan ke halaman masuk',reasonNoContent:'Tidak ada konten yang dimuat',splitInfo:'📦 Total {a} item, otomatis dibagi menjadi {b} gelombang ({n} per gelombang)...',waveStart:'🚀 Gelombang {a}/{b} dimulai ({n} item)...',waveProcessing:'⏳ Memproses (gelombang {a}/{b})...',waveNetErr:'⚠️ Gelombang {n} kesalahan jaringan, melewati gelombang ini',waveRetErr:'⚠️ Gelombang {n} mengembalikan kesalahan',waveDone:'✅ Gelombang {a}/{b} selesai: {n} berhasil',retryStart:'🔁 Mencoba ulang {n} tautan yang gagal...',retryBtn:'🔁 Coba ulang item gagal ({n})...',retryDone:'🔁 Coba ulang selesai, memulihkan {n} item',allDone:'🎉 Semua selesai: {a} berhasil, {b} gagal',batchDoneTitle:'✅ Transfer massal selesai',successLbl:'Berhasil',failLbl:'Gagal',sendFeishuBtn:'📤 Kirim massal ke Feishu ({n})',extractResults:'📋 Hasil ekstraksi',failListTitle:'❌ Daftar gagal',noResults:'Tidak ada hasil untuk dikirim',sending:'⏳ Mengirim ({n})...',netError:'Kesalahan jaringan',retryNetError:'Kesalahan jaringan saat coba ulang',unknownError:'Kesalahan tidak diketahui',sendDone:'Pengiriman massal selesai!',failDetailTitle:'Detail kegagalan:',moreFailed:'... dan {n} lagi yang gagal',saveDone:'Menyimpan pemantauan {a} kreator (memeriksa setiap {b} menit)',monDone:'Pemantauan selesai: {n} kreator memiliki konten baru',saveMonBtn:'💾 Simpan pemantauan',imgsLbl:'gambar',doneTitle:'✅ Selesai',creatorLbl:'Kreator',qPostLbl:'Postingan pertanyaan',cardPngLbl:'Gambar PNG',viewMaterial:'🔗 Lihat materi',pureCard:'🎨 Kartu saja',cnTransLbl:'🇨🇳 Terjemahan China:',origTextLbl:'📝 Teks asli:',pasteFeishuFirst:'⚠️ Harap tempel tautan Feishu Bitable dulu',loadingTables:'⏳ Memuat tabel...',noTables:'⚠️ Tidak ada tabel ditemukan',willSendTo:'✅ Akan dikirim ke tabel: {n}',tablesLoaded:'✅ Memuat {a} tabel (saat ini: {n})',loadFail:'❌ Gagal memuat'},
  tr:{title:'X İçerik Fabrikası',subtitle:'Link yapıştır → Otomatik çek → Kart indir',tabBatch:'📋 Toplu çekme',tabMedia:'🎬 Medya çıkar',tabMonitor:'📡 İzle',lblUrl:'🔗 X Profil Linki',phUrl:'https://x.com/kullanıcıadı',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:'Token nedir bilmiyor musunuz? → <a href="/get-token-en" target="_blank" style="color:#1d9bf0;font-weight:700">Buradan alın</a>',phToken:'auth_token yapıştır',howTo:'📖 Nasıl alınır?',howToDetail:'1. x.com açın ve giriş yapın<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. auth_token bulun → çift tıklayıp kopyalayın',lblCount:'Adet',btnRun:'🚀 Çekmeye Başla',note:'Yalnızca herkese açık gönderilere erişir, saklanmaz',mediaTitle:'🎬 Medya Çıkar',mediaDesc:'Metin, görsel/video ve en iyi yorumları çıkarmak için bir veya daha fazla gönderi linki yapıştırın',phMediaUrl:'https://x.com/kullanıcı/status/ID',btnMedia:'🎬 Çıkarmaya Başla',btnGetToken:'🔐 Token Al',btnPaste:'📋 Yapıştır',alertToken:'Giriş yaptıktan sonra F12 → Application → Cookies → x.com → auth_token bulun → çift tıklayıp kopyalayın',dlMedia:'📦 Gönderi eklerini de indir (görsel/video)',modeSingle:'Tekli',modeBatch:'Toplu (en fazla 40)',phBurls:'Her satıra bir link, en fazla 40, örn:\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 Birden fazla gönderiyi aynı anda işler, eşzamanlı indirir',feishuTitle:'🗂️ Feishu Tablo Ayarları (isteğe bağlı)',feishuDesc:'Feishu Bitable linkini yapıştırın, hedef tabloyu seçmek için "Tabloları Yükle"ye tıklayın. Boş bırakırsanız varsayılan kullanılır.',btnLoadTables:'📋 Tabloları Yükle',monTitle:'📡 İçerik Üreticisi İzle',monDesc:'Yeni gönderileri otomatik izlemek ve arşivlemek için üretici listesi girin (her satıra bir kullanıcı adı)',phMon:'Her satıra bir kullanıcı adı, örn:\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'Sıklık:',freq1:'Saatlik',freq3:'3 saatte bir',freq6:'6 saatte bir',freq12:'12 saatte bir',freq24:'Günlük',btnSaveMon:'💾 İzlemeyi Kaydet',btnRunNow:'▶️ Şimdi Çalıştır',fillLinkToken:'Lütfen bağlantıyı ve auth_token\\'ı girin',fillPostToken:'Lütfen gönderi bağlantısını ve auth_token\\'ı girin',fillListToken:'Lütfen içerik üreticisi listesini ve auth_token\\'ı girin',fillToken:'Lütfen auth_token\\'ı girin',atLeastOne:'Lütfen en az bir bağlantı girin',max40:'Tek seferde en fazla 40 öğe',serverErr:'Sunucu hata döndürdü, lütfen daha sonra tekrar deneyin',serverErr2:'Sunucu hata döndürdü',scraping:'⏳ Çekiliyor...',extracting:'⏳ Aktarılıyor...',runningState:'⏳ Çalışıyor...',batchProcessing:'⏳ Toplu işleniyor ({n} öğe)...',startLog:'Başlıyor...',startExtractLog:'Aktarım başlıyor...',doneScrape:'Tamamlandı: {a} gönderi, {b} görsel',doneExtract:'Tamamlandı: {n} görsel',withVideo:' + video',checkingToken:'🔑 Token geçerliliği kontrol ediliyor...',tokenInvalid:'❌ Token süresi doldu veya doğrulanamıyor, lütfen yeni bir auth_token alıp tekrar deneyin!',tokenValid:'✅ Token geçerli, çekme başlıyor',tokenCheckFail:'⚠️ Token kontrolü başarısız ({n}), yine de çekmeye devam ediliyor...',reasonLogin:'Giriş sayfasına yönlendirildi',reasonNoContent:'İçerik yüklenemedi',splitInfo:'📦 Toplam {a} öğe, otomatik olarak {b} dalgaya bölündü (dalga başına {n})...',waveStart:'🚀 Dalga {a}/{b} başlıyor ({n} öğe)...',waveProcessing:'⏳ İşleniyor (dalga {a}/{b})...',waveNetErr:'⚠️ Dalga {n} ağ hatası, bu dalga atlanıyor',waveRetErr:'⚠️ Dalga {n} hata döndürdü',waveDone:'✅ Dalga {a}/{b} tamamlandı: {n} başarılı',retryStart:'🔁 Başarısız olan {n} bağlantı yeniden deneniyor...',retryBtn:'🔁 Başarısız öğeleri yeniden dene ({n})...',retryDone:'🔁 Yeniden deneme tamamlandı, {n} öğe kurtarıldı',allDone:'🎉 Tümü tamamlandı: {a} başarılı, {b} başarısız',batchDoneTitle:'✅ Toplu aktarım tamamlandı',successLbl:'Başarılı',failLbl:'Başarısız',sendFeishuBtn:'📤 Feishu\\'ya toplu gönder ({n})',extractResults:'📋 Çıkarma sonuçları',failListTitle:'❌ Başarısız listesi',noResults:'Gönderilecek sonuç yok',sending:'⏳ Gönderiliyor ({n})...',netError:'Ağ hatası',retryNetError:'Yeniden deneme ağ hatası',unknownError:'Bilinmeyen hata',sendDone:'Toplu gönderim tamamlandı!',failDetailTitle:'Hata ayrıntıları:',moreFailed:'... ve {n} tane daha başarısız',saveDone:'{a} içerik üreticisi için izleme kaydedildi (her {b} dakikada kontrol)',monDone:'İzleme tamamlandı: {n} içerik üreticisinde yeni içerik var',saveMonBtn:'💾 İzlemeyi kaydet',imgsLbl:'görsel',doneTitle:'✅ Tamamlandı',creatorLbl:'İçerik üreticisi',qPostLbl:'Soru gönderisi',cardPngLbl:'Görsel PNG',viewMaterial:'🔗 Materyali görüntüle',pureCard:'🎨 Yalnızca kart',cnTransLbl:'🇨🇳 Çince çeviri:',origTextLbl:'📝 Orijinal:',pasteFeishuFirst:'⚠️ Lütfen önce bir Feishu Bitable bağlantısı yapıştırın',loadingTables:'⏳ Tablolar yükleniyor...',noTables:'⚠️ Bu tabanda tablo bulunamadı',willSendTo:'✅ Şu tabloya gönderilecek: {n}',tablesLoaded:'✅ {a} tablo yüklendi (geçerli: {n})',loadFail:'❌ Yükleme başarısız'},
  ar:{title:'X مصنع المحتوى',subtitle:'الصق الرابط ← جلب تلقائي ← تنزيل البطاقات',tabBatch:'📋 جلب جماعي',tabMedia:'🎬 استخراج الوسائط',tabMonitor:'📡 المراقبة',lblUrl:'🔗 رابط ملف X',phUrl:'https://x.com/اسم_المستخدم',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:'لا تعرف ما هو التوكن؟ ← <a href="/get-token-en" target="_blank" style="color:#1d9bf0;font-weight:700">احصل عليه هنا</a>',phToken:'الصق auth_token',howTo:'📖 كيف أحصل عليه؟',howToDetail:'1. افتح x.com وسجّل الدخول<br>2. ⌘+Option+I ← Application ← Cookies ← x.com<br>3. ابحث عن auth_token ← انقر مزدوجًا للنسخ',lblCount:'العدد',btnRun:'🚀 ابدأ الجلب',note:'يصل فقط إلى المنشورات العامة، لا يتم التخزين',mediaTitle:'🎬 استخراج الوسائط',mediaDesc:'الصق رابط منشور أو أكثر لاستخراج النص والصور/الفيديو وأفضل التعليقات',phMediaUrl:'https://x.com/المستخدم/status/المعرّف',btnMedia:'🎬 ابدأ الاستخراج',btnGetToken:'🔐 الحصول على التوكن',btnPaste:'📋 لصق',alertToken:'بعد تسجيل الدخول اضغط F12 ← Application ← Cookies ← x.com ← ابحث عن auth_token ← انقر مزدوجًا للنسخ',dlMedia:'📦 تنزيل مرفقات المنشور أيضًا (صور/فيديو)',modeSingle:'فردي',modeBatch:'جماعي (حتى 40)',phBurls:'رابط واحد لكل سطر، حتى 40، مثال:\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 يعالج عدة منشورات معًا، تنزيل متزامن',feishuTitle:'🗂️ إعدادات جدول Feishu (اختياري)',feishuDesc:'الصق رابط Feishu Bitable، انقر "تحميل الجداول" لاختيار الجدول الهدف. اتركه فارغًا للافتراضي.',btnLoadTables:'📋 تحميل الجداول',monTitle:'📡 مراقبة المبدعين',monDesc:'أدخل قائمة المبدعين (اسم مستخدم لكل سطر) لمراقبة وأرشفة المنشورات الجديدة تلقائيًا',phMon:'اسم مستخدم لكل سطر، مثال:\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'التكرار:',freq1:'كل ساعة',freq3:'كل 3 ساعات',freq6:'كل 6 ساعات',freq12:'كل 12 ساعة',freq24:'يوميًا',btnSaveMon:'💾 حفظ المراقبة',btnRunNow:'▶️ تشغيل الآن',fillLinkToken:'الرجاء إدخال الرابط و auth_token',fillPostToken:'الرجاء إدخال رابط المنشور و auth_token',fillListToken:'الرجاء إدخال قائمة المنشئين و auth_token',fillToken:'الرجاء إدخال auth_token',atLeastOne:'الرجاء إدخال رابط واحد على الأقل',max40:'بحد أقصى 40 عنصرًا في المرة الواحدة',serverErr:'أعاد الخادم استجابة غير طبيعية، يرجى المحاولة لاحقًا',serverErr2:'أعاد الخادم استجابة غير طبيعية',scraping:'⏳ جارٍ الجلب...',extracting:'⏳ جارٍ النقل...',runningState:'⏳ جارٍ التنفيذ...',batchProcessing:'⏳ جارٍ المعالجة الدفعية ({n} عنصر)...',startLog:'جارٍ البدء...',startExtractLog:'جارٍ بدء النقل...',doneScrape:'اكتمل: {a} منشور، {b} صورة',doneExtract:'اكتمل: {n} صورة',withVideo:' + فيديو',checkingToken:'🔑 جارٍ التحقق من صلاحية الـ Token...',tokenInvalid:'❌ انتهت صلاحية الـ Token أو تعذّر التحقق منه، يرجى الحصول على auth_token جديد ثم المحاولة مرة أخرى!',tokenValid:'✅ الـ Token صالح، جارٍ بدء الجلب',tokenCheckFail:'⚠️ فشل فحص الـ Token ({n})، سيستمر الجلب على أي حال...',reasonLogin:'تم التحويل إلى صفحة تسجيل الدخول',reasonNoContent:'لم يتم تحميل أي محتوى',splitInfo:'📦 الإجمالي {a} عنصر، تقسيم تلقائي إلى {b} دفعات ({n} لكل دفعة)...',waveStart:'🚀 بدء الدفعة {a}/{b} ({n} عنصر)...',waveProcessing:'⏳ جارٍ المعالجة (الدفعة {a}/{b})...',waveNetErr:'⚠️ خطأ في الشبكة في الدفعة {n}، سيتم تخطي هذه الدفعة',waveRetErr:'⚠️ أعادت الدفعة {n} خطأً',waveDone:'✅ اكتملت الدفعة {a}/{b}: {n} ناجح',retryStart:'🔁 جارٍ إعادة محاولة {n} رابط فاشل...',retryBtn:'🔁 إعادة محاولة العناصر الفاشلة ({n})...',retryDone:'🔁 اكتملت إعادة المحاولة، تم استرجاع {n} عنصر',allDone:'🎉 اكتمل كل شيء: {a} ناجح، {b} فاشل',batchDoneTitle:'✅ اكتمل النقل الدفعي',successLbl:'ناجح',failLbl:'فاشل',sendFeishuBtn:'📤 إرسال دفعي إلى Feishu ({n})',extractResults:'📋 نتائج الاستخراج',failListTitle:'❌ قائمة الإخفاقات',noResults:'لا توجد نتائج لإرسالها',sending:'⏳ جارٍ الإرسال ({n})...',netError:'خطأ في الشبكة',retryNetError:'خطأ في الشبكة أثناء إعادة المحاولة',unknownError:'خطأ غير معروف',sendDone:'اكتمل الإرسال الدفعي!',failDetailTitle:'تفاصيل الإخفاق:',moreFailed:'... و{n} إخفاق آخر',saveDone:'تم حفظ مراقبة {a} منشئ (الفحص كل {b} دقيقة)',monDone:'اكتملت المراقبة: {n} منشئ لديهم محتوى جديد',saveMonBtn:'💾 حفظ المراقبة',imgsLbl:'صورة',doneTitle:'✅ اكتمل',creatorLbl:'المنشئ',qPostLbl:'منشور سؤال',cardPngLbl:'صورة PNG',viewMaterial:'🔗 عرض المادة',pureCard:'🎨 البطاقة فقط',cnTransLbl:'🇨🇳 الترجمة الصينية:',origTextLbl:'📝 النص الأصلي:',pasteFeishuFirst:'⚠️ الرجاء لصق رابط Feishu Bitable أولاً',loadingTables:'⏳ جارٍ تحميل الجداول...',noTables:'⚠️ لم يتم العثور على جداول',willSendTo:'✅ سيتم الإرسال إلى الجدول: {n}',tablesLoaded:'✅ تم تحميل {a} جدول (الحالي: {n})',loadFail:'❌ فشل التحميل'},
  fil:{title:'X Content Factory',subtitle:'I-paste ang link → Auto-scrape → I-download ang cards',tabBatch:'📋 Batch Scrape',tabMedia:'🎬 Media Extract',tabMonitor:'📡 Monitor',lblUrl:'🔗 X Profile URL',phUrl:'https://x.com/username',lblToken:'🔐 Auth Token',lblToken2:'🔐 Auth Token',lblToken3:'🔐 Auth Token',lblTokenDesc:'Hindi alam kung ano ang token? → <a href="/get-token-en" target="_blank" style="color:#1d9bf0;font-weight:700">Kunin dito</a>',phToken:'I-paste ang auth_token',howTo:'📖 Paano makuha?',howToDetail:'1. Buksan ang x.com at mag-login<br>2. ⌘+Option+I → Application → Cookies → x.com<br>3. Hanapin ang auth_token → i-double-click para kopyahin',lblCount:'Bilang',btnRun:'🚀 Simulan ang Scrape',note:'Pampublikong post lang ang ina-access, walang itinatago',mediaTitle:'🎬 Media Extract',mediaDesc:'I-paste ang isa o higit pang post link para kunin ang teksto, larawan/video, at top comments',phMediaUrl:'https://x.com/username/status/postID',btnMedia:'🎬 Simulan ang Extract',btnGetToken:'🔐 Kunin ang Token',btnPaste:'📋 I-paste',alertToken:'Pagkatapos mag-login pindutin ang F12 → Application → Cookies → x.com → hanapin ang auth_token → i-double-click para kopyahin',dlMedia:'📦 I-download din ang attachments ng post (larawan/video)',modeSingle:'Iisa',modeBatch:'Batch (hanggang 40)',phBurls:'Isang link kada linya, hanggang 40, hal:\\nhttps://x.com/user1/status/123\\nhttps://x.com/user2/status/456',batchHint:'💡 Nagpo-proseso ng maraming post nang sabay, auto-download',feishuTitle:'🗂️ Feishu Table Settings (opsyonal)',feishuDesc:'I-paste ang Feishu Bitable link, i-click ang "Load Tables" para piliin ang target na table. Iwang blangko para sa default.',btnLoadTables:'📋 Load Tables',monTitle:'📡 Creator Monitor',monDesc:'Maglagay ng listahan ng creators (isang username kada linya) para awtomatikong i-monitor at i-archive ang bagong posts',phMon:'Isang username kada linya, hal:\\nm4ilboq\\nwtffrio\\npastloverwarm_',monFreq:'Dalas:',freq1:'Oras-oras',freq3:'Kada 3 oras',freq6:'Kada 6 oras',freq12:'Kada 12 oras',freq24:'Araw-araw',btnSaveMon:'💾 I-save ang Monitor',btnRunNow:'▶️ Patakbuhin Ngayon',fillLinkToken:'Pakipunan ang link at auth_token',fillPostToken:'Pakipunan ang link ng post at auth_token',fillListToken:'Pakipunan ang listahan ng creator at auth_token',fillToken:'Pakipunan ang auth_token',atLeastOne:'Maglagay ng kahit isang link',max40:'Hanggang 40 item kada proseso',serverErr:'May error ang server, pakisubukan muli mamaya',serverErr2:'May error ang server',scraping:'⏳ Kinukuha...',extracting:'⏳ Inililipat...',runningState:'⏳ Isinasagawa...',batchProcessing:'⏳ Batch processing ({n} item)...',startLog:'Sinisimulan...',startExtractLog:'Sinisimulan ang paglilipat...',doneScrape:'Tapos na: {a} post, {b} larawan',doneExtract:'Tapos na: {n} larawan',withVideo:' + video',checkingToken:'🔑 Sinusuri ang bisa ng Token...',tokenInvalid:'❌ Expired na o hindi ma-verify ang Token, kumuha ng bagong auth_token at subukan muli!',tokenValid:'✅ Valid ang Token, sinisimulan ang pagkuha',tokenCheckFail:'⚠️ Nabigo ang pagsusuri ng Token ({n}), ituloy pa rin ang pagkuha...',reasonLogin:'Na-redirect sa login page',reasonNoContent:'Walang na-load na content',splitInfo:'📦 {a} item lahat, awtomatikong hinati sa {b} alon ({n} kada alon)...',waveStart:'🚀 Alon {a}/{b} sinimulan ({n} item)...',waveProcessing:'⏳ Pinoproseso (alon {a}/{b})...',waveNetErr:'⚠️ Network error sa alon {n}, nilaktawan ang alon na ito',waveRetErr:'⚠️ May error na ibinalik ang alon {n}',waveDone:'✅ Tapos na ang alon {a}/{b}: {n} matagumpay',retryStart:'🔁 Sinusubukang muli ang {n} failed na link...',retryBtn:'🔁 Subukang muli ang failed na item ({n})...',retryDone:'🔁 Tapos na ang retry, nabawi ang {n} item',allDone:'🎉 Tapos na lahat: {a} matagumpay, {b} nabigo',batchDoneTitle:'✅ Tapos na ang batch transfer',successLbl:'Matagumpay',failLbl:'Nabigo',sendFeishuBtn:'📤 Batch send sa Feishu ({n})',extractResults:'📋 Mga resulta ng extraction',failListTitle:'❌ Listahan ng nabigo',noResults:'Walang resultang maipapadala',sending:'⏳ Ipinapadala ({n})...',netError:'Network error',retryNetError:'Network error sa retry',unknownError:'Hindi kilalang error',sendDone:'Tapos na ang batch send!',failDetailTitle:'Detalye ng pagkabigo:',moreFailed:'... at {n} pang nabigo',saveDone:'Na-save ang pagmamanman sa {a} creator (sinusuri kada {b} minuto)',monDone:'Tapos na ang pagmamanman: {n} creator ang may bagong content',saveMonBtn:'💾 I-save ang pagmamanman',imgsLbl:'larawan',doneTitle:'✅ Tapos na',creatorLbl:'Creator',qPostLbl:'Question post',cardPngLbl:'Larawang PNG',viewMaterial:'🔗 Tingnan ang materyal',pureCard:'🎨 Card lang',cnTransLbl:'🇨🇳 Pagsasaling Chinese:',origTextLbl:'📝 Orihinal:',pasteFeishuFirst:'⚠️ Mag-paste muna ng Feishu Bitable link',loadingTables:'⏳ Niloload ang mga table...',noTables:'⚠️ Walang nahanap na table',willSendTo:'✅ Ipapadala sa table: {n}',tablesLoaded:'✅ Na-load ang {a} table (kasalukuyan: {n})',loadFail:'❌ Nabigo ang pag-load'}
};
let curLang='zh';
const RTL_LANGS=['ar'];
function setLang(lang){
  curLang=lang;
  const t=i18n[curLang]||i18n.zh;
  document.querySelectorAll('[data-i18n]').forEach(el=>{const k=el.getAttribute('data-i18n');if(t[k]!=null)el.innerHTML=t[k];});
  document.querySelectorAll('[data-ph]').forEach(el=>{const k=el.getAttribute('data-ph');if(t[k]!=null)el.placeholder=t[k];});
  // 阿拉伯语 RTL 排版
  document.documentElement.dir = RTL_LANGS.includes(lang) ? 'rtl' : 'ltr';
  try{localStorage.setItem('xcf_lang',lang);}catch(e){}
  const sel=document.getElementById('langSel'); if(sel)sel.value=lang;
}
// 兼容旧调用
function toggleLang(){setLang(curLang==='zh'?'en':'zh');}
// 动态文本翻译辅助：T('key',{n:5}) → 当前语言文本，替换 {n}/{a}/{b} 占位符
function T(key, vars){
  const d=(i18n[curLang]&&i18n[curLang][key]!=null)?i18n[curLang][key]:(i18n.en[key]!=null?i18n.en[key]:(i18n.zh[key]!=null?i18n.zh[key]:key));
  let s=d;
  if(vars)for(const k in vars)s=s.split('{'+k+'}').join(vars[k]);
  return s;
}
// 启动时恢复上次选择的语言
(function(){try{const saved=localStorage.getItem('xcf_lang');if(saved&&i18n[saved])setLang(saved);}catch(e){}})();
const L=document.getElementById('log'),R=document.getElementById('result'),B=document.getElementById('goBtn');
function A(m,c=''){L.classList.add('show');const d=document.createElement('div');d.className='ln'+(c?' '+c:'');d.textContent='['+new Date().toLocaleTimeString()+'] '+m;L.appendChild(d);L.scrollTop=L.scrollHeight}
function fmt(n){return n>=10000?Math.round(n/10000)+'万':n>=1000?Math.round(n/1000)+'k':n}
function renderAnalysis(a){
  if(!a)return '';
  const tags=a.topTags.map(x=>'<span class="an-tag">'+x.t+'<span>'+x.n+'</span></span>').join('');
  const qs=a.topQ.map(x=>'<span class="an-qw">'+x.w+' ×'+x.c+'</span>').join('');
  const best=a.bestPost?'<div class="an-best">🏆 最热帖子：'+a.bestPost.q+'<div class="bv">👁 '+fmt(a.bestPost.views)+' 次浏览</div></div>':'';
  return '<div class="analysis"><h4>📊 博主内容风格分析</h4>'+
    '<div class="an-row">'+
    '<div class="an-stat"><div class="v">'+fmt(a.avgViews)+'</div><div class="k">均次浏览</div></div>'+
    '<div class="an-stat"><div class="v">'+a.avgReposts+'</div><div class="k">均次转发</div></div>'+
    '<div class="an-stat"><div class="v">'+a.avgLikes+'</div><div class="k">均次点赞</div></div>'+
    '</div>'+
    '<div style="font-size:11px;color:#999;margin-bottom:6px">话题分布</div><div class="an-tags">'+tags+'</div>'+
    '<div style="font-size:11px;color:#999;margin-bottom:6px">高频提问词</div><div class="an-qrow">'+qs+'</div>'+
    '<div class="an-tone">🎨 内容调性：<strong>'+a.tone+'</strong></div>'+
    best+'</div>';
}
async function run(){
  const u=document.getElementById('url').value.trim(),t=document.getElementById('token').value.trim(),n=document.getElementById('count').value;
  const downloadMedia=document.getElementById('downloadMedia').checked;
  if(!u||!t)return alert(T('fillLinkToken'));
  B.disabled=true;B.textContent=T('scraping');R.classList.remove('show');L.innerHTML='';A(T('startLog'),'info');
  try{
    const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:u,token:t,count:parseInt(n),downloadMedia})});
    let d;
    try{d=await r.json()}catch(e){A(T('serverErr'),'err');B.disabled=false;B.textContent=T('btnRun');return}
    if(d.error){A(d.error,'err');B.disabled=false;B.textContent=T('btnRun');return}
    A(T('doneScrape',{a:d.questions,b:d.images}),'ok');
    R.innerHTML='<h3>'+T('doneTitle')+'</h3><div class="stats"><div class="st"><div class="n">@'+d.handle+'</div><div class="l">'+T('creatorLbl')+'</div></div><div class="st"><div class="n">'+d.questions+'</div><div class="l">'+T('qPostLbl')+'</div></div><div class="st"><div class="n">'+d.images+'</div><div class="l">'+T('cardPngLbl')+'</div></div></div><div class="btns"><a href="/output/'+d.handle+'/preview.html" target="_blank">'+T('viewMaterial')+'</a><a class="png" href="/output/'+d.handle+'/cards.html" target="_blank">'+T('pureCard')+'</a></div>'+renderAnalysis(d.analysis);
    R.classList.add('show');
  }catch(e){A(e.message,'err')}
  B.disabled=false;B.textContent=T('btnRun');
}
function showTab(t){
  document.getElementById('tab-batch').style.display=t==='batch'?'block':'none';
  document.getElementById('tab-media').style.display=t==='media'?'block':'none';
  document.getElementById('tab-monitor').style.display=t==='monitor'?'block':'none';
  // 更新按钮样式
  const batchBtn=document.getElementById('tabBatchBtn');
  const mediaBtn=document.getElementById('tabMediaBtn');
  const monitorBtn=document.getElementById('tabMonitorBtn');
  if(batchBtn){
    batchBtn.style.background=t==='batch'?'#000':'#fff';
    batchBtn.style.color=t==='batch'?'#fff':'#000';
    batchBtn.style.border=t==='batch'?'none':'1.5px solid #000';
  }
  if(mediaBtn){
    mediaBtn.style.background=t==='media'?'#000':'#fff';
    mediaBtn.style.color=t==='media'?'#fff':'#000';
    mediaBtn.style.border=t==='media'?'none':'1.5px solid #000';
  }
  if(monitorBtn){
    monitorBtn.style.background=t==='monitor'?'#000':'#fff';
    monitorBtn.style.color=t==='monitor'?'#fff':'#000';
    monitorBtn.style.border=t==='monitor'?'none':'1.5px solid #000';
  }
}
async function saveMonitor(){
  const list=document.getElementById('monList').value.trim(),token=document.getElementById('monToken').value.trim(),freq=document.getElementById('monFreq').value;
  if(!list||!token)return alert(T('fillListToken'));
  const handles=list.split('\\n').map(x=>x.trim().replace('@','')).filter(Boolean);
  const r=await fetch('/api/monitor',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({handles,token,freq:parseInt(freq)})});
  const d=await r.json();
  const MR=document.getElementById('monresult');
  MR.innerHTML='<h3>'+(d.error?'❌ '+d.error:'✅ '+T('saveDone',{a:d.count,b:freq}))+'</h3>';
  MR.classList.add('show');
}
async function runMonitorNow(){
  const token=document.getElementById('monToken').value.trim();
  if(!token)return alert(T('fillToken'));
  const MB=document.getElementById('monBtn'),MR=document.getElementById('monresult');
  MB.disabled=true;MB.textContent=T('runningState');
  const r=await fetch('/api/monitor/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
  const d=await r.json();
  MR.innerHTML='<h3>'+(d.error?'❌ '+d.error:'✅ '+T('monDone',{n:d.updated}))+'</h3>';
  MR.classList.add('show');MB.disabled=false;MB.textContent=T('btnSaveMon');
}
async function runMedia(){
  const u=document.getElementById('murl').value.trim(),t=document.getElementById('mtoken').value.trim();
  const MB=document.getElementById('mBtn'),ML=document.getElementById('mlog'),MR=document.getElementById('mresult');
  if(!u||!t)return alert(T('fillPostToken'));
  MB.disabled=true;MB.textContent=T('extracting');MR.classList.remove('show');ML.innerHTML='';
  ML.classList.add('show');
  function MA(m,c=''){const d=document.createElement('div');d.className='ln'+(c?' '+c:'');d.textContent='['+new Date().toLocaleTimeString()+'] '+m;ML.appendChild(d);ML.scrollTop=ML.scrollHeight}
  MA(T('startExtractLog'),'info');
  try{
    const r=await fetch('/api/media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:u,token:t})});
    let d;
    try{d=await r.json()}catch(e){MA(T('serverErr2'),'err');MB.disabled=false;MB.textContent=T('btnMedia');return}
    if(d.error){MA(d.error,'err');MB.disabled=false;MB.textContent=T('btnMedia');return}
    MA(T('doneExtract',{n:d.images})+(d.video?T('withVideo'):''),'ok');
    let html='<h3>'+T('batchDoneTitle')+'</h3>';
    if(d.cnText && d.cnText !== d.text){
      html+='<div style="background:#e8f5e9;border-radius:8px;padding:12px;margin:10px 0;font-size:13px;line-height:1.6;max-height:400px;overflow-y:auto"><strong>'+T('cnTransLbl')+'</strong><br>'+d.cnText+'</div>';
    }
    html+='<div style="background:#f9f9f9;border-radius:8px;padding:12px;margin:10px 0;font-size:13px;line-height:1.6;max-height:400px;overflow-y:auto"><strong>'+T('origTextLbl')+'</strong><br>'+d.text+'</div>';
    
    // 图片预览
    if(d.images>0&&d.imagePaths){
      html+='<h4 style="margin:16px 0 8px 0;font-size:15px">📸 图片 ('+d.images+')</h4>';
      html+='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">';
      d.imagePaths.forEach((p,i)=>{
        const url='/output/_media/'+d.handle+'_'+d.tweetId+'/'+p;
        const ext=p.split('.').pop();
        html+='<div style="position:relative;border:1px solid #ddd;border-radius:6px;overflow:hidden;background:#fff">';
        html+='<img src="'+url+'" style="width:100%;height:auto;display:block" loading="lazy">';
        html+='<button onclick="downloadFile(&quot;'+url+'&quot;,'+(i+1)+',&quot;'+ext+'&quot;)" style="position:absolute;bottom:6px;right:6px;padding:5px 10px;background:rgba(0,0,0,0.75);color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:11px;font-weight:700">⬇️ 下载</button>';
        html+='</div>';
      });
      html+='</div>';
    }
    
    // 视频预览
    if(d.video&&d.videoPath){
      html+='<h4 style="margin:16px 0 8px 0;font-size:15px">🎬 视频</h4>';
      const vurl='/output/_media/'+d.handle+'_'+d.tweetId+'/'+d.videoPath;
      const ext=d.videoPath.split('.').pop();
      html+='<div style="position:relative;border:1px solid #ddd;border-radius:6px;overflow:hidden;background:#000;max-width:500px">';
      html+='<video src="'+vurl+'" controls style="width:100%;display:block"></video>';
      html+='<button onclick="downloadFile(&quot;'+vurl+'&quot;,1,&quot;'+ext+'&quot;)" style="position:absolute;bottom:12px;right:12px;padding:6px 14px;background:rgba(0,0,0,0.8);color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:12px;font-weight:700">⬇️ 下载视频</button>';
      html+='</div>';
    }
    
    // 表格记录
    html+='<h4 style="margin:20px 0 10px 0;font-size:15px">📋 表格记录（可直接复制）</h4>';
    html+='<table id="recordTable" style="width:100%;border-collapse:collapse;font-size:12px;background:#fff;border:1px solid #ddd"><thead><tr style="background:#f5f5f5">';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">X原文链接</th>';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">帖子类别</th>';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">中文翻译正文</th>';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">原文</th>';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">中文Tag</th>';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">原文Tag</th>';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">媒体内容</th>';
    html+='<th style="border:1px solid #ddd;padding:8px;text-align:left">媒体类型</th>';
    html+='</tr></thead><tbody><tr>';
    html+='<td style="border:1px solid #ddd;padding:8px"><a href="'+d.postUrl+'" target="_blank" style="color:#1d9bf0">'+d.postUrl+'</a></td>';
    html+='<td style="border:1px solid #ddd;padding:8px">'+d.category+'</td>';
    html+='<td style="border:1px solid #ddd;padding:8px">'+d.cnText+'</td>';
    html+='<td style="border:1px solid #ddd;padding:8px">'+d.text.substring(0,100)+(d.text.length>100?'...':'')+'</td>';
    html+='<td style="border:1px solid #ddd;padding:8px">'+d.cnTags+'</td>';
    html+='<td style="border:1px solid #ddd;padding:8px">'+d.origTags+'</td>';
    html+='<td style="border:1px solid #ddd;padding:8px">'+d.images+' 张图片'+(d.video?' + 1 视频':'')+'</td>';
    html+='<td style="border:1px solid #ddd;padding:8px">'+d.mediaType+'</td>';
    html+='</tr></tbody></table>';
    html+='<div style="display:flex;gap:10px;margin-top:10px">';
    html+='<button onclick="copyTableToClipboard()" style="padding:8px 16px;background:#00ba7c;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px">📋 复制表格</button>';
    html+='<button onclick="sendToFeishu(&quot;'+u+'&quot;,&quot;'+t+'&quot;)" id="feishuBtn" style="padding:8px 16px;background:#1d9bf0;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px">📤 发送到飞书</button>';
    html+='</div>';
    
    MR.innerHTML=html;MR.classList.add('show');
  }catch(e){MA(e.message,'err')}
  MB.disabled=false;MB.textContent='🎬 开始搬运';
}
async function pasteToken(inputId,btn){
  try{
    const text=await navigator.clipboard.readText();
    if(text&&text.length>10){document.getElementById(inputId).value=text;btn.textContent='✅';btn.style.background='#00ba7c';setTimeout(()=>{btn.textContent=T('btnPaste');btn.style.background='#333'},2000)}
    else{alert('剪贴板中没有检测到 token，请先在 X 页面复制 auth_token')}
  }catch(e){alert('读取剪贴板失败（需要 HTTPS），请手动粘贴: '+e.message)}
}
let downloadCounter=0;
function downloadFile(url,index,ext){
  const today=new Date().toISOString().slice(0,10).replace(/-/g,'');
  downloadCounter++;
  const filename=today+'_'+String(downloadCounter).padStart(2,'0')+'.'+ext;
  const a=document.createElement('a');
  a.href=url;
  a.download=filename;
  a.click();
}
function copyTableToClipboard(){
  const table=document.getElementById('recordTable');
  if(!table)return alert('表格未找到');
  const range=document.createRange();
  range.selectNode(table);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  try{
    document.execCommand('copy');
    alert('✅ 表格已复制到剪贴板，直接粘贴到 Excel/Sheets 即可');
  }catch(e){
    alert('复制失败: '+e.message);
  }
  window.getSelection().removeAllRanges();
}
// 发送到飞书
async function sendToFeishu(postUrl,token){
  const btn=document.getElementById('feishuBtn');
  if(!btn)return;
  btn.disabled=true;
  btn.textContent='⏳ 正在发送...';
  try{
    const res=await fetch('/api/send-to-feishu',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({postUrl,token})
    });
    const data=await res.json();
    if(data.success){
      alert('[成功] 已发送到飞书多维表格！记录ID: '+data.record_id);
      btn.textContent='✅ 已发送';
      btn.style.background='#00ba7c';
    }else{
      alert('[失败] 发送失败: '+(data.error||'未知错误'));
      btn.disabled=false;
      btn.textContent='📤 发送到飞书';
    }
  }catch(e){
    alert('[异常] 发送异常: '+e.message);
    btn.disabled=false;
    btn.textContent='📤 发送到飞书';
  }
}
// 直接绑定Tab按钮事件（页面加载完成后执行）
setTimeout(function(){
  const batchBtn=document.getElementById('tabBatchBtn');
  const mediaBtn=document.getElementById('tabMediaBtn');
  const monitorBtn=document.getElementById('tabMonitorBtn');
  if(batchBtn)batchBtn.addEventListener('click',()=>showTab('batch'));
  if(mediaBtn)mediaBtn.addEventListener('click',()=>showTab('media'));
  if(monitorBtn)monitorBtn.addEventListener('click',()=>showTab('monitor'));
},0);
</script>
<script src="/batch-media.js"></script>
<script>
// 修改runMedia函数支持批量模式
const originalRunMedia = runMedia;
runMedia = async function() {
  if (window.currentMediaMode && window.currentMediaMode() === 'batch') {
    return window.runBatchMedia();
  }
  return originalRunMedia();
};
</script>
</body></html>`;

// ============================================================
// 浏览器连接池（性能优化）
// ============================================================
let browserInstance = null;
let browserUseCount = 0; // 浏览器使用次数计数器
let browserLastUsed = Date.now();
const BROWSER_TIMEOUT = 5 * 60 * 1000; // 5分钟不用就关闭

async function getBrowser() {
  const now = Date.now();
  
  // 如果浏览器存在且未超时
  if (browserInstance && (now - browserLastUsed) < BROWSER_TIMEOUT) {
    try {
      // 测试浏览器是否还活着
      await browserInstance.version();
      
      // 批量处理时，每5次操作强制重启浏览器（新实例不易被X限流，实测全新实例成功率最高）
      if (browserUseCount >= 5) {
        console.log('🔄 浏览器已使用5次，重启以刷新状态（防限流）');
        try {
          await browserInstance.close();
        } catch (e) {}
        browserInstance = null;
        browserUseCount = 0;
      } else {
        browserLastUsed = now;
        browserUseCount++;
        console.log(`♻️  复用现有浏览器实例 (使用次数: ${browserUseCount})`);
        return browserInstance;
      }
    } catch (e) {
      console.log('⚠️  浏览器实例失效，重新创建');
      browserInstance = null;
      browserUseCount = 0;
    }
  }
  
  // 创建新浏览器实例
  console.log('🚀 启动新浏览器实例...');
  browserInstance = await puppeteer.launch(chromeOpts({
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-dev-shm-usage',
      '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
    ]
  }));
  browserLastUsed = now;
  browserUseCount = 0;
  
  // 5分钟后自动关闭
  setTimeout(async () => {
    if (browserInstance && (Date.now() - browserLastUsed) >= BROWSER_TIMEOUT) {
      console.log('⏰ 浏览器空闲超时，自动关闭');
      try {
        await browserInstance.close();
      } catch (e) {}
      browserInstance = null;
      browserUseCount = 0;
    }
  }, BROWSER_TIMEOUT);
  
  return browserInstance;
}

// ① Token健康自检：用一条稳定帖子探活，判断token是否有效
async function checkTokenHealth(token){
  let p;
  try {
    const b = await getBrowser();
    p = await b.newPage();
    await p.setViewport({width:1280,height:900});
    await p.setCookie(
      { name:'auth_token', value:token, domain:'.x.com', path:'/', secure:true, httpOnly:false },
      { name:'auth_token', value:token, domain:'.twitter.com', path:'/', secure:true, httpOnly:false }
    );
    // 用单条稳定帖子探活（比/home时间线更轻、更不易被限流误判）
    await p.goto('https://x.com/Twitter/status/1445078208190291973', {waitUntil:'domcontentloaded', timeout:45000});
    // 轮询等待，最多8秒
    let probe = { isLogin:false, hasTweet:false, title:'' };
    for(let i=0;i<8;i++){
      await new Promise(r=>setTimeout(r,1000));
      probe = await p.evaluate(()=>({
        isLogin: !!document.querySelector('input[name="text"]') || /\/i\/flow\/login|\/login/.test(location.href),
        hasTweet: !!document.querySelector('article[data-testid="tweet"]') || !!document.querySelector('article'),
        title: document.title
      }));
      if(probe.hasTweet || probe.isLogin) break;
    }
    const r = probe;
    // 加载到推文 且 不是登录页 = token有效
    const valid = r.hasTweet && !r.isLogin;
    return { valid, detail: r };
  } catch (e) {
    return { valid: false, error: e.message };
  } finally {
    if (p) { try { await p.close(); } catch(e){} }
  }
}

// ============================================================
// 媒体搬运模块
// ============================================================
async function scrapePost(postUrl,token){
  const b = await getBrowser(); // 使用连接池
  const p=await b.newPage();
  try {
    await p.setViewport({width:1280,height:900});
    // ② CDP层注入cookie（不依赖document，避免SecurityError；省去首页导航更快更稳）
    await p.setCookie(
      { name:'auth_token', value:token, domain:'.x.com', path:'/', secure:true, httpOnly:false },
      { name:'auth_token', value:token, domain:'.twitter.com', path:'/', secure:true, httpOnly:false }
    );
    
    await p.goto(postUrl,{waitUntil:'domcontentloaded',timeout:60000});
    
    // 轮询等待推文加载（增强版：更多次数，智能重试）
    let tweetFound=false;
    for(let i=0;i<16;i++){ // 16次轮询（覆盖限流导致的慢加载，独立测实测可达6-10秒）
      await new Promise(r=>setTimeout(r,1000)); // 轮询间隔1秒
      
      // 检查是否加载到推文
      const checkResult = await p.evaluate(()=>{
        const tweet = document.querySelector('article[data-testid="tweet"]');
        const isLoginPage = document.querySelector('input[name="text"]'); // 登录页面
        const isLocked = document.querySelector('div[data-testid="error-detail"]'); // 账号被锁定
        return {
          found: !!tweet,
          isLoginPage: !!isLoginPage,
          isLocked: !!isLocked
        };
      });
      
      if(checkResult.found) {
        tweetFound = true;
        break;
      }
      
      // 如果是登录页面或账号被锁，直接失败
      if(checkResult.isLoginPage || checkResult.isLocked){
        console.log('   ❌ Auth Token失效或账号被锁定');
        throw new Error('Auth Token失效，请更新token');
      }
      
      // 第3次失败时，尝试滚动页面（触发懒加载）
      if(i===2){
        await p.evaluate(()=>window.scrollBy(0,500));
      }
      
      // 第6次失败时，重新加载页面
      if(i===5){
        console.log('   ⚠️  推文未加载，重新加载页面...');
        await p.reload({waitUntil:'domcontentloaded'});
        await new Promise(r=>setTimeout(r,2000)); // reload后等待2秒
      }
      // 第11次仍失败，再重载一次（限流场景二次挽回）
      if(i===10){
        console.log('   ⚠️  推文仍未加载，二次重载...');
        await p.reload({waitUntil:'domcontentloaded'});
        await new Promise(r=>setTimeout(r,2500));
      }
    }
    if(!tweetFound) throw new Error('无法加载推文，请检查链接或 token 是否有效');
    
    // 滚动触发懒加载（图片和视频）
    await p.evaluate(()=>{
      window.scrollBy(0,300);
      // 触发所有懒加载图片
      const lazyImgs = document.querySelectorAll('img[loading="lazy"]');
      lazyImgs.forEach(img => {
        img.scrollIntoView();
        img.loading = 'eager';
      });
    });
    await new Promise(r=>setTimeout(r,1500)); // 恢复1500ms，确保图片加载

    // 提取主帖内容
    const post=await p.evaluate(()=>{
      const tweet=document.querySelector('article[data-testid="tweet"]');
      if(!tweet)return null;
      const text=tweet.querySelector('[data-testid="tweetText"]')?.innerText||'';
      const time=tweet.querySelector('time')?.getAttribute('datetime')||'';
      const aria=tweet.querySelector('[role="group"]')?.getAttribute('aria-label')||'';
      
      // 图片提取（增强版：多种选择器）
      const imgSelectors = [
        'img[src*="pbs.twimg.com/media"]',
        'img[alt*="Image"]',
        'div[data-testid="tweetPhoto"] img',
        'a[href*="/photo/"] img'
      ];
      
      const imgSet = new Set();
      for (const selector of imgSelectors) {
        tweet.querySelectorAll(selector).forEach(img => {
          if (img.src && img.src.includes('pbs.twimg.com/media')) {
            let src = img.src;
            if (src.includes('name=')) {
              src = src.replace(/name=\w+/, 'name=orig');
            } else {
              src += '?name=orig';
            }
            imgSet.add(src);
          }
        });
      }
      const imgs = [...imgSet];
      // 视频检测
      const videoInTweet = !!tweet.querySelector('video');
      const videoPlayerTestId = !!tweet.querySelector('[data-testid="videoPlayer"]');
      const videoGlobal = !!document.querySelector('video');
      const videoTestIdPartial = !!tweet.querySelector('div[data-testid*="video"]');
      const videoAriaLabel = !!tweet.querySelector('[aria-label*="video" i]') || !!tweet.querySelector('[aria-label*="Video" i]');
      
      const hasVideo = videoInTweet || videoPlayerTestId || videoTestIdPartial || videoAriaLabel;
      
      const videoDebug = {
        videoInTweet,
        videoPlayerTestId,
        videoGlobal,
        videoTestIdPartial,
        videoAriaLabel,
        hasVideo,
        allTestIds: [...document.querySelectorAll('[data-testid]')].map(el => el.getAttribute('data-testid')).filter(id => id && id.toLowerCase().includes('video')).slice(0, 5)
      };
      // 用户信息
      const handle=tweet.querySelector('a[href*="/status/"]')?.closest('article')?.querySelector('a[role="link"][href^="/"]')?.getAttribute('href')?.replace('/','') ||'';
      // 附件容器自检信号：页面存在图片/视频容器但提取为空 → 说明懒加载未完成，漏抓
      const hasPhotoContainer = !!tweet.querySelector('div[data-testid="tweetPhoto"]') || !!tweet.querySelector('a[href*="/photo/"]');
      return{text,time,aria,imgs,hasVideo,handle,videoDebug,hasPhotoContainer};
    });

    // 🔍 附件自检补抓：页面有图片容器但提取到0张 → 懒加载未完成，重试提取
    if(post && post.hasPhotoContainer && post.imgs.length===0){
      console.log('⚠️  检测到图片容器但未抓到图片，触发补抓...');
      for(let retry=1; retry<=3 && post.imgs.length===0; retry++){
        // 强制加载所有懒加载图片并等待
        await p.evaluate(()=>{
          document.querySelectorAll('div[data-testid="tweetPhoto"] img, img[alt*="Image"]').forEach(img=>{
            img.scrollIntoView();
            img.loading='eager';
          });
          window.scrollBy(0, 200);
        });
        await new Promise(r=>setTimeout(r, 1200));
        // 重新提取图片
        const reImgs = await p.evaluate(()=>{
          const tweet=document.querySelector('article[data-testid="tweet"]');
          if(!tweet)return [];
          const set=new Set();
          ['img[src*="pbs.twimg.com/media"]','img[alt*="Image"]','div[data-testid="tweetPhoto"] img','a[href*="/photo/"] img'].forEach(sel=>{
            tweet.querySelectorAll(sel).forEach(img=>{
              if(img.src && img.src.includes('pbs.twimg.com/media')){
                let src=img.src;
                src = src.includes('name=') ? src.replace(/name=\w+/,'name=orig') : src+'?name=orig';
                set.add(src);
              }
            });
          });
          return [...set];
        });
        if(reImgs.length>0){
          post.imgs = reImgs;
          console.log(`✅ 补抓成功(第${retry}次)：找回 ${reImgs.length} 张图片`);
        } else {
          console.log(`   补抓第${retry}次仍为空...`);
        }
      }
      if(post.imgs.length===0) console.log('⚠️  补抓3次仍无图片，可能是受限内容或已删除');
    }

    // 优化：跳过评论抓取（媒体搬运不需要）
    return{post,comments:[]};
  } finally {
    await p.close(); // 只关闭页面，不关闭浏览器
  }
}

async function downloadMedia(postUrl,token,jobDir){
  const mediaDir=path.join(jobDir,'media');fs.existsSync(mediaDir)||fs.mkdirSync(mediaDir,{recursive:true});
  const{post}=await scrapePost(postUrl,token); // 不再抓取评论
  if(!post)throw new Error('无法读取帖子内容');
  
  // 调试：输出 post 对象和视频检测详情
  console.log('📋 Post对象:', JSON.stringify({hasVideo: post.hasVideo, imgsCount: post.imgs.length, textLength: post.text?.length}));
  if(post.videoDebug) {
    console.log('🔍 视频检测详情:', JSON.stringify(post.videoDebug));
  }

  // 优化：并发下载图片（方案2）+ 下载校验重试
  const downloadedImgs=[];
  const downloadImage=async(imgUrl,index)=>{
    const ext=imgUrl.includes('format=png')?'png':'jpg';
    const fname=`img_${String(index+1).padStart(2,'0')}.${ext}`;
    const fpath=path.join(mediaDir,fname);
    const{exec}=require('child_process');
    // 最多下载2次：防止空文件/网络抖动
    for(let attempt=1; attempt<=2; attempt++){
      try{
        await new Promise((resolve,reject)=>{
          exec(`curl -sL --max-time 30 "${imgUrl}" -o "${fpath}"`,{timeout:35000},(err)=>{
            if(err)reject(err);else resolve();
          });
        });
        // 校验：文件存在且非空（>1KB，排除错误页/空响应）
        if(fs.existsSync(fpath) && fs.statSync(fpath).size > 1024){
          downloadedImgs.push('media/'+fname);
          return;
        }
        console.log(`   ⚠️ 图${index+1}下载为空(第${attempt}次)，${attempt<2?'重试':'放弃'}...`);
      }catch(e){
        console.log(`   ⚠️ 图${index+1}下载失败(第${attempt}次): ${e.message.split('\n')[0]}`);
      }
      if(attempt<2) await new Promise(r=>setTimeout(r,800));
    }
  };
  // 最多5个并发
  const concurrency=5;
  for(let i=0;i<post.imgs.length;i+=concurrency){
    await Promise.all(post.imgs.slice(i,i+concurrency).map((url,idx)=>downloadImage(url,i+idx)));
  }
  // 下载完成校验：抓到链接数 vs 实际落盘数
  if(post.imgs.length>0 && downloadedImgs.length<post.imgs.length){
    console.log(`⚠️  图片下载不完整: ${downloadedImgs.length}/${post.imgs.length} 成功`);
  } else if(post.imgs.length>0){
    console.log(`✅ 图片全部下载: ${downloadedImgs.length}/${post.imgs.length}`);
  }

  // 下载视频（用 yt-dlp）
  let videoFile=null;
  if(post.hasVideo){
    console.log('🎬 检测到视频，开始下载...');
    try{
      const{execSync}=require('child_process');
      const cookieFile=path.join(jobDir,'.cookies.txt');
      // 生成 ct0 (csrf token) - 用前16位 auth_token
      const ct0 = token.substring(0, 16) + 'a'.repeat(16);
      fs.writeFileSync(cookieFile,`# Netscape HTTP Cookie File
.x.com\tTRUE\t/\tTRUE\t0\tauth_token\t${token}
.x.com\tTRUE\t/\tTRUE\t0\tct0\t${ct0}
`);
      // 优化：限制格式和分辨率，加速下载（方案3）
      const output = execSync(`yt-dlp --cookies "${cookieFile}" -f "best[ext=mp4][height<=720]/best[ext=mp4]/best" -o "${path.join(mediaDir,'video.mp4')}" "${postUrl}"`,{timeout:120000,encoding:'utf8'});
      console.log('yt-dlp输出:', output.substring(0, 200));
      if(fs.existsSync(path.join(mediaDir,'video.mp4'))){
        videoFile='media/video.mp4';
        console.log('✅ 视频下载成功');
      } else {
        console.log('⚠️  视频文件不存在');
      }
      try{fs.unlinkSync(cookieFile)}catch(e){}
    }catch(e){
      // yt-dlp 对无视频帖子会报 "No video" —— 属正常情况，降噪为信息级
      if(/No video|Unsupported URL|no video could be found/i.test(e.message)){
        console.log('ℹ️  该帖无可下载视频（跳过）');
      } else {
        console.error('⚠️  视频下载失败（不影响图片/文案）:', e.message.split('\n')[0]);
      }
    }
  } else {
    console.log('ℹ️  未检测到视频');
  }

  return{post,downloadedImgs,videoFile};
}

// 批量抓取时的轻量级媒体下载（不抓取评论，不翻译）
async function downloadMediaForBatch(postUrl,token,jobDir){
  const mediaDir=path.join(jobDir,'media');fs.existsSync(mediaDir)||fs.mkdirSync(mediaDir,{recursive:true});
  const{post}=await scrapePost(postUrl,token);
  if(!post)throw new Error('无法读取帖子内容');
  
  const downloadedImgs=[];
  for(let i=0;i<post.imgs.length;i++){
    const imgUrl=post.imgs[i];
    const ext=imgUrl.includes('format=png')?'png':'jpg';
    const fname=`img_${String(i+1).padStart(2,'0')}.${ext}`;
    try{
      const{execSync}=require('child_process');
      execSync(`curl -sL "${imgUrl}" -o "${path.join(mediaDir,fname)}"`,{timeout:30000});
      downloadedImgs.push('media/'+fname);
    }catch(e){/* skip */}
  }
  
  let videoFile=null;
  if(post.hasVideo){
    try{
      const{execSync}=require('child_process');
      const cookieFile=path.join(jobDir,'.cookies.txt');
      const ct0=token.substring(0,16)+'a'.repeat(16);
      fs.writeFileSync(cookieFile,`# Netscape HTTP Cookie File
.x.com\tTRUE\t/\tTRUE\t0\tauth_token\t${token}
.x.com\tTRUE\t/\tTRUE\t0\tct0\t${ct0}
`);
      execSync(`yt-dlp --cookies "${cookieFile}" -f "best[ext=mp4]/best" -o "${path.join(mediaDir,'video.mp4')}" "${postUrl}"`,{timeout:120000});
      if(fs.existsSync(path.join(mediaDir,'video.mp4')))videoFile='media/video.mp4';
      try{fs.unlinkSync(cookieFile)}catch(e){}
    }catch(e){}
  }
  
  return{downloadedImgs,videoFile};
}

// ============================================================
const server=http.createServer(async(req,res)=>{
  const u=new URL(req.url,`http://localhost:${PORT}`);
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','GET,POST');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
  if(u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(INDEX);return}
  if(u.pathname==='/get-token'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,'get-token.html')));return}
  if(u.pathname==='/get-token-en'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,'get-token-en.html')));return}
  if(u.pathname==='/batch-media.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end(fs.readFileSync(path.join(__dirname,'public','batch-media.js')));return}
  if(u.pathname==='/api/run'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const{url,token,count,downloadMedia:shouldDownload}=JSON.parse(body),m=url.match(/x\.com\/(\w+)/);
        if(!m)return res.end(JSON.stringify({error:'无效链接'}));
        const handle=m[1],jobDir=path.join(OUTPUT,handle);
        fs.existsSync(jobDir)||fs.mkdirSync(jobDir,{recursive:true});
        const data=await Promise.race([scrapeX(url,token,count||30),new Promise((_,rj)=>setTimeout(()=>rj(new Error('超时90秒')),90000))]);
        fs.writeFileSync(path.join(jobDir,'posts.json'),JSON.stringify(data.posts,null,2));
        // 应用已有翻译
        const tf=path.join(jobDir,'translations.json');
        if(fs.existsSync(tf)){const tmap=JSON.parse(fs.readFileSync(tf,'utf8'));data.posts.forEach(p=>{const q=p.q;let best='',bk='';for(const[k,v]of Object.entries(tmap)){if(q.startsWith(k.substring(0,Math.min(40,k.length)))&&k.length>bk.length){bk=k;best=v}}if(best)p.cn=best})}
        await translatePosts(data.posts);
        
        // 📦 批量下载帖子附件（如果勾选）
        if(shouldDownload){
          console.log('📦 开始批量下载帖子附件...');
          let downloaded=0,failed=0;
          for(let i=0;i<data.posts.length;i++){
            const post=data.posts[i];
            if(!post.link)continue;
            try{
              console.log(`  [${i+1}/${data.posts.length}] 下载: ${post.link}`);
              const mediaJobDir=path.join(OUTPUT,'_media',`${handle}_${post.link.split('/').pop()}`);
              fs.existsSync(mediaJobDir)||fs.mkdirSync(mediaJobDir,{recursive:true});
              const result=await downloadMediaForBatch(post.link,token,mediaJobDir);
              post.downloadedImages=result.downloadedImgs;
              post.downloadedVideo=result.videoFile;
              downloaded++;
            }catch(e){
              console.error(`  ❌ [${i+1}] 下载失败: ${e.message}`);
              failed++;
            }
          }
          console.log(`✅ 附件下载完成: ${downloaded} 成功, ${failed} 失败`);
        }
        
        // 🖼️ 搜索真实配图
        console.log('🔍 开始搜索配图...');
        data.posts = await searchImagesForPosts(data.posts, 1200); // 每张图延迟1.2秒
        // 保存翻译缓存 + 更新 posts.json
        const tmap2={};data.posts.forEach(p=>{if(p.cn&&p.cn.length>5)tmap2[p.q.substring(0,40)]=p.cn});
        fs.writeFileSync(path.join(jobDir,'translations.json'),JSON.stringify({...(fs.existsSync(tf)?JSON.parse(fs.readFileSync(tf,'utf8')):{}),...tmap2},null,2));
        fs.writeFileSync(path.join(jobDir,'posts.json'),JSON.stringify(data.posts,null,2));
        genCards(jobDir,data.posts);const imgCount=await screenshotCards(jobDir);
        genPreview(jobDir,handle,data.posts);
        const analysis=analyzeStyle(data.posts);
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({handle,questions:data.posts.length,images:imgCount,analysis}));
      }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}))}
    });return;
  }
  if(u.pathname==='/api/media'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const{url,token}=JSON.parse(body);
        if(!url||!token)return res.end(JSON.stringify({error:'需要 url 和 token'}));
        const sm=url.match(/x\.com\/(\w+)\/status\/(\d+)/);
        if(!sm)return res.end(JSON.stringify({error:'请输入单条帖子链接 (含/status/)'}));
        const handle=sm[1],tweetId=sm[2];
        const jobDir=path.join(OUTPUT,'_media',`${handle}_${tweetId}`);
        fs.existsSync(jobDir)||fs.mkdirSync(jobDir,{recursive:true});
        const result=await Promise.race([downloadMedia(url,token,jobDir),new Promise((_,rj)=>setTimeout(()=>rj(new Error('超时120秒')),120000))]);
        // 保存结果
        fs.writeFileSync(path.join(jobDir,'data.json'),JSON.stringify(result,null,2));
        
        // 翻译（同步等待，确保返回翻译结果）
        let cnText = result.post.text; // 默认原文
        if (isPureLink(result.post.text)) {
          // 纯链接内容不翻译，保持原文
          console.log('🔗 纯链接内容，跳过翻译，保持原文');
          result.post.cnText = cnText;
          fs.writeFileSync(path.join(jobDir,'data.json'),JSON.stringify(result,null,2));
        } else {
          try {
            cnText = await Promise.race([
              translateText(result.post.text),
              new Promise(resolve => setTimeout(() => resolve(result.post.text), 5000))
            ]);
            if (!cnText || cnText.length < 5) cnText = result.post.text;
            // 更新到文件
            result.post.cnText = cnText;
            fs.writeFileSync(path.join(jobDir,'data.json'),JSON.stringify(result,null,2));
          } catch(e) {
            console.error('翻译失败:', e.message);
          }
        }
        
        // 分类
        const text=result.post.text.toLowerCase();
        let category='General';
        if(text.match(/celebrity|star|famous|idol|演员|明星|นักแสดง|artis/i))category='Celebrity';
        else if(text.match(/love|relationship|boyfriend|girlfriend|couple|แฟน|ความรัก|pacar|cinta/i))category='Relationship';
        else if(text.match(/meme|funny|lol|joke|ตลก|lucu|meme/i))category='MEME';
        else if(text.match(/news|breaking|report|ข่าว|berita/i))category='News';
        else if(text.match(/food|recipe|eat|อาหาร|makanan/i))category='Food';
        else if(text.match(/travel|trip|vacation|ท่องเที่ยว|wisata/i))category='Travel';
        
        // 生成tag
        const cnTags=['#'+category];
        const origTags=result.post.text.match(/#[\w\u0E00-\u0E7F]+/g)||[];
        if(category==='Relationship')cnTags.push('#情感');
        if(category==='MEME')cnTags.push('#搞笑');
        if(category==='Food')cnTags.push('#美食');
        
        const responseData={
          handle,tweetId,
          text:result.post.text,
          cnText,
          category,
          cnTags:cnTags.join(' '),
          origTags:origTags.slice(0,5).join(' ')||'#'+category,
          cn:result.post.text?'':'',
          images:result.downloadedImgs.length,
          imagePaths:result.downloadedImgs, // 保留完整路径(含media/)
          video:!!result.videoFile,
          videoPath:result.videoFile||'', // 保留完整路径(含media/)
          mediaType:result.videoFile?'视频':'图片',
          outputDir:path.join(OUTPUT,'_media',`${handle}_${tweetId}`),
          zipUrl:`/api/zip/_media/${handle}_${tweetId}`,
          postUrl:`https://x.com/${handle}/status/${tweetId}`
        };
        
        // 异步上传到飞书（已禁用）
        // const feishuData = {
        //   content: result.post.text,  // 原文
        //   tags: origTags.slice(0,5).join(' ') || '#'+category,  // 原文标签
        //   images: result.downloadedImgs.length,
        //   mediaType: result.videoFile ? '视频' : (result.downloadedImgs.length > 0 ? '图片' : '文字'),
        //   filesCount: result.downloadedImgs.length + (result.videoFile ? 1 : 0),
        //   imagePaths: result.downloadedImgs.filter(p => p).map(p => path.join(jobDir, p)),  // 过滤空值
        //   videoPath: result.videoFile ? path.join(jobDir, result.videoFile) : undefined  // undefined而非null
        // };
        // uploadToFeishu(feishuData).then(r=>{
        //   if(r.success)console.log('✅ 已同步到飞书，记录ID:',r.record_id);
        //   else console.error('⚠️  飞书同步失败:',r.error);
        // }).catch(e=>console.error('⚠️  飞书同步异常:',e.message));
        console.log('ℹ️  飞书自动同步已禁用');
        
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify(responseData));
      }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}))}
    });return;
  }
  // 📤 发送到飞书 API
  if(u.pathname==='/api/send-to-feishu'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const{postUrl,token}=JSON.parse(body);
        if(!postUrl||!token)return res.end(JSON.stringify({error:'缺少参数'}));
        
        const m=postUrl.match(/x\.com\/(\w+)\/status\/(\d+)/);
        if(!m)return res.end(JSON.stringify({error:'无效链接'}));
        const handle=m[1],tweetId=m[2];
        const jobDir=path.join(OUTPUT,'_media',`${handle}_${tweetId}`);
        
        // 检查是否已抓取
        if(!fs.existsSync(jobDir)){
          return res.end(JSON.stringify({error:'请先提取媒体内容'}));
        }
        
        // 读取数据
        const dataPath=path.join(jobDir,'data.json');
        if(!fs.existsSync(dataPath)){
          return res.end(JSON.stringify({error:'数据文件不存在'}));
        }
        const result=JSON.parse(fs.readFileSync(dataPath,'utf8'));
        
        // 上传到飞书
        const fileList=[...result.downloadedImgs.map(p=>path.join(jobDir,p)),...(result.videoFile?[path.join(jobDir,result.videoFile)]:[])];
        
        // 确定媒体类型
        let mediaType='文字';
        if(result.videoFile){
          mediaType='视频';
        }else if(result.downloadedImgs.length>0){
          mediaType='图片';
        }
        
        console.log(`📤 准备上传到飞书: ${fileList.length} 个文件`);
        fileList.forEach(f=>console.log(`  - ${path.basename(f)}`));
        
        const feishuResult=await uploadToFeishu({
          content:result.post.text,
          tags:result.post.tags||'',
          images:result.downloadedImgs.length,
          mediaType:mediaType,
          files:fileList
        });
        
        if(feishuResult.success){
          res.writeHead(200,{'Content-Type':'application/json'});
          res.end(JSON.stringify({success:true,record_id:feishuResult.record_id}));
        }else{
          res.writeHead(400,{'Content-Type':'application/json'});
          res.end(JSON.stringify({error:feishuResult.error}));
        }
      }catch(e){
        console.error('发送到飞书失败:',e);
        res.writeHead(500,{'Content-Type':'application/json'});
        res.end(JSON.stringify({error:e.message}));
      }
    });return;
  }
  // ① Token健康自检 API
  if(u.pathname==='/api/check-token'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const{token}=JSON.parse(body);
        if(!token){
          res.writeHead(400,{'Content-Type':'application/json'});
          res.end(JSON.stringify({valid:false,error:'缺少token'}));
          return;
        }
        const result=await checkTokenHealth(token);
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify(result));
      }catch(e){
        res.writeHead(400,{'Content-Type':'application/json'});
        res.end(JSON.stringify({valid:false,error:e.message}));
      }
    });return;
  }
  // 🗂️ 列出飞书多维表格的子表 API（传 base 链接或 token）
  if(u.pathname==='/api/feishu-tables'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const{url,baseId:rawBaseId}=JSON.parse(body);
        // 优先解析链接，其次直接用传入的 baseId
        const parsed=parseFeishuUrl(url||'');
        const baseId=parsed.baseId||rawBaseId;
        if(!baseId){
          res.writeHead(400,{'Content-Type':'application/json'});
          res.end(JSON.stringify({error:'无法从链接解析出多维表格ID，请确认链接含 /base/xxx'}));
          return;
        }
        const tables=await listTables(baseId);
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify({success:true,baseId,defaultTableId:parsed.tableId||'',tables}));
      }catch(e){
        res.writeHead(400,{'Content-Type':'application/json'});
        res.end(JSON.stringify({error:e.message}));
      }
    });return;
  }
  // 批量发送到飞书 API  
  if(u.pathname==='/api/send-to-feishu-batch'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const data=JSON.parse(body);
        
        // 构建完整文件路径列表（服务器端处理）
        const fileList = [];
        
        console.log(`🔍 DEBUG - 收到的数据:`, {
          imagePaths: data.imagePaths,
          videoPath: data.videoPath,
          outputDir: data.outputDir
        });
        
        // 添加图片路径
        if (data.imagePaths && data.imagePaths.length > 0) {
          data.imagePaths.forEach(imgPath => {
            // imgPath格式: 'media/img_01.jpg'
            const fullPath = path.join(data.outputDir, imgPath);
            console.log(`🔍 检查图片: ${fullPath}, 存在: ${fs.existsSync(fullPath)}`);
            if (fs.existsSync(fullPath)) {
              fileList.push(fullPath);
            }
          });
        }
        
        // 添加视频路径
        if (data.videoPath) {
          const fullPath = path.join(data.outputDir, data.videoPath);
          console.log(`🔍 检查视频: ${fullPath}, 存在: ${fs.existsSync(fullPath)}`);
          if (fs.existsSync(fullPath)) {
            fileList.push(fullPath);
          }
        }
        
        console.log(`📤 批量发送: ${fileList.length} 个附件`);
        
        // 上传到飞书（支持自定义目标表格）
        const feishuResult=await uploadToFeishu({
          content: data.content,
          tags: data.tags,
          images: data.images,
          mediaType: data.mediaType,
          files: fileList,
          baseId: data.baseId,
          tableId: data.tableId
        });
        
        if(feishuResult.success){
          res.writeHead(200,{'Content-Type':'application/json'});
          res.end(JSON.stringify({success:true,record_id:feishuResult.record_id}));
        }else{
          res.writeHead(400,{'Content-Type':'application/json'});
          res.end(JSON.stringify({error:feishuResult.error}));
        }
      }catch(e){
        console.error('批量发送到飞书失败:',e);
        res.writeHead(500,{'Content-Type':'application/json'});
        res.end(JSON.stringify({error:e.message}));
      }
    });return;
  }
  // 批量媒体搬运 API
  if(u.pathname==='/api/batch-media'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const result=await handleBatchMedia(body,OUTPUT,downloadMedia,translateText);
        res.writeHead(result.error?400:200,{'Content-Type':'application/json'});
        res.end(JSON.stringify(result));
      }catch(e){
        console.error('批量处理异常:',e);
        res.writeHead(500,{'Content-Type':'application/json'});
        res.end(JSON.stringify({error:e.message}));
      }
    });return;
  }
  // 监控 API
  if(u.pathname==='/api/monitor'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',()=>{
      try{
        const{handles,token,freq}=JSON.parse(body);
        if(!handles||!handles.length||!token)return res.end(JSON.stringify({error:'需要 handles 和 token'}));
        const configPath=path.join(OUTPUT,'_monitor.json');
        const config={handles,token,freq:freq||60,lastRun:0};
        fs.writeFileSync(configPath,JSON.stringify(config,null,2));
        // 启动/重启定时器
        startMonitorTimer(config);
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,count:handles.length}));
      }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}))}
    });return;
  }
  if(u.pathname==='/api/monitor/run'&&req.method==='POST'){
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      try{
        const{token}=JSON.parse(body);
        const configPath=path.join(OUTPUT,'_monitor.json');
        if(!fs.existsSync(configPath))return res.end(JSON.stringify({error:'未设置监控列表'}));
        const config=JSON.parse(fs.readFileSync(configPath,'utf8'));
        const t=token||config.token;
        let updated=0;
        for(const handle of config.handles){
          try{
            const data=await scrapeX(`https://x.com/${handle}`,t,10);
            const jobDir=path.join(OUTPUT,handle);fs.existsSync(jobDir)||fs.mkdirSync(jobDir,{recursive:true});
            // 检查是否有新帖
            const oldPath=path.join(jobDir,'posts.json');
            const oldPosts=fs.existsSync(oldPath)?JSON.parse(fs.readFileSync(oldPath,'utf8')):[];
            const oldTexts=new Set(oldPosts.map(p=>p.q.substring(0,50)));
            const newPosts=data.posts.filter(p=>!oldTexts.has(p.q.substring(0,50)));
            if(newPosts.length>0){
              const allPosts=[...newPosts,...oldPosts].slice(0,50);
              await translatePosts(allPosts.filter(p=>!p.cn||p.cn.length<=20));
              fs.writeFileSync(oldPath,JSON.stringify(allPosts,null,2));
              genCards(jobDir,allPosts);await screenshotCards(jobDir);
              genPreview(jobDir,handle,allPosts);
              updated++;
            }
          }catch(e){/* skip failed handle */}
        }
        config.lastRun=Date.now();fs.writeFileSync(configPath,JSON.stringify(config,null,2));
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,updated}));
      }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}))}
    });return;
  }
  if(u.pathname==='/api/monitor'&&req.method==='GET'){
    const configPath=path.join(OUTPUT,'_monitor.json');
    if(fs.existsSync(configPath)){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(fs.readFileSync(configPath))}
    else{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({handles:[],freq:60}))}
    return;
  }
  if(u.pathname.startsWith('/output/')){const f=path.join(OUTPUT,u.pathname.replace('/output/',''));if(fs.existsSync(f)){if(fs.statSync(f).isDirectory()){const files=fs.readdirSync(f).map(x=>`<li><a href="${u.pathname}${u.pathname.endsWith('/')?'':'/'}${x}">${x}</a></li>`).join('');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Files</title></head><body><h2>📁 ${u.pathname}</h2><ul>${files}</ul></body></html>`)}else{const m={'html':'text/html; charset=utf-8','png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','json':'application/json; charset=utf-8','mp4':'video/mp4','webm':'video/webm'};res.writeHead(200,{'Content-Type':m[path.extname(f).slice(1)]||'application/octet-stream'});fs.createReadStream(f).pipe(res)}}else{res.writeHead(404);res.end()}return}
  if(u.pathname==='/health'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({status:'ok',time:new Date().toISOString()}));return}
  if(u.pathname.startsWith('/api/zip/')){const h=u.pathname.split('/')[3],jd=path.join(OUTPUT,h);if(!fs.existsSync(jd)){res.writeHead(404);res.end();return}const{execSync}=require('child_process'),zp=path.join(OUTPUT,h+'.zip');try{try{fs.unlinkSync(zp)}catch(e){}execSync(`cd "${OUTPUT}" && zip -rq "${h}.zip" "${h}" -x "*.js"`,{stdio:'ignore',timeout:30000});const stat=fs.statSync(zp);res.writeHead(200,{'Content-Type':'application/zip','Content-Length':stat.size,'Content-Disposition':`attachment; filename="${h}.zip"`});const stream=fs.createReadStream(zp);stream.pipe(res);stream.on('end',()=>{try{fs.unlinkSync(zp)}catch(e){}})}catch(e){res.writeHead(500);res.end('ZIP failed: '+e.message)}return}
  if(u.pathname.startsWith('/api/download/')){const f=path.join(OUTPUT,u.pathname.replace('/api/download/',''));if(fs.existsSync(f)){res.writeHead(200,{'Content-Type':'image/png','Content-Disposition':`attachment; filename="${path.basename(f)}"`});fs.createReadStream(f).pipe(res)}else{res.writeHead(404);res.end()}return}
  res.writeHead(404);res.end();
});

// 定时监控
let monitorInterval=null;
function startMonitorTimer(config){
  if(monitorInterval)clearInterval(monitorInterval);
  const ms=(config.freq||60)*60*1000;
  monitorInterval=setInterval(async()=>{
    try{
      const configPath=path.join(OUTPUT,'_monitor.json');
      if(!fs.existsSync(configPath))return;
      const cfg=JSON.parse(fs.readFileSync(configPath,'utf8'));
      for(const handle of cfg.handles){
        try{
          const data=await scrapeX(`https://x.com/${handle}`,cfg.token,10);
          const jobDir=path.join(OUTPUT,handle);fs.existsSync(jobDir)||fs.mkdirSync(jobDir,{recursive:true});
          const oldPath=path.join(jobDir,'posts.json');
          const oldPosts=fs.existsSync(oldPath)?JSON.parse(fs.readFileSync(oldPath,'utf8')):[];
          const oldTexts=new Set(oldPosts.map(p=>p.q.substring(0,50)));
          const newPosts=data.posts.filter(p=>!oldTexts.has(p.q.substring(0,50)));
          if(newPosts.length>0){
            const allPosts=[...newPosts,...oldPosts].slice(0,50);
            await translatePosts(allPosts.filter(p=>!p.cn||p.cn.length<=20));
            fs.writeFileSync(oldPath,JSON.stringify(allPosts,null,2));
            genCards(jobDir,allPosts);await screenshotCards(jobDir);
            genPreview(jobDir,handle,allPosts);
            console.log(`📡 ${handle}: +${newPosts.length} 条新帖`);
          }
        }catch(e){}
      }
      cfg.lastRun=Date.now();fs.writeFileSync(configPath,JSON.stringify(cfg,null,2));
    }catch(e){}
  },ms);
  console.log(`📡 监控已启动: ${config.handles.length} 个博主, 每${config.freq}分钟检查`);
}
// 启动时恢复已有监控
const monConfigPath=path.join(OUTPUT,'_monitor.json');
if(fs.existsSync(monConfigPath)){try{startMonitorTimer(JSON.parse(fs.readFileSync(monConfigPath,'utf8')))}catch(e){}}

server.listen(PORT,async()=>{console.log(`\n🏭 X内容工厂 → http://localhost:${PORT}\n`);try{const b=await puppeteer.launch(chromeOpts({args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage']}));await b.close();console.log('✅ Puppeteer 就绪\n')}catch(e){console.log('⚠️ Puppeteer 预热失败(将在请求时重试):',e.message,'\n')}});
