const puppeteer = require('puppeteer');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--no-sandbox', '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--no-proxy-server',
      '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ]
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });

    const apiCalls = [];
    page.on('response', r => {
      const u = r.url();
      if (u.includes('/graphql/') || u.includes('/i/api/') || u.includes('HomeTimeline') || u.includes('UserTweets') || u.includes('UserByScreenName')) {
        apiCalls.push({ url: u.slice(0, 160), status: r.status() });
      }
    });
    page.on('requestfailed', r => console.log('[FAILED]', r.url().slice(0, 140), '::', r.failure()?.errorText));
    page.on('console', m => { if (m.type() === 'error') console.log('[JSERROR]', m.text().slice(0, 250)); });
    page.on('pageerror', e => console.log('[PAGEERROR]', String(e).slice(0, 250)));

    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.setCookie(
      { name: 'auth_token', value: AUTH_TOKEN, domain: '.x.com', path: '/', secure: true, httpOnly: true },
      { name: 'ct0', value: CT0, domain: '.x.com', path: '/', secure: true }
    );
    await new Promise(r => setTimeout(r, 1500));

    await page.goto('https://x.com/m4ilboq', { waitUntil: 'domcontentloaded', timeout: 60000 });
    // wait for network to settle
    await page.waitForNetworkIdle({ timeout: 25000, idleTime: 2500 }).catch(e => console.log('networkidle timeout:', e.message.slice(0,80)));
    await new Promise(r => setTimeout(r, 5000));

    console.log('URL:', page.url());
    console.log('TITLE:', JSON.stringify(await page.title()));
    const body = await page.evaluate(() => document.body.innerText);
    console.log('BODY len:', body.length, '| first 800:', JSON.stringify(body.slice(0, 800)));
    console.log('tweets:', await page.evaluate(() => document.querySelectorAll('[data-testid="tweet"]').length));
    console.log('cells:', await page.evaluate(() => document.querySelectorAll('[data-testid="cellInnerDiv"]').length));

    console.log('\n=== API responses seen ===');
    for (const c of apiCalls) console.log(c.status, c.url);
    if (apiCalls.length === 0) console.log('(no graphql/api responses captured)');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
