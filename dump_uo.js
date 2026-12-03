// Dump raw UserOriginalsTimeline response structure
const puppeteer = require('/Users/zhaoxinxin/x-content-factory/node_modules/puppeteer');
const fs = require('fs');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH, headless: true,
    args: ['--no-sandbox','--disable-setuid-sandbox','--disable-blink-features=AutomationControlled','--no-proxy-server',
      '--lang=th-TH','--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36']
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'th-TH,th;q=0.9,en;q=0.4' });

    let saved = 0;
    page.on('response', async (r) => {
      const u = r.url();
      if (!/UserOriginalsTimeline/.test(u) || saved >= 2) return;
      try {
        const txt = await r.text();
        if (txt.length < 100) return;
        const fn = `/tmp/uo_${saved}.json`;
        fs.writeFileSync(fn, txt);
        saved++;
        console.log('saved', fn, 'len', txt.length);
      } catch (e) { console.log('parse err', e.message); }
    });

    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.setCookie(
      { name: 'auth_token', value: AUTH_TOKEN, domain: '.x.com', path: '/', secure: true, httpOnly: true },
      { name: 'ct0', value: CT0, domain: '.x.com', path: '/', secure: true }
    );
    await sleep(1200);
    await page.goto('https://x.com/m4ilboq', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForNetworkIdle({ timeout: 30000, idleTime: 2500 }).catch(() => {});
    await sleep(4000);
  } finally { await browser.close(); }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
