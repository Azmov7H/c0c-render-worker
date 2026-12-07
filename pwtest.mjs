import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 400, height: 300 } });
await p.setContent('<html><body style="background:#123;color:#fff;font:20px sans-serif">ok العربية</body></html>');
await p.screenshot({ path: '/tmp/pwtest.png' });
await b.close();
console.log('screenshot ok');
