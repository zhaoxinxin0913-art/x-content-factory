const puppeteer = require('puppeteer');
const fs = require('fs');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const HANDLE = 'm4ilboq';
const PROXY = 'http://127.0.0.1:7890';

const NOW = Date.now();
const HOURS = 24;
const CUTOFF = NOW - HOURS * 3600 * 1000;

// 提问信号（泰语疑问词）
const INTERACT_SIGNALS = /มั้ย|ไหม|อะไร|ไหน|ยังไง|ใคร|ทำไม|คิดว่า|ชอบ|แนะนำ|เคย|หรือ|บ้าง|เมื่อไหร่|กี่|ม้าย|ป้ะ|\?/;
const EXCLUDE_PLATFORM = /(?:ig|instagram|tiktok|ติ๊กต๊อก|line ?@|ไลน์|youtube|yt|subscribe|ซับ|ช่อง|คลิป(?:ลิ้งค์|ลิงก์)|bio|link in|linktree)/i;

function isQuestion(t) {
  if (!t || t.length < 15) return false;
  if (EXCLUDE_PLATFORM.test(t)) return false;
  return INTERACT_SIGNALS.test(t);
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      `--proxy-server=${PROXY}`,
      '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ]
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });

    console.log('[1] goto x.com ...');
    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate((t, c) => {
      document.cookie = `auth_token=${t}; domain=.x.com; path=/; secure`;
      document.cookie = `ct0=${c}; domain=.x.com; path=/; secure`;
    }, AUTH_TOKEN, CT0);
    await new Promise(r => setTimeout(r, 1200));

    console.log('[2] goto profile ...');
    await page.goto(`https://x.com/${HANDLE}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    try {
      await page.waitForSelector('[data-testid="tweet"]', { timeout: 30000 });
    } catch (e) {
      console.log('WARN: no tweet selector found, snapshot title:', await page.title());
    }
    await new Promise(r => setTimeout(r, 2000));

    // 检查是否登录态有效
    const loginState = await page.evaluate(() => {
      const loginBtn = document.querySelector('a[href="/login"]');
      return loginBtn ? 'NOT_LOGGED_IN' : 'LOGGED_IN';
    });
    console.log('[3] login state:', loginState);

    const seen = new Map();
    let reachedOld = false;

    for (let s = 0; s < 30; s++) {
      const batch = await page.evaluate(() => {
        const out = [];
        document.querySelectorAll('[data-testid="tweet"]').forEach(a => {
          const text = a.querySelector('[data-testid="tweetText"]')?.innerText || '';
          if (!text) return;
          const link = a.querySelector('a[href*="/status/"]');
          const href = link ? link.getAttribute('href') : '';
          const timeEl = a.querySelector('time');
          const dt = timeEl ? timeEl.getAttribute('datetime') : '';
          const aria = a.querySelector('[role="group"]')?.getAttribute('aria-label') || '';
          out.push({ text, href, dt, aria });
        });
        return out;
      });

      for (const x of batch) {
        const key = x.text.substring(0, 60);
        if (seen.has(key)) continue;
        seen.set(key, x);
        if (x.dt) {
          const t = new Date(x.dt).getTime();
          if (t < CUTOFF) { reachedOld = true; }
        }
      }

      if (seen.size >= 60 || reachedOld) break;
      await page.evaluate(() => window.scrollBy(0, 3000));
      await new Promise(r => setTimeout(r, 1000));
    }

    // 过滤最近24小时 + 提问帖
    const recent = [];
    for (const x of seen.values()) {
      if (!x.dt) continue;
      const t = new Date(x.dt).getTime();
      if (t < CUTOFF || t > NOW + 60 * 60 * 1000) continue; // 未来时间戳容错
      if (isQuestion(x.text)) {
        recent.push({
          q: x.text.trim().replace(/\n+/g, ' '),
          datetime: x.dt,
          aria: x.aria,
          link: x.href ? `https://x.com${x.href}` : ''
        });
      }
    }

    // 去重 + 按时间倒序
    recent.sort((a, b) => new Date(b.datetime) - new Date(a.datetime));

    console.log('[4] total posts scraped:', seen.size, '| in last 24h (question):', recent.length);

    fs.writeFileSync('/tmp/m4ilboq_posts.json', JSON.stringify({
      handle: HANDLE,
      scrapedAt: new Date().toISOString(),
      loginState,
      totalScraped: seen.size,
      questionPosts24h: recent.length,
      posts: recent
    }, null, 2));

    console.log(JSON.stringify(recent.map(p => ({
      dt: p.datetime,
      q: p.q.substring(0, 120),
      aria: p.aria,
      link: p.link
    })), null, 2));
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
