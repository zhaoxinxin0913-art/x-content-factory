const puppeteer = require('puppeteer');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const PROXY = 'http://127.0.0.1:7890';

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
    await new Promise(r=>setTimeout(r,2500));

    const seen = new Map();
    for (let s=0; s<20; s++) {
      const batch = await page.evaluate(()=>{
        const out=[];
        document.querySelectorAll('[data-testid="tweet"]').forEach(a=>{
          const text=a.querySelector('[data-testid="tweetText"]')?.innerText||'';
          const dt=a.querySelector('time')?.getAttribute('datetime')||'';
          if(!text||!dt)return;
          out.push({dt, text:text.trim().replace(/\n+/g,' ').substring(0,80)});
        });
        return out;
      });
      let hasNew=false;
      for(const x of batch){const k=x.dt+x.text.substring(0,30); if(!seen.has(k)){seen.set(k,x);hasNew=true;}}
      if(!hasNew && seen.size>0) { /* keep scrolling a couple more */ }
      await page.evaluate(()=>window.scrollBy(0,3500));
      await new Promise(r=>setTimeout(r,900));
    }
    const arr=[...seen.values()].sort((a,b)=>new Date(b.dt)-new Date(a.dt));
    console.log('TOTAL unique recent posts seen:', arr.length);
    arr.forEach(x=>console.log(x.dt, '|', x.text));
  } finally { await browser.close(); }
})().catch(e=>{console.error('FATAL',e);process.exit(1);});
