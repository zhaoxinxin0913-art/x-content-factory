// Diagnostic: what GraphQL endpoints hit + DOM tweet count + check for auto-translate
const puppeteer = require('/Users/zhaoxinxin/x-content-factory/node_modules/puppeteer');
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

    const gqlNames = new Map();
    page.on('response', (r) => {
      const u = r.url();
      if (/\/graphql\//.test(u)) {
        const m = u.match(/\/graphql\/([^/]+)\/([^/]+)/);
        const key = m ? m[2] : u.slice(0, 120);
        gqlNames.set(key, (gqlNames.get(key) || 0) + 1);
      }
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

    console.log('URL:', page.url());
    const domCount0 = await page.evaluate(() => document.querySelectorAll('[data-testid="tweet"]').length);
    console.log('DOM tweets after load:', domCount0);

    // sample first few tweet texts + detect auto-translate
    const sample = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('[data-testid="tweet"]').forEach(a => {
        const text = a.querySelector('[data-testid="tweetText"]')?.innerText || '';
        const dt = a.querySelector('time')?.getAttribute('datetime') || '';
        out.push({ dt, text: text.slice(0, 90) });
      });
      return out.slice(0, 12);
    });
    console.log('=== DOM sample (first 12) ===');
    sample.forEach((s, i) => console.log(`${i+1}. [${s.dt}] ${s.text}`));

    // scroll a few rounds
    for (let s = 0; s < 6; s++) {
      await page.evaluate(() => window.scrollBy(0, 4000));
      await sleep(1500);
    }
    const domCount1 = await page.evaluate(() => document.querySelectorAll('[data-testid="tweet"]').length);
    console.log('\nDOM tweets after 6 scrolls:', domCount1);

    console.log('\n=== GraphQL query names hit ===');
    for (const [k, v] of [...gqlNames.entries()].sort((a,b)=>b[1]-a[1])) {
      console.log(`${v}x  ${k}`);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
