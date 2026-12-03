const puppeteer = require('puppeteer');
const fs = require('fs');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AUTH_TOKEN = '87bdda5811e2219112a546694402dec91268a59f';
const CT0 = '08a30b2749c78b31cb802eb8ac0c064ebe7d67e6';
const HANDLE = 'm4ilboq';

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

    // Capture console errors and failed requests
    page.on('console', m => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200)); });
    page.on('requestfailed', r => { console.log('[requestfailed]', r.url().slice(0, 120), r.failure()?.errorText); });

    console.log('[1] goto x.com ...');
    await page.goto('https://x.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.setCookie(
      { name: 'auth_token', value: AUTH_TOKEN, domain: '.x.com', path: '/', secure: true, httpOnly: true },
      { name: 'ct0', value: CT0, domain: '.x.com', path: '/', secure: true }
    );
    await new Promise(r => setTimeout(r, 1500));

    console.log('[2] goto profile ...');
    await page.goto(`https://x.com/${HANDLE}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await new Promise(r => setTimeout(r, 8000));

    console.log('[3] URL:', page.url());
    console.log('[4] TITLE:', await page.title());
    const body = await page.evaluate(() => document.body.innerText);
    console.log('[5] BODY (first 1500):', JSON.stringify(body.slice(0, 1500)));

    const tweetCount = await page.evaluate(() => document.querySelectorAll('[data-testid="tweet"]').length);
    console.log('[6] tweet count:', tweetCount);
    const cellCount = await page.evaluate(() => document.querySelectorAll('[data-testid="cellInnerDiv"]').length);
    console.log('[7] cellInnerDiv count:', cellCount);

    await page.screenshot({ path: '/tmp/m4ilboq_diag.png', fullPage: false });
    console.log('[8] screenshot saved /tmp/m4ilboq_diag.png');

    // dump HTML title/meta
    const html = await page.content();
    console.log('[9] HTML length:', html.length);
    fs.writeFileSync('/tmp/m4ilboq_diag.html', html);
    console.log('[10] html saved');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FATAL', e); process.exit(1); });
