const puppeteer = require('puppeteer');
const fs = require('fs');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const HANDLE = 'm4ilboq';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH, headless: true,
    args: ['--no-sandbox','--disable-setuid-sandbox','--disable-blink-features=AutomationControlled','--no-proxy-server','--lang=th-TH',
      '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36']
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'th-TH,th;q=0.9,en;q=0.4' });

    const captured = [];
    page.on('response', async (r) => {
      const u = r.url();
      if (u.includes('UserTweets') || u.includes('UserOriginalsTimeline') || u.includes('ProfileSpotlightsQuery')) {
        try {
          const j = await r.json();
          captured.push({ url: u.slice(0, 200), status: r.status(), json: j });
        } catch (e) {}
      }
    });

    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.setCookie(
      { name: 'auth_token', value: AUTH_TOKEN, domain: '.x.com', path: '/', secure: true, httpOnly: true },
      { name: 'ct0', value: CT0, domain: '.x.com', path: '/', secure: true }
    );
    await sleep(1200);
    await page.goto(`https://x.com/${HANDLE}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForNetworkIdle({ timeout: 30000, idleTime: 2500 }).catch(() => {});
    await sleep(4000);

    // scroll a bit to trigger UserTweets pagination
    await page.evaluate(() => window.scrollBy(0, 4000));
    await sleep(2000);
    await page.waitForNetworkIdle({ timeout: 15000, idleTime: 2000 }).catch(() => {});
    await sleep(1000);

    console.log('captured responses:', captured.length);
    fs.writeFileSync('/tmp/m4ilboq_api_capture.json', JSON.stringify(captured, null, 2));

    // Inspect DOM of first tweet's text area to find "Show original"
    const domInfo = await page.evaluate(() => {
      const t = document.querySelector('[data-testid="tweet"]');
      if (!t) return { found: false };
      const textEl = t.querySelector('[data-testid="tweetText"]');
      return {
        found: true,
        textOuterHTML: textEl ? textEl.outerHTML.slice(0, 3000) : 'NO tweetText',
        hasShowOriginal: !!t.querySelector('[data-testid="tweetText-show-original"]'),
        showOriginalHTML: t.querySelector('[data-testid="tweetText-show-original"]')?.outerHTML?.slice(0, 500) || null,
        anyShowOriginalText: !!Array.from(t.querySelectorAll('*')).find(e => /Show original|ดูต้นฉบับ|ดูข้อความต้นฉบับ/i.test(e.textContent) && e.children.length === 0)
      };
    });
    console.log('\n=== DOM INSPECTION ===');
    console.log(JSON.stringify(domInfo, null, 2).slice(0, 4000));

    // Look for "ดูต้นฉบับ" / "Show original" link text
    const showOrig = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('a, span, div[role="button"]'));
      const hits = els.filter(e => /Show original|ดูต้นฉบับ|ดูข้อความต้นฉบับ|ดูโพสต์ต้นฉบับ/i.test(e.textContent || '') && (e.textContent || '').trim().length < 40);
      return hits.map(e => ({ tag: e.tagName, text: e.textContent.trim(), role: e.getAttribute('role'), testid: e.getAttribute('data-testid') }));
    });
    console.log('\n=== show-original candidates ===');
    console.log(JSON.stringify(showOrig, null, 2));
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
