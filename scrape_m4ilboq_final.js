const puppeteer = require('puppeteer');
const fs = require('fs');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const HANDLE = 'm4ilboq';

const NOW = Date.now();
const CUTOFF = NOW - 24 * 3600 * 1000;

// Thai question markers (strict, from skill pitfalls)
const QUESTION_PARTICLES = /มั้ย|ไหม|ม้าย|ป้ะ|หรือเปล่า|รึเปล่า|หรือป่าว|ใช่ไหม|ใช่มั้ย/;
const STRONG_QWORDS = /ทำไม|ยังไง|เมื่อไหร่|เมื่อไร|เท่าไหร่|เท่าไร|ที่ไหน|ยังงัย/;

function stripUrls(t) { return t.replace(/https?:\/\/\S+/g, '').replace(/www\.\S+/g, ''); }

function isThai(text) { return /[\u0E00-\u0E7F]/.test(text); }

function isQuestion(text) {
  if (!text || text.trim().length < 12) return false;
  const c = stripUrls(text);
  if (!c.trim()) return false;
  return QUESTION_PARTICLES.test(c) || STRONG_QWORDS.test(c) || c.trim().endsWith('?');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--no-sandbox', '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--no-proxy-server',
      '--lang=th-TH',
      '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ]
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'th-TH,th;q=0.9,en;q=0.4' });

    console.log('[1] goto x.com ...');
    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.setCookie(
      { name: 'auth_token', value: AUTH_TOKEN, domain: '.x.com', path: '/', secure: true, httpOnly: true },
      { name: 'ct0', value: CT0, domain: '.x.com', path: '/', secure: true }
    );
    await sleep(1200);

    console.log('[2] goto profile ...');
    await page.goto(`https://x.com/${HANDLE}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForNetworkIdle({ timeout: 30000, idleTime: 2500 }).catch(() => {});
    await sleep(4000);

    // wait for tweets to actually appear
    try {
      await page.waitForSelector('[data-testid="tweet"]', { timeout: 20000 });
    } catch (e) {
      console.log('WARN: tweets still not loaded after wait');
    }

    const seen = new Map();
    let reachedOld = false;

    for (let s = 0; s < 40; s++) {
      const batch = await page.evaluate(() => {
        const out = [];
        document.querySelectorAll('[data-testid="tweet"]').forEach(a => {
          const text = a.querySelector('[data-testid="tweetText"]')?.innerText || '';
          const dt = a.querySelector('time')?.getAttribute('datetime') || '';
          const href = a.querySelector('a[href*="/status/"]')?.getAttribute('href') || '';
          const aria = a.querySelector('[role="group"]')?.getAttribute('aria-label') || '';
          if (!text || !dt) return;
          out.push({ k: dt + '|' + text.substring(0, 40), dt, text: text.trim().replace(/\n+/g, ' '), href, aria });
        });
        return out;
      });
      let added = 0;
      for (const x of batch) {
        if (!seen.has(x.k)) { seen.set(x.k, x); added++; }
        if (x.dt) {
          const t = new Date(x.dt).getTime();
          if (t < CUTOFF) reachedOld = true;
        }
      }
      console.log(`scroll ${s}: batch=${batch.length} total=${seen.size} added=${added} reachedOld=${reachedOld}`);
      if (reachedOld && s > 3) break;
      await page.evaluate(() => window.scrollBy(0, 4000));
      await sleep(1100);
    }

    const all = [...seen.values()].sort((a, b) => new Date(b.dt) - new Date(a.dt));
    const in24 = all.filter(x => {
      const t = new Date(x.dt).getTime();
      return t >= CUTOFF && t <= NOW + 60 * 60 * 1000;
    });

    console.log(`\n=== TOTAL seen=${all.length}, in-last-24h=${in24.length} ===`);
    console.log('cutoff:', new Date(CUTOFF).toISOString());

    const result = {
      handle: HANDLE,
      scrapedAt: new Date().toISOString(),
      cutoffISO: new Date(CUTOFF).toISOString(),
      totalScraped: all.length,
      inLast24h: in24.length,
      posts: in24.map(x => ({
        datetime: x.dt,
        text: x.text,
        link: x.href ? 'https://x.com' + x.href : '',
        aria: x.aria,
        isThai: isThai(x.text),
        isQuestion: isQuestion(x.text)
      }))
    };

    fs.writeFileSync('/tmp/m4ilboq_24h.json', JSON.stringify(result, null, 2));
    console.log('[4] wrote /tmp/m4ilboq_24h.json');

    for (const x of in24) {
      console.log(`\n[${x.isQuestion ? 'Q' : ' '}][${x.isThai ? 'TH' : 'EN'}] ${x.datetime}`);
      console.log('  TEXT:', x.text);
      console.log('  ARIA:', x.aria);
      console.log('  LINK:', x.link);
    }
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
