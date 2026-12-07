import { chromium } from 'playwright';
const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>
@font-face{font-family:Amiri;src:url('file:///tmp/fonts/Amiri-Regular.ttf') format('truetype');font-weight:400}
@font-face{font-family:Amiri;src:url('file:///tmp/fonts/Amiri-Bold.ttf') format('truetype');font-weight:700}
@font-face{font-family:NotoAr;src:url('file:///tmp/worker/src/modules/advertisements/NotoSansArabic-Regular.ttf') format('truetype')}
body{background:#111;color:#eee;margin:0;padding:24px;font-size:26px;line-height:1.9}
.row{display:flex;gap:28px}
.col{flex:1;background:#1b1b1b;padding:18px 22px;border-radius:10px}
h3{margin:0 0 10px;font-size:16px;color:#9ad;font-weight:400;font-family:sans-serif}
.p{font-size:30px}
.amt{font-size:26px;color:#ffb}
</style></head><body>
<div class="row">
<div class="col"><h3>Amiri regular 30px</h3>
<p class="p" style="font-family:Amiri">كل مرة كنت بكتب إعلان من فكرة واحدة، وأقعد ساعتين أظبط الصور لوحدي.</p>
<p class="amt" style="font-family:Amiri">١٠٠ دقيقة · 240 دقيقة · ٦/١٢ · 12/6 · ٪٤٠</p>
<p class="amt" style="font-family:Amiri">ليه؟ «عشان كده» — تمام، خلاص؛ مش زي ما تخيلته.</p>
<p class="amt" style="font-family:Amiri;font-weight:700">عرض التظبيط ٢٤٠ دقيقة بس</p>
</div>
<div class="col"><h3>Noto Sans Arabic 30px (current)</h3>
<p class="p" style="font-family:NotoAr">كل مرة كنت بكتب إعلان من فكرة واحدة، وأقعد ساعتين أظبط الصور لوحدي.</p>
<p class="amt" style="font-family:NotoAr">١٠٠ دقيقة · 240 دقيقة · ٦/١٢ · 12/6 · ٪٤٠</p>
<p class="amt" style="font-family:NotoAr">ليه؟ «عشان كده» — تمام، خلاص؛ مش زي ما تخيلته.</p>
<p class="amt" style="font-family:NotoAr;font-weight:700">عرض التظبيط ٢٤٠ دقيقة بس</p>
</div></div>
<div class="row" style="margin-top:18px">
<div class="col"><h3>Amiri at video scale: 64px display line</h3>
<p style="font-family:Amiri;font-size:64px;margin:0">أظبط الصور لوحدي</p>
<p style="font-family:Amiri;font-size:40px;margin:8px 0 0;color:#9ad">٢٤٠ دقيقة · 240</p>
</div>
<div class="col"><h3>Noto at the same scale</h3>
<p style="font-family:NotoAr;font-size:64px;margin:0">أظبط الصور لوحدي</p>
<p style="font-family:NotoAr;font-size:40px;margin:8px 0 0;color:#9ad">٢٤٠ دقيقة · 240</p>
</div></div>
</body></html>`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1400, height: 720 }, deviceScaleFactor: 1 });
await p.setContent(html, { waitUntil: 'load' });
await p.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, 400));
await p.screenshot({ path: '/downloads/amiri-shaping-check.png' });
console.log('ok');
await b.close();
