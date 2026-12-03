// Daily @m4ilboq 24h monitor — direct connection (proxy down), robust question detection
const puppeteer = require('/Users/zhaoxinxin/x-content-factory/node_modules/puppeteer');
const fs = require('fs');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const HANDLE = 'm4ilboq';

const NOW = Date.now();
const CUTOFF = NOW - 24 * 3600 * 1000;

// Strict Thai question markers (from skill pitfalls):
// - question particles: มั้ย/ไหม/ม้าย/ป้ะ/หรือเปล่า/รึเปล่า
// - strong question words: ทำไม/ยังไง/เมื่อไหร่/เมื่อไร/เท่าไหร่/ที่ไหน
// - trailing '?'
// NOT counted: ใคร/อะไร (indefinite pronouns), บ้าง (weak particle), หรอ/ทำไง (rhetorical)
const QUESTION_PARTICLES = /มั้ย|ไหม|ม้าย|ป้ะ|หรือเปล่า|รึเปล่า|หรือป่าว|ใช่ไหม|ใช่มั้ย/;
const STRONG_QWORDS = /ทำไม|ยังไง|เมื่อไหร่|เมื่อไร|เท่าไหร่|เท่าไร|ที่ไหน|ยังงัย/;

function stripUrls(t) {
  return t.replace(/https?:\/\/\S+/g, '').replace(/www\.\S+/g, '');
}

function isQuestion(text) {
  if (!text || text.trim().length < 12) return false;
  const cleaned = stripUrls(text);
  if (!cleaned.trim()) return false;
  return QUESTION_PARTICLES.test(cleaned) || STRONG_QWORDS.test(cleaned) || /\?\s*$|\?\u202f/.test(cleaned) || cleaned.trim().endsWith('?');
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--no-proxy-server',
      '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ]
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });

    console.log('[1] goto x.com ...');
    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.setCookie(
      { name: 'auth_token', value: AUTH_TOKEN, domain: '.x.com', path: '/', secure: true, httpOnly: true },
      { name: 'ct0', value: CT0, domain: '.x.com', path: '/', secure: true }
    );
    await new Promise(r => setTimeout(r, 1200));

    console.log('[2] goto profile ...');
    await page.goto(`https://x.com/${HANDLE}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    try {
      await page.waitForSelector('[data-testid="tweet"]', { timeout: 30000 });
    } catch (e) {
      console.log('WARN: no tweet selector. title:', await page.title());
      const body = await page.evaluate(() => document.body.innerText.slice(0, 300));
      console.log('body:', body);
    }
    await new Promise(r => setTimeout(r, 3000));

    const loginState = await page.evaluate(() => {
      return document.querySelector('a[href="/login"]') ? 'NOT_LOGGED_IN' : 'LOGGED_IN';
    });
    console.log('[3] login state:', loginState);

    const seen = new Map();
    // deep scroll accumulator (fixed rounds, dedup by datetime+text[0:40])
    for (let s = 0; s < 22; s++) {
      const batch = await page.evaluate(() => {
        const out = [];
        document.querySelectorAll('[data-testid="tweet"]').forEach(a => {
          const text = a.querySelector('[data-testid="tweetText"]')?.innerText || '';
          const dt = a.querySelector('time')?.getAttribute('datetime') || '';
          const href = a.querySelector('a[href*="/status/"]')?.getAttribute('href') || '';
          const aria = a.querySelector('[role="group"]')?.getAttribute('aria-label') || '';
          if (!text || !dt) return;
          out.push({ k: dt + text.substring(0, 40), dt, text: text.trim().replace(/\n+/g, ' '), href, aria });
        });
        return out;
      });
      let added = 0;
      for (const x of batch) {
        if (!seen.has(x.k)) { seen.set(x.k, x); added++; }
      }
      console.log(`scroll ${s}: batch=${batch.length} total=${seen.size} added=${added}`);
      await page.evaluate(() => window.scrollBy(0, 3500));
      await new Promise(r => setTimeout(r, 900));
    }

    const all = [...seen.values()].sort((a, b) => new Date(b.dt) - new Date(a.dt));
    const in24 = all.filter(x => {
      const t = new Date(x.dt).getTime();
      return t >= CUTOFF && t <= NOW + 60 * 60 * 1000;
    });

    console.log(`\n=== TOTAL seen=${all.length}, in-last-24h=${in24.length} ===\n`);
    for (const x of in24) {
      const cleaned = stripUrls(x.text);
      const q = isQuestion(x.text);
      console.log(`\n[${q ? 'QUESTION' : 'non-q'}] ${x.dt}`);
      console.log('  TEXT:', x.text);
      if (x.aria) console.log('  ARIA:', x.aria);
      console.log('  LINK:', x.href ? 'https://x.com' + x.href : '');
    }

    fs.writeFileSync('/tmp/m4ilboq_24h.json', JSON.stringify({
      handle: HANDLE,
      scrapedAt: new Date().toISOString(),
      loginState,
      totalScraped: all.length,
      inLast24h: in24.length,
      cutoffISO: new Date(CUTOFF).toISOString(),
      posts: in24.map(x => ({
        datetime: x.dt,
        text: x.text,
        link: x.href ? 'https://x.com' + x.href : '',
        aria: x.aria,
        isQuestion: isQuestion(x.text)
      }))
    }, null, 2));
    console.log('\n[4] wrote /tmp/m4ilboq_24h.json');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
