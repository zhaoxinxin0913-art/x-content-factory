// Cron scrape @m4ilboq — GraphQL full_text interception (gets ORIGINAL Thai, avoids auto-translate)
// Direct connection (proxy down as of 2026-12). headless:true (puppeteer 24.x).
const puppeteer = require('/Users/zhaoxinxin/x-content-factory/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const HANDLE = 'm4ilboq';
const USER_ID = '1538758816338128898';

const NOW = Date.now();
const CUTOFF = NOW - 24 * 3600 * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Thai question markers (strict)
const QUESTION_PARTICLES = /มั้ย|ไหม|ม้าย|ป้ะ|หรือเปล่า|รึเปล่า|หรือป่าว|ใช่ไหม|ใช่มั้ย|ป่ะ|มั๊ย/;
const STRONG_QWORDS = /ทำไม|ยังไง|เมื่อไหร่|เมื่อไร|เท่าไหร่|เท่าไร|ที่ไหน|ยังงัย|อะไร|ใคร|ไหน/;
const THAI = /[\u0E00-\u0E7F]/;

function stripUrls(t) { return t.replace(/https?:\/\/\S+/g, '').replace(/www\.\S+/g, ''); }
function isQuestion(text) {
  if (!text || text.trim().length < 10) return false;
  const c = stripUrls(text).trim();
  if (!c) return false;
  return QUESTION_PARTICLES.test(c) || STRONG_QWORDS.test(c) || c.endsWith('?');
}

// Recursively walk an object to find tweet result objects (has legacy.full_text)
function findTweets(obj, out, depth) {
  if (obj == null || typeof obj !== 'object' || depth > 12) return;
  if (Array.isArray(obj)) { for (const x of obj) findTweets(x, out, depth + 1); return; }
  // tweet result signature
  if (obj.legacy && typeof obj.legacy === 'object' && typeof obj.legacy.full_text === 'string') {
    out.push(obj);
    return; // don't recurse into legacy further
  }
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (v && typeof v === 'object') findTweets(v, out, depth + 1);
  }
}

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

  const tweets = new Map(); // id_str -> tweet

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'th-TH,th;q=0.9,en;q=0.4' });

    // Intercept GraphQL responses
    page.on('response', async (r) => {
      const u = r.url();
      if (!/\/graphql\//.test(u) || !/(UserTweets|UserOriginalsTimeline|UserTweetsAndReplies|ProfileTimeline)/.test(u)) return;
      try {
        const j = await r.json();
        const found = [];
        findTweets(j, found, 0);
        for (const t of found) {
          const lg = t.legacy || {};
          const id = lg.id_str || t.rest_id || (t.tweet && (t.tweet.legacy && t.tweet.legacy.id_str || t.tweet.rest_id));
          const id2 = lg.id_str || (t.rest_id) || (t.tweet?.rest_id) || (t.tweet?.legacy?.id_str);
          if (!id2) continue;
          const legacy = lg.full_text ? lg : (t.tweet?.legacy || lg);
          tweets.set(String(id2), {
            id: String(id2),
            full_text: legacy.full_text || '',
            lang: legacy.lang || '',
            created_at: legacy.created_at || '',
            favorite_count: legacy.favorite_count || 0,
            retweet_count: legacy.retweet_count || 0,
            reply_count: legacy.reply_count || 0,
            bookmark_count: legacy.bookmark_count || 0,
            views: (t.views && t.views.count) ? String(t.views.count) : ((t.tweet?.views?.count) || ''),
            conversation_id: legacy.conversation_id_str || ''
          });
        }
      } catch (e) { /* not json or parse error — ignore */ }
    });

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

    // check login state
    const loginState = await page.evaluate(() => document.querySelector('a[href="/login"]') ? 'NOT_LOGGED_IN' : 'LOGGED_IN');
    console.log('[3] login state:', loginState, '| tweets so far:', tweets.size);

    // scroll to trigger pagination (UserTweets)
    for (let s = 0; s < 18; s++) {
      const before = tweets.size;
      await page.evaluate(() => window.scrollBy(0, 4000));
      await sleep(1600);
      // stop early if we've got posts older than cutoff (need to know oldest)
      let oldest = Infinity;
      for (const t of tweets.values()) {
        if (t.created_at) { const ts = new Date(t.created_at).getTime(); if (ts < oldest) oldest = ts; }
      }
      console.log(`scroll ${s}: tweets=${tweets.size} (+${tweets.size - before}) oldest=${oldest < Infinity ? new Date(oldest).toISOString() : 'n/a'}`);
      if (oldest < CUTOFF && s >= 4) break;
    }

    console.log('[4] total unique tweets captured:', tweets.size);
  } finally {
    await browser.close();
  }

  // Filter: last 24h, Thai, and classify
  const all = [...tweets.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const in24 = all.filter(t => {
    if (!t.created_at) return false;
    const ts = new Date(t.created_at).getTime();
    return ts >= CUTOFF && ts <= NOW + 60 * 60 * 1000;
  });

  const result = {
    handle: HANDLE,
    scrapedAt: new Date().toISOString(),
    cutoffISO: new Date(CUTOFF).toISOString(),
    totalCaptured: all.length,
    inLast24h: in24.length,
    posts: in24.map(t => ({
      id: t.id,
      datetime: t.created_at,
      full_text: t.full_text,
      lang: t.lang,
      isThai: THAI.test(t.full_text),
      isQuestion: isQuestion(t.full_text),
      stats: {
        replies: t.reply_count, reposts: t.retweet_count, likes: t.favorite_count,
        bookmarks: t.bookmark_count, views: t.views
      },
      link: `https://x.com/${HANDLE}/status/${t.id}`
    }))
  };

  const outPath = '/Users/zhaoxinxin/x-content-factory/output/m4ilboq_cron_24h.json';
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8');
  fs.writeFileSync('/tmp/m4ilboq_cron_24h.json', JSON.stringify(result, null, 2), 'utf8');

  console.log('\n=== RESULT ===');
  console.log('captured total:', all.length, '| in last 24h:', in24.length);
  for (const p of result.posts) {
    console.log(`\n[${p.isQuestion ? 'Q' : '-'}][${p.isThai ? 'TH' : p.lang || '?'}] ${p.datetime}`);
    console.log('  TEXT:', p.full_text);
    console.log('  STATS:', JSON.stringify(p.stats));
    console.log('  LINK:', p.link);
  }
  console.log('\nwrote', outPath);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
