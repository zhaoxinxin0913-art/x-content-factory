const puppeteer = require('puppeteer');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const PROXY = 'http://127.0.0.1:7890';
const NOW = Date.now(), CUTOFF = NOW - 24 * 3600 * 1000;
const INTERACT_SIGNALS = /มั้ย|ไหม|อะไร|ไหน|ยังไง|ใคร|ทำไม|คิดว่า|ชอบ|แนะนำ|เคย|หรือ|บ้าง|เมื่อไหร่|กี่|ม้าย|ป้ะ|\?/;

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH, headless: true,
    args: ['--no-sandbox','--disable-setuid-sandbox','--disable-blink-features=AutomationControlled',`--proxy-server=${PROXY}`,'--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36']
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate((t,c)=>{document.cookie=`auth_token=${t}; domain=.x.com; path=/; secure`;document.cookie=`ct0=${c}; domain=.x.com; path=/; secure`;}, AUTH_TOKEN, CT0);
    await new Promise(r=>setTimeout(r,1200));
    await page.goto('https://x.com/m4ilboq', { waitUntil: 'domcontentloaded', timeout: 60000 });
    try { await page.waitForSelector('[data-testid="tweet"]', { timeout: 30000 }); } catch(e){}
    await new Promise(r=>setTimeout(r,3000));

    const seen = new Map();
    for (let s=0; s<20; s++) {
      const batch = await page.evaluate(()=>{
        const out=[];
        document.querySelectorAll('[data-testid="tweet"]').forEach(a=>{
          const text=a.querySelector('[data-testid="tweetText"]')?.innerText||'';
          const dt=a.querySelector('time')?.getAttribute('datetime')||'';
          const href=a.querySelector('a[href*="/status/"]')?.getAttribute('href')||'';
          if(!text||!dt)return;
          out.push({k:dt+text.substring(0,40),dt,text:text.trim().replace(/\n+/g,' '),href});
        });
        return out;
      });
      let added=0;
      for(const x of batch){ if(!seen.has(x.k)){ seen.set(x.k,x); added++; } }
      const oldEnough = [...seen.values()].some(x => new Date(x.dt).getTime() < CUTOFF - 24*3600*1000);
      if(oldEnough && s>3) break;
      await page.evaluate(()=>window.scrollBy(0,3500));
      await new Promise(r=>setTimeout(r,900));
    }

    const in24 = [...seen.values()].filter(x => new Date(x.dt).getTime() >= CUTOFF).sort((a,b)=>new Date(b.dt)-new Date(a.dt));
    console.log('=== FULL last-24h posts (' + in24.length + ') ===');
    for (const x of in24) {
      const isQ = x.text.length >= 15 && INTERACT_SIGNALS.test(x.text);
      console.log('\n' + (isQ ? '[QUESTION-MATCH]' : '[non-question]'), x.dt);
      console.log('  FULL:', x.text);
      console.log('  LINK:', x.href ? 'https://x.com'+x.href : '');
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error('FATAL',e);process.exit(1);});
