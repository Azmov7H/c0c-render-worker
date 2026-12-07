import { chromium } from 'playwright';
const q = 'أول ما شفت الفيديو، حسيت إن حد فاهمني.';
const css = `
@font-face{font-family:KM;src:url('file:///tmp/fonts/km/kawkab-mono-0.501/KawkabMono-Regular.ttf')}
@font-face{font-family:KM;src:url('file:///tmp/fonts/km/kawkab-mono-0.501/KawkabMono-Bold.ttf');font-weight:700}
@font-face{font-family:AM;src:url('file:///tmp/fonts/Amiri-Regular.ttf')}
@font-face{font-family:AM;src:url('file:///tmp/fonts/Amiri-Bold.ttf');font-weight:700}
body{background:#f2e7d4;color:#241708;margin:0;padding:22px 28px;direction:rtl}
.row{margin:0 0 14px}
.lab{font:12px sans-serif;color:#6b5a44;direction:ltr;margin-bottom:2px}
.t{font-size:44px;line-height:1.55;white-space:nowrap}
`;
const rows = [
 ['Kawkab -0.085em', `font-family:KM;letter-spacing:-0.085em`],
 ['Kawkab -0.17em', `font-family:KM;letter-spacing:-0.17em`],
 ['Kawkab -0.24em', `font-family:KM;letter-spacing:-0.24em`],
 ['Amiri 0', `font-family:AM`],
 ['Amiri +0.02em bold', `font-family:AM;font-weight:700;letter-spacing:0.02em`],
 ['Amiri +0.06em', `font-family:AM;letter-spacing:0.06em`],
];
const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>` +
  rows.map(([lab,st])=>`<div class="row"><div class="lab">${lab}</div><div class="t" style="${st}">${q}</div></div>`).join('') + `</body></html>`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1100, height: 520 }, deviceScaleFactor: 1 });
await p.setContent(html, { waitUntil: 'load' });
await p.evaluate(() => document.fonts.ready);
await new Promise(r=>setTimeout(r,300));
await p.screenshot({ path: '/downloads/type-compare.png' });
console.log('ok');
await b.close();
