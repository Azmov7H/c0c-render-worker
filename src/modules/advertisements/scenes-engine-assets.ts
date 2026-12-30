/**
 * The scene engine, inlined.
 *
 * Same reason the motion engine keeps its player as a string: the renderer serves one HTML document
 * to a browser with no network, so the engine, its styles and the plan all have to be in the page.
 * The source is the design prototype's engine.js and style.css, unchanged except for escaping. The
 * engine draws entirely from CSS variables, so the document supplies the theme and the engine never
 * sees a colour of its own.
 */

import { captionGroupSource } from './caption-lines';
// How big a part is drawn inside its frame. This used to be a literal 0.45 here and a separate
// FIGURE_PART_FOOTPRINT = 0.45 in the planner: two owners of one number, so raising the constant
// would have moved the composition rule and not the picture. One definition now, interpolated
// into the engine source below.
import { FIGURE_PART_FOOTPRINT } from './scenes.schema';

/**
 * How tall an object stands in the band, in the drawing's own 100-unit height.
 *
 * FIGURE_PART_FOOTPRINT is the planner's composition unit for deciding what fits in a scene. Drawn at
 * that unit in a wide picture a figure filled a third of the frame with dead ground around it, which is
 * what Ali called the drawings and the way they are drawn. In the band an object is sized to the band's
 * height instead, and the band itself runs edge to edge.
 */
const FIGURE_BAND_HEIGHT = 0.72;
/** A lone part is the subject of its scene and takes the frame: the spec asks for 40% of frame height. */
const FIGURE_SUBJECT_SCALE = 1.7;

import { captionFitSource, captionFontSize, captionMinFontSize, captionFontStep, captionMergedLineFits } from './caption-fit';

export const SCENES_STYLE_CSS = `/* Tokens only. Every colour and font comes from the theme variables set on :root (see theme.mjs). */
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:576px;height:1024px;overflow:hidden;background:var(--bg)}
#stage{position:relative;width:576px;height:1024px;overflow:hidden;direction:rtl;font-family:var(--font-display);color:var(--text);
 background:var(--bg)}
.mono{font-family:var(--font-mono);direction:ltr}
/* paper: a printed sheet, not a card. The tint comes from the identity's accent, the ink from its
   text colour, and the grain is two crossed hairlines plus two soft stains, so the surface is never
   one flat colour at any zoom. */
.screen{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:0 8%}
/* The mockup is a browser window, not a loose picture: a chrome bar, a rounded body and a shadow that
 lifts it off the backdrop. Without these rules the image drew full width at the top of the frame with
 no window around it and the rest of the scene read as empty. */
.win{position:relative;width:100%;max-width:1040px;border-radius:16px;overflow:hidden;
 background:color-mix(in srgb,var(--surface-raised) 96%,#000);
 box-shadow:0 30px 70px rgba(0,0,0,.5),0 0 0 1px color-mix(in srgb,var(--text) 12%,transparent)}
.wbar{display:flex;align-items:center;gap:9px;height:38px;padding:0 16px;
 background:color-mix(in srgb,var(--text) 7%,var(--surface-raised));
 border-bottom:1px solid color-mix(in srgb,var(--text) 9%,transparent)}
.wdot{width:10px;height:10px;border-radius:50%;flex:0 0 auto}
.wdot.r{background:#ff5f57}.wdot.y{background:#febc2e}.wdot.g{background:#28c840}
.wtitle{margin-inline-start:auto;font-family:var(--font-display);font-size:14px;color:var(--text);opacity:.66}
.wshot{position:relative;width:100%;aspect-ratio:16/9;overflow:hidden;background:var(--bg)}
.wshot>img{width:100%;height:100%;object-fit:cover;display:block}
.whl{position:absolute;border-radius:5px;opacity:0;
 background:color-mix(in srgb,var(--accent-text) 26%,transparent);
 box-shadow:0 0 0 1px color-mix(in srgb,var(--accent-text) 62%,transparent)}
.wcur{position:absolute;width:20px;height:20px;margin:-10px 0 0 -10px;opacity:0;z-index:4;
 filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}
.wlens{position:absolute;border-radius:50%;overflow:hidden;background:#000;opacity:0;z-index:3;
 box-shadow:0 10px 24px rgba(0,0,0,.5)}
.wlens>img{position:absolute;max-width:none;object-fit:cover}
.wring{position:absolute;pointer-events:none;opacity:0;z-index:4}
.notifbox{position:relative;display:flex;align-items:center;justify-content:center;width:100%}
.notif{display:flex;align-items:flex-start;gap:14px;width:520px;max-width:92%;padding:18px 20px;border-radius:18px;
 background:color-mix(in srgb,var(--surface-raised) 97%,#000);box-shadow:0 22px 44px rgba(0,0,0,.55),0 0 0 1px color-mix(in srgb,var(--text) 20%,transparent);
 -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.nicon{width:42px;height:42px;border-radius:11px;display:flex;align-items:center;justify-content:center;flex:0 0 auto;
 background:var(--accent);color:var(--on-accent);font-weight:700;font-size:15px}
.ntext{display:flex;flex-direction:column;gap:3px;min-width:0}
.ntitle{font-weight:700;font-size:19px;color:var(--text)}
.nbody{font-size:15px;line-height:1.45;color:var(--text);opacity:.88}
.stampbox{position:relative;display:flex;align-items:center;justify-content:center;width:100%}
/* A stamp is ink, not a line: a filled translucent wash with the word knocked out of it, coverage
   that varies across the face, and edges that break where the rubber did not press. */
.stampwrap{display:block;transform-origin:50% 50%;opacity:0}
.stampwrap.bad{color:color-mix(in srgb,var(--danger) 52%,#3d0606)}
.stampwrap.good{color:color-mix(in srgb,var(--positive,#2ea043) 26%,#1b2a14)}
.stampwrap.warn{color:color-mix(in srgb,var(--warning) 50%,#3f2c00)}
/* A stamp pressed onto the sheet, not a badge floating over it. */
.stampsvg{display:block;overflow:visible}
.paper{position:relative;display:flex;align-items:center;justify-content:center;width:100%}
.psheet{--paper:color-mix(in srgb,var(--accent) 14%,#f2e7d4);--ink:color-mix(in srgb,#1d1207 84%,var(--accent));
 position:relative;width:calc(640px * var(--ps,1));max-width:88%;font-size:calc(42px * var(--ps,1));padding:1.238em 1.333em 1.048em;background:
 radial-gradient(38% 30% at 18% 12%,color-mix(in srgb,var(--ink) 11%,transparent),transparent 70%),
 radial-gradient(30% 26% at 78% 22%,color-mix(in srgb,var(--ink) 7%,transparent),transparent 72%),
 radial-gradient(46% 40% at 62% 88%,color-mix(in srgb,var(--ink) 12%,transparent),transparent 74%),
 radial-gradient(24% 18% at 32% 62%,color-mix(in srgb,var(--ink) 6%,transparent),transparent 70%),
 radial-gradient(120% 90% at 50% 0%,color-mix(in srgb,#fff8e6 26%,transparent),transparent 60%),
 radial-gradient(120% 80% at 50% 100%,color-mix(in srgb,var(--ink) 9%,transparent),transparent 62%),
 var(--paper);
 color:var(--ink);font-family:var(--font-print);transform:rotate(-1.6deg) translate(-4%,-3%);
 clip-path:polygon(0.0% 0.6%, 1.79% 0.8%, 3.57% 0.6%, 5.36% 1.1%, 7.14% 1.8%, 8.93% 0.6%, 10.71% 1.8%, 12.5% 1.9%, 14.29% 0.9%, 16.07% 1.1%, 17.86% 0.8%, 19.64% 0.9%, 21.43% 2.3%, 23.21% 0.9%, 25.0% 0.9%, 26.79% 0.6%, 28.57% 1.8%, 30.36% 0.9%, 32.14% 3.83%, 33.93% 1.9%, 35.71% 0.9%, 37.5% 0.8%, 39.29% 0.9%, 41.07% 0.9%, 42.86% 1.4%, 44.64% 2.3%, 46.43% 1.9%, 48.21% 2.3%, 50.0% 1.1%, 51.79% 1.4%, 53.57% 1.4%, 55.36% 3.91%, 57.14% 2.3%, 58.93% 1.1%, 60.71% 1.4%, 62.5% 0.9%, 64.29% 0.9%, 66.07% 1.9%, 67.86% 0.6%, 69.64% 1.1%, 71.43% 1.1%, 73.21% 0.9%, 75.0% 1.8%, 76.79% 1.9%, 78.57% 1.4%, 80.36% 1.9%, 82.14% 0.6%, 83.93% 1.9%, 85.71% 1.9%, 87.5% 0.6%, 89.29% 1.9%, 91.07% 0.6%, 92.86% 1.4%, 94.64% 0.6%, 96.43% 0.6%, 98.21% 0.9%, 100.0% 1.4%, 96.08% 6.5%, 98.1% 9.36%, 98.1% 12.24%, 99.4% 15.1%, 97.7% 17.96%, 98.9% 20.84%, 96.4% 23.7%, 97.7% 26.56%, 99.1% 29.44%, 99.4% 32.3%, 96.18% 35.16%, 98.1% 38.04%, 98.2% 40.9%, 97.7% 43.76%, 98.6% 46.64%, 95.98% 49.5%, 98.6% 52.36%, 99.1% 55.24%, 99.2% 58.1%, 98.6% 60.96%, 99.2% 63.84%, 98.6% 66.7%, 99.2% 69.56%, 98.2% 72.44%, 98.6% 75.3%, 98.2% 78.16%, 98.9% 81.04%, 98.6% 83.9%, 98.1% 86.76%, 98.9% 89.64%, 97.7% 92.5%, 100.0% 98.1%, 98.21% 99.1%, 96.43% 99.4%, 94.64% 99.4%, 92.86% 99.2%, 91.07% 98.1%, 89.29% 99.4%, 87.5% 98.9%, 85.71% 97.7%, 83.93% 95.86%, 82.14% 99.1%, 80.36% 99.4%, 78.57% 99.1%, 76.79% 99.1%, 75.0% 99.2%, 73.21% 98.6%, 71.43% 98.1%, 69.64% 98.1%, 67.86% 95.93%, 66.07% 97.7%, 64.29% 98.2%, 62.5% 99.1%, 60.71% 99.2%, 58.93% 99.1%, 57.14% 98.6%, 55.36% 98.6%, 53.57% 99.4%, 51.79% 98.6%, 50.0% 96.52%, 48.21% 98.6%, 46.43% 98.1%, 44.64% 98.1%, 42.86% 96.85%, 41.07% 97.7%, 39.29% 97.7%, 37.5% 99.1%, 35.71% 99.2%, 33.93% 99.4%, 32.14% 97.7%, 30.36% 99.1%, 28.57% 98.6%, 26.79% 96.34%, 25.0% 98.6%, 23.21% 99.1%, 21.43% 98.6%, 19.64% 98.6%, 17.86% 99.1%, 16.07% 99.2%, 14.29% 96.26%, 12.5% 98.6%, 10.71% 97.7%, 8.93% 97.7%, 7.14% 98.1%, 5.36% 98.1%, 3.57% 99.1%, 1.79% 99.2%, 0.0% 98.1%, 1.9% 90.5%, 1.8% 87.64%, 1.9% 84.76%, 1.4% 81.9%, 2.3% 79.04%, 1.4% 76.16%, 2.3% 73.3%, 0.9% 70.44%, 1.8% 67.56%, 1.4% 64.7%, 1.9% 61.84%, 1.4% 58.96%, 1.8% 56.1%, 1.8% 53.24%, 1.8% 50.36%, 1.8% 47.5%, 1.8% 44.64%, 2.3% 41.76%, 1.9% 38.9%, 1.9% 36.04%, 1.9% 33.16%, 0.9% 30.3%, 1.9% 27.44%, 1.8% 24.56%, 1.1% 21.7%, 1.9% 18.84%, 1.8% 15.96%, 1.1% 13.1%, 1.4% 10.24%, 1.1% 7.36%, 0.6% 4.5%)}
.pmottle{position:absolute;inset:0;filter:url(#pmottle);opacity:.22;mix-blend-mode:multiply;pointer-events:none;transform:scale(1.04)}
.pgrain{position:absolute;inset:0;filter:url(#pgrain);opacity:.34;mix-blend-mode:multiply;pointer-events:none}
.pcurl{position:absolute;left:0;bottom:0;width:1.524em;height:1.524em;pointer-events:none;
 background:linear-gradient(45deg,color-mix(in srgb,var(--ink) 30%,var(--paper)) 0 44%,color-mix(in srgb,var(--ink) 14%,var(--paper)) 45.5% 68%,color-mix(in srgb,#fff6e2 62%,var(--paper)) 70% 100%);
 border-top:1px solid color-mix(in srgb,var(--ink) 22%,transparent);border-right:1px solid color-mix(in srgb,var(--ink) 18%,transparent);
 box-shadow:-3px -3px 12px rgba(0,0,0,.25)}
.psheet::after{content:'';position:absolute;inset:0;pointer-events:none;
 background:radial-gradient(66% 58% at 12% 90%,color-mix(in srgb,var(--ink) 15%,transparent),transparent 66%),radial-gradient(58% 46% at 88% 6%,color-mix(in srgb,#fff9ea 34%,transparent),transparent 72%)}
.psheet{box-shadow:inset 0 0 90px color-mix(in srgb,var(--ink) 16%,transparent),inset 0 -18px 40px color-mix(in srgb,var(--ink) 10%,transparent)}
/* A newspaper is the same stock as the quote sheet, laid out as a page: a masthead, rules, a headline
   that takes the push, columns of type, and a foot margin that belongs to the stamp. */
.psheet.np{width:calc(900px * var(--ps,1));max-width:94%;padding:1.048em 1.286em .667em;margin-bottom:.81em}
.np{display:flex;flex-direction:column;gap:.286em}
.npmast{font-family:var(--font-print);font-size:.619em;letter-spacing:0;word-spacing:.12em;text-align:center;color:var(--ink);opacity:.92}
.nprule{height:2px;background:var(--ink);opacity:.7}
.nprule.thin{height:1px;opacity:.4}
.nphead{font-family:var(--font-print);font-weight:700;font-size:1.381em;line-height:1.16;text-align:center;color:var(--ink);transform-origin:50% 50%}
.npdeck{font-family:var(--font-print);font-size:.5em;line-height:1.5;text-align:center;color:color-mix(in srgb,var(--ink) 74%,transparent)}
.npbody{display:flex;gap:.619em;align-items:flex-start;flex:1;min-height:0;overflow:hidden}
.npbody p{flex:1;margin:0;font-family:var(--font-print);font-size:.357em;line-height:1.8;text-align:justify;color:color-mix(in srgb,var(--ink) 84%,transparent)}
/* The stamp's own band at the foot of the page: it can never land on a line of type. */
.npfoot{display:flex;align-items:center;justify-content:flex-end;height:3.095em;padding-inline-end:.381em}
.npfoot .stampbox{width:auto}
/* A receipt is the same stock cut narrow and fed out of a printer: a slot at the top, the slip
   hanging under it, and each line printing under a print head that moves down the paper. */
.rcptwrap{display:flex;flex-direction:column;align-items:center;transform:rotate(.5deg)}
.rcptslot{position:relative;z-index:2;width:566px;height:18px;border-radius:3px;
 background:linear-gradient(#3a332c,#0d0b09);box-shadow:inset 0 -2px 0 rgba(255,255,255,.09),0 2px 6px rgba(0,0,0,.6)}
.rcptlip{position:relative;z-index:2;width:566px;height:10px;
 background:linear-gradient(rgba(0,0,0,.42),rgba(0,0,0,0))}
.rcpt{position:relative;width:560px;padding:24px 34px 18px;overflow:hidden;margin-top:-4px;
 background:linear-gradient(#fdf8ea,#f2ead8);color:#1b1713;box-shadow:0 18px 44px rgba(0,0,0,.45)}
.rcpt::after{content:'';position:absolute;inset:0;pointer-events:none;
 background:radial-gradient(62% 42% at 6% 98%,rgba(27,23,19,.08),transparent 70%),
  radial-gradient(44% 34% at 92% 4%,rgba(255,255,255,.5),transparent 74%),
  repeating-linear-gradient(90deg,rgba(27,23,19,.028) 0 1px,transparent 1px 3px)}
.rcpttear{width:560px;height:10px;background:#f2ead8;margin-top:-1px;
 -webkit-mask:repeating-conic-gradient(from -45deg at 50% 0,#000 0 25%,transparent 0 50%) 0 0/11px 10px;
 mask:repeating-conic-gradient(from -45deg at 50% 0,#000 0 25%,transparent 0 50%) 0 0/11px 10px}
.rshop{font-family:var(--font-print);font-weight:700;font-size:27px;text-align:center;letter-spacing:0}
.rsub{font-family:var(--font-print);font-size:13px;text-align:center;opacity:.6;margin-top:2px}
.rrule{border-top:1px dashed rgba(27,23,19,.45);margin:12px 0}
.rline{display:flex;align-items:baseline;gap:10px;font-family:var(--font-print);font-size:19px;line-height:1.62}
.rline .rl{flex:0 0 auto}
.rline .rd{flex:1 1 auto;border-bottom:2px dotted rgba(27,23,19,.32);transform:translateY(-6px)}
.rline .rv{flex:0 0 auto;font-variant-numeric:tabular-nums}
.rline.rtotal{font-weight:700;font-size:23px}
.rnote{font-family:var(--font-print);font-size:14px;text-align:center;opacity:.66;margin-top:14px}
/* A line that throws: the panel types, the failing line is marked where it stands, and the machine's
   complaint arrives under it. */
.cewrap{display:flex;flex-direction:column;align-items:center;gap:22px}
.cewrap .panel{width:820px}
.cpre{padding:22px 26px;direction:ltr;text-align:left;font-family:var(--font-type);font-size:17px;line-height:1.85}
.cline{white-space:pre;padding:0 8px;margin:0 -8px;border-radius:4px;transition:none}
.cline.cfl{background:color-mix(in srgb,var(--bad) 16%,transparent);text-decoration:underline wavy var(--bad);text-underline-offset:5px}
.cewrap .errbox{width:820px}
/* The machine's complaint is an Arabic sentence: it reads right to left, in the print face, even
   though the code above it is Latin and left to right. */
.cewrap .errbox .ed{direction:rtl;text-align:right;font-family:var(--font-print);font-size:20px}
.cewrap .errbox .eh{direction:rtl}
/* A terminal is the one scene that is a window and not a sheet: a title bar, a prompt, and lines
   that arrive as the machine finishes them. */
.term{width:840px;border-radius:14px;background:#0e1113;border:1px solid rgba(255,255,255,.09);
 box-shadow:0 34px 80px rgba(0,0,0,.65);overflow:hidden}
.termbar{display:flex;align-items:center;gap:8px;padding:13px 16px;background:#171b1e;
 border-bottom:1px solid rgba(255,255,255,.07)}
.termdot{width:11px;height:11px;border-radius:50%;background:#3c434a}
.termtitle{margin-inline-start:12px;font-family:var(--font-print);font-size:14px;color:#98a3ad}
.termbody{padding:24px 26px;min-height:330px;direction:ltr;text-align:left}
.termcmd{font-family:var(--font-type);font-size:17px;line-height:1.8;color:#d9e0e6;white-space:pre-wrap}
.termcmd .tprompt{color:#7ee787}
.termout{font-family:var(--font-print);font-size:19px;line-height:1.95;color:#b6c0c9;opacity:0}
.termnote{font-family:var(--font-print);font-size:15px;line-height:2;color:#6e7a84;opacity:0}
.tcursor{display:inline-block;width:9px;height:19px;background:#d9e0e6;vertical-align:-3px;margin-inline-start:3px}
/* A monospace Arabic face gives every glyph the same advance, so the joins open up and the word
   falls apart. Pulling the tracking in closes them without changing the face. */
.ptext{font-family:var(--font-print);font-size:44px;line-height:1.58;margin:0;font-weight:400;letter-spacing:.02em;word-spacing:.05em;text-shadow:0 0 .8px color-mix(in srgb,var(--ink) 75%,transparent)}
.ptext{font-size:1em;line-height:1.5;margin:0;font-weight:400;word-break:normal;overflow-wrap:normal;hyphens:none}
.ptext .w{display:inline-block;white-space:nowrap}
.psig{margin-top:.783em;font-size:.548em;opacity:0;letter-spacing:.02em;text-shadow:0 0 .5px color-mix(in srgb,var(--ink) 60%,transparent)}
.pcaret{display:inline-block;width:2px;height:.95em;background:var(--ink);vertical-align:-.12em;margin-inline-start:2px}
.pcipher{display:grid;gap:.07em;margin-top:.783em;font-family:var(--font-print);color:var(--ink);opacity:0;justify-content:start}
.pcipher span{display:flex;align-items:center;justify-content:center;width:1.15em;height:1.15em;font-size:.68em;line-height:1;border:1px solid color-mix(in srgb,var(--ink) 20%,transparent);opacity:0}
/* chrome */
.chrome{position:absolute;top:0;left:0;right:0;z-index:5;padding:34px 64px 46px;background:none}
/* The chrome carries its own ground for the same reason the caption does: white type on pale cloud is
   the least readable thing in a film, and it only ever appears on the frame the chrome belongs to. */
.chrome-row{display:flex;align-items:baseline;gap:14px;justify-content:flex-start;margin:0 0 10px 0;width:100%;max-width:100%}
.head{display:block;font-weight:700;height:auto;color:#fff;margin:0;max-width:100%}
.counter{font-size:20px;color:var(--muted);font-weight:600;direction:ltr}
.sect{display:flex;align-items:center;gap:10px;color:var(--accent-text);font-weight:700;height:auto;position:relative;margin:0;max-width:100%;flex:none}
.sq{width:12px;height:12px;background:var(--accent-text);border-radius:3px;display:inline-block}
.logo{position:absolute;inset-inline-end:0;top:-6px;height:40px;width:96px;object-fit:contain;object-position:left center;display:block}
.prog{position:absolute;bottom:0;left:0;right:0;height:6px;background:color-mix(in srgb,var(--text) 9%,transparent)}
.progfill{height:100%;width:0;background:var(--accent-text);float:right}
.caps{position:absolute;left:0;right:0;bottom:56px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;text-align:center;font-size:34px;font-weight:700;line-height:1.35;color:var(--text);z-index:6;padding:0 40px;pointer-events:none}
.caps .pill{display:block;width:100%;max-width:100%;box-sizing:border-box;padding:.6em 1em;border-radius:calc(12px * var(--bs,1));text-align:center;color:#FFFFFF;background:rgba(0,0,0,.72);-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:none}
.caps .on{color:var(--cap-on,var(--warn-text))}
/* scene layout */
.scene{position:absolute;left:32px;right:32px;top:150px;bottom:150px;display:none;flex-direction:column;justify-content:center;gap:40px;z-index:2}
.bd{position:absolute;inset:0;background-size:cover;background-position:center;z-index:1;display:none;filter:saturate(.62) brightness(.92)}
.clip{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.termchip{position:absolute;left:50%;transform:translateX(-50%);z-index:8;max-width:78%;padding:.36em .95em;border-radius:999px;background:rgba(8,10,14,.82);color:#fff;font-family:var(--font-display);font-weight:700;line-height:1.25;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 10px rgba(0,0,0,.38)}
.credit{font-weight:600;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.85);direction:ltr;z-index:7;padding:2px 10px;border-radius:4px;/* A credit is read over whatever picture happens to be behind it, so it carries its own ground: a scrim of 62% black under white text holds at least 6:1 whatever the photograph does. Four of seven sampled lines failed the 4.5:1 floor without it, the worst at 1.23:1, because white type on a bright sky is not a contrast ratio anyone can read. */background:linear-gradient(90deg,rgba(0,0,0,0) 0%,rgba(0,0,0,.62) 10%,rgba(0,0,0,.62) 100%)}
.shade{position:absolute;inset:0;background:linear-gradient(var(--bg),color-mix(in srgb,var(--bg) 82%,transparent) 50%,var(--bg))}
/* kinetic */
.kin{width:100%;display:flex;gap:22px;flex-wrap:nowrap;white-space:nowrap;justify-content:center;align-items:baseline}
.kw{font-weight:800;display:inline-block;position:relative;color:var(--text);line-height:1.1}.kw.acc{color:var(--accent-text)}
.kw.mkd .kwt{color:var(--marker-text,var(--text))}
.kin{position:relative}
/* The marker is a highlighter, not a rectangle: bright, slightly tilted, painted under the type and
 drawn from the word's leading edge. --accent-soft carries the reference yellow while --accent stays
 an amber the legibility gate accepts. */
.kw>.kwin{display:inline-block;position:relative;will-change:transform,opacity}
.kwin>.kwt{position:relative;z-index:1;font-size:inherit;font-weight:inherit;color:inherit}
.kwin>.mk{position:absolute;z-index:0;inset-inline:-0.05em;bottom:0.06em;height:0.28em;border-radius:2px;
 background:var(--marker,var(--accent));opacity:.94;
 transform:scaleX(var(--mk,0)) skewX(-7deg) rotate(var(--mk-r,0deg));transform-origin:0 50%}
[dir="rtl"] .kwin>.mk{transform-origin:100% 50%}
/* A kicker names the subject above the punch line: small, muted, and never a second copy of the
 caption underneath it. */
/* The label sits on the phrase's own start edge and just above the caps: the line box is not the
 content box, so anchoring to the box floated it a hand's width above the type. */
.kw>.kick,.kin>.kick{position:absolute;inset-inline-start:0;line-height:1;
 color:var(--muted);font-weight:600;letter-spacing:0;white-space:nowrap;opacity:0}
/* The reference's kicker is a bare label: no rule, no bar. The dash that used to live here was a dead
   selector until the kicker moved into the row; a dead rule coming back to life is not a reason to
   keep it. */
/* panels */
.panel{width:100%;background:var(--surface);border:2px solid var(--line);border-radius:20px;overflow:hidden;position:relative;box-shadow:0 20px 60px color-mix(in srgb,var(--text) 14%,transparent)}
.pbar{display:flex;gap:8px;align-items:center;padding:12px 16px;border-bottom:2px solid var(--line);direction:ltr}
.pbar i{width:12px;height:12px;border-radius:50%;display:block}.pbar i:nth-child(1){background:var(--bad)}.pbar i:nth-child(2){background:var(--warn)}.pbar i:nth-child(3){background:var(--pos)}
.pbar b{margin-left:10px;color:var(--muted);font-weight:600;font-size:16px}
.pbar .cnt{margin-left:auto;color:var(--accent-text);font-size:17px;font-weight:700}
/* table */
.rows{padding:10px 8px 6px}
.row{display:grid;grid-template-columns:110px 90px 1fr;min-width:0;padding:11px 12px;border-radius:10px;font-size:18px;color:var(--muted);gap:8px;border:2px solid transparent}
.row span{min-width:0;white-space:nowrap}
.row.hot{background:color-mix(in srgb,var(--warn) 14%,transparent);color:var(--warn-text);border-color:color-mix(in srgb,var(--warn) 45%,transparent)}
.status{padding:6px 18px 18px;font-size:18px;min-height:34px;color:var(--warn-text)}
.bigstat{position:absolute;inset-inline:0;bottom:-2px;text-align:center;padding:16px;background:linear-gradient(transparent,var(--surface) 40%);opacity:0}
.bigstat .v{font-size:64px;font-weight:800;color:var(--bad-text);font-family:var(--font-mono);direction:ltr}.bigstat .v.good{color:var(--pos-text)}
.bigstat .l{font-size:22px;color:var(--muted)}
.bigstat.tight{position:relative;background:none;padding:0}.bigstat.tight .v{font-size:56px}
/* tree */
.treebox{width:100%;position:relative}.treebox svg{display:block;margin:0 auto;width:100%;height:auto}
.query{margin:0 auto 14px;width:fit-content;padding:10px 20px;border:2px solid var(--accent-text);border-radius:12px;color:var(--accent-text);font-size:19px;background:var(--accent-soft)}
/* code */
.code{padding:26px 24px;font-size:27px;line-height:1.7;color:var(--text);white-space:pre;min-height:150px}
.tk.kw{color:var(--tk-kw)}.tk.fn{color:var(--tk-fn)}.tk.id{color:var(--tk-id)}.tk.pl{color:var(--tk-pl)}
.caret{display:inline-block;width:11px;height:24px;background:var(--accent-text);vertical-align:text-bottom;margin-left:3px}
/* bars (originate at the start side, values sit under their label) */
.bars{width:100%;display:flex;flex-direction:column;gap:30px;padding-top:30px}
.blab{font-size:26px;font-weight:700;margin-bottom:10px}
.btrack{height:38px;background:var(--line);border-radius:12px;overflow:hidden;direction:inherit}
.bfill{height:100%;border-radius:12px;background:var(--accent-text)}.bfill.bad{background:var(--bad)}.bfill.good{background:var(--pos)}
.bval{margin-top:10px;font-size:30px;font-weight:800;display:flex;gap:.35em;align-items:baseline}
.bval-num{direction:ltr;unicode-bidi:isolate}
.bval-unit{direction:rtl;unicode-bidi:isolate}
.cnt{display:inline-flex;gap:.28em;align-items:baseline}
.cnt-num{direction:ltr;unicode-bidi:isolate}
.cnt-unit{direction:rtl;unicode-bidi:isolate}.bval.bad{color:var(--bad-text)}.bval.good{color:var(--pos-text)}
/* stat, error, flow, compare, list */
.statcard{text-align:center;opacity:0;padding:44px 10px;border:2px solid var(--line);border-radius:20px;background:var(--surface)}
.statcard .v{font-size:104px;font-weight:800;line-height:1.1}.statcard .l{font-size:30px;color:var(--muted);margin-top:6px}
.statcard.warn .v{color:var(--warn-text)}.statcard.bad .v{color:var(--bad-text)}.statcard.good .v{color:var(--pos-text)}
.errbox{opacity:0;border:3px solid var(--bad);border-radius:18px;background:color-mix(in srgb,var(--bad) 9%,var(--surface));padding:34px 28px;direction:inherit;unicode-bidi:plaintext;text-align:start}
.eh{display:flex;align-items:center;gap:14px;font-size:34px;color:var(--bad-text);unicode-bidi:plaintext}
.eic{width:46px;height:46px;border-radius:50%;background:var(--bad);color:var(--on-bad);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:28px}
.ed{margin-top:18px;font-size:27px;color:var(--text);white-space:nowrap;unicode-bidi:plaintext}
.flow{display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:10px}
.fnode{opacity:0;padding:20px 22px;border:2px solid var(--accent-text);border-radius:16px;font-size:32px;font-weight:700;background:var(--surface);color:var(--text);white-space:nowrap}
.farrow{opacity:0}.farrow svg{width:30px}.farrow path{stroke:var(--accent-text)}
.cmp{display:flex;gap:18px}
.ccol{flex:1;opacity:0;border-radius:18px;padding:30px 18px;background:color-mix(in srgb,var(--text) 12%,transparent);border:2px solid color-mix(in srgb,var(--text) 26%,transparent)}
.ccol.bad{border-color:color-mix(in srgb,var(--bad-text) 55%,transparent)}.ccol.good{border-color:color-mix(in srgb,var(--pos-text) 65%,transparent);background:color-mix(in srgb,var(--text) 12%,transparent)}
.ch{display:flex;align-items:center;gap:8px;font-size:25px;margin-bottom:20px;white-space:nowrap}
.cic{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:21px;flex:none}
.bad .cic{background:var(--bad);color:var(--on-bad)}.good .cic{background:var(--pos);color:var(--on-pos)}
.ci{font-size:24px;color:var(--text);padding:16px 0;border-top:1px solid var(--line);opacity:0}
.ccol.pic{padding:0;overflow:hidden;position:relative;min-height:340px;display:flex;flex-direction:column}
.ccol.pic .ch{padding:16px 18px 12px}
.cimgwrap{flex:1;overflow:hidden;position:relative;min-height:0}
.cimg{position:absolute;left:0;top:0;width:100%;height:auto;display:block}
.lsearch{margin:0 10px 16px;padding:12px 18px;border-radius:12px;background:var(--surface-raised);
 border:2px solid var(--line);color:var(--text);font-size:24px;font-family:var(--font-mono);opacity:0}
.lbody{overflow:hidden}
.listp{padding:22px 16px}.lh{font-size:32px;font-weight:700;color:var(--muted);padding:10px 16px 20px}
.li{display:flex;gap:18px;align-items:center;padding:24px 18px;border-radius:12px;border:2px solid transparent;font-size:32px;color:var(--text);opacity:0;direction:inherit}
.lt{unicode-bidi:isolate;text-align:start}
.ln{width:46px;height:46px;border-radius:10px;background:var(--line);display:flex;align-items:center;justify-content:center;font-size:24px}
`;

export const SCENES_ENGINE_JS = `/* Scene engine prototype. Pure function of t. Contract with the renderer: window.__seek(t), window.__ready. */
${captionFitSource}
(() => {
const PLAN = window.__PLAN__;
// The stage is whatever the render asked for (720p, 1080p, or the prototype's 576x1024), so every
// budget the engine fits text against is read from the element itself rather than from the prototype:
// a constant here made the type smaller on a bigger frame instead of larger, which is the opposite of
// what a kinetic punch needs.
const STAGE_EL = document.getElementById('stage');
const W = (STAGE_EL && STAGE_EL.clientWidth) || 576, H = (STAGE_EL && STAGE_EL.clientHeight) || 1024;
/* How much the drawn layer grows from the 576x1024 it was designed at.
   It was width alone, which is right for a frame with the design's own aspect and wrong for every
   other one: at 1280x720 the words came out at 2.2x while the frame was only 0.7x as tall, so a
   headline took a quarter of the picture and read loud next to a photographic frame. The geometric
   mean of the two axis scales is the same number as before on the design frame and on any frame with
   its aspect, and it is the smaller one on a landscape frame. */
const SCALE = Math.sqrt((W / 576) * (H / 1024));
// A stage drawn at one size and captured at another is cropped, and a cropped frame reads as a
// layout bug in the product: the December plate and figure "clipping" was a 1920x1080 stage
// photographed in a 1280x720 window. The document knows both sizes, so it refuses to play when
// they differ instead of producing a confident wrong picture.
const VIEWPORT_MISMATCH = (Math.abs(window.innerWidth - W) > 1 || Math.abs(window.innerHeight - H) > 1)
  ? { stage: [W, H], viewport: [window.innerWidth, window.innerHeight] }
  : null;
if (VIEWPORT_MISMATCH) {
  window.__STAGE_MISMATCH__ = VIEWPORT_MISMATCH;
  const banner = document.createElement('div');
  banner.id = 'stage-mismatch';
  banner.textContent = 'stage ' + W + 'x' + H + ' vs viewport ' + window.innerWidth + 'x' + window.innerHeight + ' - this capture is cropped';
  banner.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:#7f1d1d;color:#fff;font:700 22px/1.4 monospace;text-align:center;padding:24px';
  document.body.appendChild(banner);
  console.error('[stage] ' + banner.textContent);
}
// Vertical rhythm is a fraction of the frame height, taken from the 720p delivery size so the look
// at the size these videos are actually delivered is unchanged.
const SCENE_INSET_Y = Math.round(H * 0.2083), SCENE_INSET_X = Math.round(W * 0.025);
// Every measurement the paper device carries in px is multiplied by this, so the quote sheet is the
// same fraction of the frame at 720p, 1080p and the prototype. Ornament (hairlines, grain, curl,
// shadows) stays in real px: it reads as print texture at any size.
document.documentElement.style.setProperty('--ps', String(SCALE));
// Boards are drawn in real px against a 720p design. A fixed 46px name inside a box that shrinks
// with the frame is taller than its own box at 720p, so the board clipped its own labels while the
// same board fitted at 1080p. Every board dimension resolves against this factor, taken from the
// 720p delivery size so that size keeps the look it has.
document.documentElement.style.setProperty('--bs', String(H / 720));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ramp = (u, a, d) => clamp((u - a) / d);
const eOut = (x) => 1 - Math.pow(1 - x, 3);
const eInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
${captionGroupSource()}

// Camera moves for a photo backdrop, chosen by scene index so neighbours never repeat: slow push in, pull out, pan left, pan right. Pans start at 1.12x so the edge never shows. Pure functions of progress, like everything else in seek.
const CAMERA = [
  (p) => \`scale(\${1.04 + 0.08 * p})\`,
  (p) => \`scale(\${1.12 - 0.08 * p})\`,
  (p) => \`scale(1.12) translateX(\${(-1 + 2 * p) * 2.5}%)\`,
  (p) => \`scale(1.12) translateX(\${(1 - 2 * p) * 2.5}%)\`,
];
const eBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const AR = (n) => String(n).replace(/\\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
const el = (tag, cls, parent, css) => { const e = document.createElement(tag); if (cls) e.className = cls; if (css) Object.assign(e.style, css); if (parent) parent.appendChild(e); return e; };
const svgEl = (tag, attrs, parent) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) { if (String(attrs[k]).startsWith('var(')) e.style[k] = attrs[k]; else e.setAttribute(k, attrs[k]); } if (parent) parent.appendChild(e); return e; };
const setIn = (e, p, dy = 26, extra = '') => { e.style.opacity = p; e.style.transform = \`translateY(\${(1 - eOut(p)) * dy}px)\${extra}\`; };
// A figure is drawn at the value the narration states, so a value that is not a whole number keeps
// its fraction: Math.round turned 2.5 tons into "3 طن" on 17 Dec, and the card held that wrong number
// for 28 seconds while the voice said two and a half. Integers keep the grouped form (2,300,000).
const fmt = (n) => (Number.isInteger(n) ? Math.round(n) : n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const hash = (n) => { let x = (n * 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; return x >>> 0; };
const NAMES = ['ahmed', 'sara', 'omar', 'mona', 'youssef', 'nour', 'hassan', 'laila', 'karim', 'dina'];

const root = document.getElementById('stage');
/**
 * The term chip's text, or null when the frame must not carry one.
 *
 * Two ways a chip is refused rather than drawn: a scene with no term is a legal no-op, and a chip
 * whose word the caption already says on screen is not drawn at all - the duplication that was
 * removed from the frame last night must not come back through the chip. With the captions off
 * nothing else is on the picture, so the chip cannot duplicate anything and it is drawn.
 */
/* The branded opening: an overlay above the stage for the document's first seconds. It is drawn
   here rather than in a separate clip so the file stays one continuous render, and the plan it
   covers has already been shifted by the same amount, so nothing of scene one is lost. */
const OPEN = window.__OPENING__ || null;
const openNode = OPEN ? document.getElementById('opening') : null;
const openRule = openNode ? openNode.querySelector('.o-rule') : null;
const openBrand = openNode ? openNode.querySelector('.o-brand') : null;
const openTitle = openNode ? openNode.querySelector('.o-title') : null;
// No ground grid on the stage. A 48px lattice at 5 percent ink used to sit under everything and
// read as texture on a flat ground, but it is painted over the plate as well: measured on a
// delivered film it added 3 luma in both directions at an exact 48px period, invisible on a
// bright photograph and a visible lattice on a dark one. The stage keeps its radial ground.
const DIR = PLAN.direction === 'rtl' ? 1 : -1; // +1: things enter from the right (start side) in RTL
/* The energy the project is drawn at, from what the narration is about. A mournful scene pushes and
   enters slowly and lingers on its exits; a bright one snaps. One multiplier for the whole document,
   so the boards, the push and the fade share a tempo instead of each kind inventing its own. */
const ENERGY = { mournful: 0.55, tense: 0.8, clinical: 1, bright: 1.35, neutral: 1 };
const E = ENERGY[PLAN.register] || 1;

/* ---------- persistent chrome ---------- */
const chrome = el('div', 'chrome', root);
const head = el('div', 'head', chrome);
const topic = el('div', 'topic', head); topic.textContent = PLAN.topic;
/* No scene counter on the picture. A film that goes to a channel is a finished composition, not a
   preview: Ali, 17 Dec, saw ٠١/٩ burned into the corner of a delivered video and called it what it
   is. The section chip and the progress rule still say where the film is; an index of scenes does
   not belong to a viewer. */
// The mark is pinned to the physical right corner. Keep both directions clear by
// reserving that side of the header, using the actual loaded font's mark width.
let channelMark = document.getElementById('channel-mark');
/* A title drawn twice is not identity. The corner mark is derived from the project's name, and a
   project whose only name is its title hands the same words to the mark as the chrome title above
   it: Ali, 17 Dec, "the title appears twice at the top". Same rule as the term chip - words the
   frame already says are not drawn again - and it applies to identities stored before the rule,
   which is why it lives here as well as at the derivation. */
const wordsOf = (x) => Array.from(String(x == null ? '' : x)).filter((ch) => /[\\p{L}\\p{N} ]/u.test(ch)).join('').replace(/\\s+/g, ' ').trim().toLowerCase();
const topicWords = wordsOf(PLAN.topic);
const markWords = wordsOf(channelMark ? channelMark.textContent : '');
// The mark is cut to its first words, so a long title arrives as the start of the title: a mark that
// is a prefix of the title is the same duplicate, shortened.
// Only while the title is actually drawn. The header was removed - the film has no title band - and
// this rule kept running: on a film whose mark and title are the same words it deleted the only
// channel identity on the frame, to avoid a duplicate that was no longer there. The intent is still
// right, so the rule asks whether the title reached the frame instead of being deleted, and it will
// work again the day a title comes back.
const titleDrawn = !!(head && head.parentNode);
if (titleDrawn && channelMark && markWords && (topicWords === markWords || topicWords.indexOf(markWords + ' ') === 0)) { channelMark.remove(); channelMark = null; }
head.style.cssText = 'gap:12px;height:auto;min-height:34px';
// The title and the chip belong to the film, not to every frame: they show on the first scene and clear.
// The channel mark shows once, on the last. Nothing else is chrome, so nothing else has to be read.
const chromeForScene = (index, total) => { const first = index === 0; head.style.opacity = first ? '1' : '0'; if (channelMark) { channelMark.style.opacity = '0.85'; channelMark.style.position = 'absolute'; channelMark.style.top = Math.round(12 * SCALE) + 'px'; channelMark.style.right = Math.round(12 * SCALE) + 'px'; channelMark.style.width = Math.round(W * 0.066) + 'px'; channelMark.style.zIndex = '9'; } };
topic.style.cssText = 'min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.15';
const fitTopic = () => {
  if (channelMark) head.style.paddingRight = Math.max(0, Math.ceil(head.getBoundingClientRect().right - channelMark.getBoundingClientRect().left + 14 * SCALE)) + 'px';
  // The title is type on a film, so it scales with the frame like every other piece of type here. It
  // used to be a fixed 24px with a 14px floor, which made it the same size at 720 and at 1080: on
  // 19 Dec the glyphs measured 26px of ink tall and 155px wide at both, so a 1080 film carried a
  // 720 title. SCALE is the frame's own measure, and the floor scales with it.
  let size = Math.round(126 * SCALE);
  const min = Math.round(70 * SCALE);
  topic.style.fontSize = size + 'px';
  // Keep all the words. At ordinary render sizes the planned title fits in at most
  // two lines; an old title outside that budget is never clipped at render time.
  const tooTall = () => topic.scrollHeight > Math.ceil(2 * parseFloat(getComputedStyle(topic).lineHeight));
  while (tooTall() && size > min) topic.style.fontSize = --size + 'px';
  topic.dataset.fit = tooTall() ? 'legacy-overflow' : 'two-lines';
};
fitTopic();
document.fonts.ready.then(fitTopic);
if (channelMark) new ResizeObserver(fitTopic).observe(channelMark);
const sect = el('div', 'sect', chrome);
if (window.__LOGO__) { const lg = el('img', 'logo', sect); lg.src = window.__LOGO__; } const sectText = el('span', '', sect);
const prog = el('div', 'prog', root); const progFill = el('div', 'progfill', prog);
const caps = el('div', 'caps', root); const capPill = el('div', 'pill', caps); let capKey = '';
// The ground look: the picture carries the frame, the words are a label rather than a band, and a
// drawing appears only where the sentence is explaining something. Off unless the plan asks for it.
const LOOK_GROUND = PLAN.look !== 'band';
// The band was the largest object on every frame: full width, dark plate, centred. In the ground look the
// same words, on the same timings, are one small line in the lower third with no plate - the picture is
// the frame and the words are a label on it. The caption itself is untouched: same words, same highlight.
if (LOOK_GROUND) {
  const groundStyle = document.createElement('style');
  groundStyle.textContent = '.caps{background:none !important;box-shadow:none !important;justify-content:flex-start !important;'
    + 'align-items:flex-start !important;text-align:right !important;padding:0 26px 34px 26px !important;font-size:22px !important}'
    + '.caps .pill{background:none !important;box-shadow:none !important;padding:0 !important;text-align:right !important;'
    + 'max-width:64% !important;white-space:normal !important;text-shadow:0 1px 6px rgba(0,0,0,.65)}'
    + '.prog{display:none !important}';
  (document.head || document.documentElement).appendChild(groundStyle);
}
const EXPLAINS = /(سبب|السبب|لأن|لان|عشان|علشان|يعني|معناها|أكتر من|اكتر من|أقل من|اقل من|ضعف|نسبة|في المية|٪|بالمية|خطوات|مراحل|عملية|بيتحول|يتحول|بيمتص|بينعكس|بينكسر|بيتشتت|كل ما|لما|بسبب|نتيجة|الفرق|مقارنة|أول|تاني|تالت)/u;
const explainsScene = (sc) => EXPLAINS.test(String(sc.narration || ''));
if (LOOK_GROUND) { caps.style.display = 'none'; }
// The chrome is not a band across the top: the title and the chip are the caption column's first
// two lines, inside the ground the caption already draws. No second background, and the
// photograph keeps the top of the frame. The space is reserved on every frame, so the ground
// cannot jump between the frame that carries the title and the frames that do not.
// The film has no title and no chip. The spec's only static element is the watermark: no header, no
// band, no episode number. What was the head is a per-scene claim or nothing at all, so the row is
// built and never placed.
if (chrome.parentNode) chrome.remove();
// The band is measured in the same units as the rest of the frame. It used to be a fixed 34px type
// on a fixed 56px floor at every size, so the band took 122px of a 720p frame and the same 122px of
// a 1080p one: the column above it lost a sixth of its height at 720p and an eleventh at 1080p, and
// every size derived from that column came out non-proportional between the two.
// 24px at 720p: captionFontSize(H) is 0.0333 of the height, set by the spec's ink band (3.3-3.7% of
// frame height). The old 45px here was 0.0625 of the height and drew ink at 6.94%, twice the band; it
// is a comment the code stopped following, and reading it as the design size costs a round trip.
const CAP_FS = captionFontSize(H), CAP_BOTTOM = Math.round(H * 0.105), CAP_MIN = captionMinFontSize(H);
/* A reserved strip under the picture is the caption's own room: the words sit in the middle of it and
   the strip's height is where the picture stopped. Over the picture the pill floats above the bottom
   edge instead. Both read the same number, so the two can never disagree. */
const CAP_BAND = Number(window.__CAP_BAND__ || 0);
const hideNamesIfCaptioned = () => {
  if (window.__NO_NAMES__ || !document.querySelector('.caps')) return;
  window.__NO_NAMES__ = true;
  const noNames = document.createElement('style');
  noNames.textContent = '.brd-name{display:none !important}';
  document.head.appendChild(noNames);
};
caps.style.fontSize = CAP_FS + 'px';
// The title takes the caption's own size and the chip a step under it, so the two lines read as the
// top of the same column rather than as chrome that happens to sit above it.
// One line, not two: the title and the chip share a baseline, so the chrome takes 28px of the band
// instead of 90 and the photograph keeps the room above it. The band's own height is unchanged.
head.style.fontSize = Math.round(H * 0.0444) + 'px'; sect.style.fontSize = Math.round(H * 0.0278) + 'px';
if (CAP_BAND > 0) {
  // The layout is stated in the frame's own pixels: one right margin, the credit 40px above the bottom,
  // the caption 22px above the credit, and the type right-aligned to that margin so a long caption grows
  // toward the margin instead of into anything.
  const fadeH = Math.round(H * 0.39);
  // The caption's zone and the picture's foot are the same number now.
  //
  // They were two: the zone was 39% of the frame and the reserved strip the picture stopped at was
  // 19%, so on a 720p frame the caption's first line sat 141px inside the drawing - the comparison's
  // red column covered the words, and the band-shaped black areas were really the strip showing
  // through where the drawing stopped short. One number decides both, and the ground look's single
  // line sits at the top of it rather than in the middle of the picture.
  const capsH = LOOK_GROUND ? CAP_BAND : fadeH;
  caps.style.bottom = '0px'; caps.style.height = capsH + 'px';
  // The document is RTL, so the cross axis runs right to left: flex-start puts the column against the
  // right margin, which is where the title already sits.
  caps.style.flexDirection = 'column'; caps.style.justifyContent = 'flex-end'; caps.style.alignItems = 'center';
  caps.style.textAlign = 'center';
  caps.style.padding = '0 ' + Math.round(64 * (W / 1280)) + 'px ' + Math.round(H * 0.046) + 'px';
  caps.style.maxWidth = '100%';
  capPill.style.maxWidth = Math.round(W * 0.70) + 'px';
  // The gradient is fully opaque at the caption's top edge and stays opaque below it, then ramps to
  // transparent over the rest: the type always sits on the ground, the ramp is long, and there is no edge
  // anywhere because the only boundary is where the gradient is already opaque.
  caps.style.background = 'linear-gradient(180deg,rgba(0,0,0,0) 0%,rgba(0,0,0,0.30) 26%,rgba(0,0,0,0.72) 44%,rgba(0,0,0,0.97) 53%,rgba(0,0,0,0.97) 100%)';
}
else { caps.style.bottom = CAP_BOTTOM + 'px'; }
/* The caption must never touch the frame edge: shrink the type until the pill fits the safe width, and wrap to a second line only when it still does not. */
function fitCaps() { const avail = (root.clientWidth || W) - 2 * 40 * SCALE - 2 * 30 * SCALE; let fs = CAP_FS; caps.style.fontSize = fs + 'px'; capPill.style.whiteSpace = 'nowrap'; capPill.style.width = ''; capPill.style.maxWidth = avail + 'px'; let guard = 0; const step = captionFontStep(H); while (capPill.scrollWidth > avail && fs > CAP_MIN && guard++ < 30) { fs -= step; caps.style.fontSize = fs + 'px'; } if (capPill.scrollWidth > avail) { capPill.style.whiteSpace = 'normal'; capPill.style.width = avail + 'px'; } return { fs, wrapped: capPill.style.whiteSpace === 'normal', width: capPill.scrollWidth, avail }; }
/* A clip backdrop is a video, and a video frame is not ready when currentTime is set. Every seek
   that moved one is collected here so the renderer can wait before it screenshots. */
const CLIP_SEEKS = [];

/* The look the project was drawn in, read once from the theme the page carries. The paper look is a
   printed sheet, and a highlighter stroke is part of that look rather than a per-scene decision, so
   the engine draws it on the accent word without the plan asking. Every other look leaves the accent
   word in its accent colour, which is what every plan before the presets got. */
const LOOK = (getComputedStyle(document.documentElement).getPropertyValue('--look') || '').trim();

/* ---------- components: build(props, ctx) -> { el, update(u) } ---------- */
const C = {};

C.kinetic = (props, ctx) => {
  const box = el('div', 'kin', null);
  // The plan can still say no on the paper look: an explicit false is how one scene opts out.
  const withMarker = props.marker === true || (props.marker !== false && LOOK === 'paper');
  const accentIndex = props.words.findIndex((w) => w.accent);
  const markerIndex = accentIndex >= 0 ? accentIndex : props.words.length - 1;
  // A kicker names the subject above the punch line, for as long as the scene runs: it sits in the
  // row box rather than inside a word, so a word handing over to the next cannot take it with it.
  const px = Math.round(props.size * SCALE);
  // A highlighter is a stroke under the word, never through it. Where "under" is depends on the word:
  // a final ه tail or the dots of a medial ي hang below the baseline, and the line box bottom is not
  // the ink bottom. So the band is placed from the word's own ink box, measured with the same face at
  // the same size, rather than from an em offset that happens to suit one word and cut another.
  const mkInkBox = (node, size) => {
    // Read the baseline, do not compute it. A zero-height inline-block sits with its bottom margin
    // edge on the baseline, so its rect bottom is where the type actually sits in this element - with
    // whatever face is loaded at this moment. A baseline derived from font metrics is arithmetic
    // about a face that may not be the one on screen, and it put this band under the word twice.
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    node.parentNode.insertBefore(probe, node);
    const probeBottom = probe.getBoundingClientRect().bottom;
    probe.remove();
    const host = node.parentElement;
    const box = host.getBoundingClientRect();
    if (!box.height) return null;
    // The row is fitted with a transform, so a screen pixel is not a local one: divide by the scale
    // the element is actually drawn at before writing a local top.
    const scale = host.offsetWidth ? box.width / host.offsetWidth : 1;
    const baseline = (probeBottom - box.top) / (scale || 1);
    // A swipe, not a sticky note: about a third of the fitted size tall, crossing the lower third of
    // the letter bodies with the word drawn on top, so the ink and its descenders sit on the stroke.
    return { top: baseline - size * 0.18, height: Math.round(size * 0.30) };
  };
  const kickSize = Math.round(Math.max(16, Math.min(20, px * 0.22)) * SCALE);
  let kickEl = null;
  const spans = props.words.map((w, i) => {
    const marked = withMarker && i === markerIndex;
    const s = el('span', 'kw' + (w.accent ? ' acc' : '') + (marked ? ' mkd' : ''), box, { fontSize: px + 'px' });
    // The word's entrance lives on this inner box, not on the span, so the kicker above it can stay
    // put while the word hands over: opacity on the span would have taken the label with it.
    const win = el('i', 'kwin', s);
    // The kicker lives in the row, not in a word: it names the phrase, so it must outlive any one word's
    // entrance. Its position comes from the row's own start edge each seek.
    if (i === 0 && props.kicker) { kickEl = el('span', 'kick', box); kickEl.textContent = props.kicker; kickEl.style.fontSize = kickSize + 'px'; kickEl.style.bottom = Math.round(px * 1.14) + 'px'; }
    // The marker sits inside the word's own box, so its width is the measured word and never a
    // percentage of the frame. Its tilt comes from a hash of the word index and never Math.random:
    // a preview seek has to land on the same frame the render does.
    const mk = marked ? el('i', 'mk', win) : null;
    if (mk) { mk.style.setProperty('--mk-r', (-1.5 + (((i * 37) % 5) - 2) * 0.3).toFixed(2) + 'deg'); mk.style.left = '0'; mk.style.right = '0'; }
    const tx = el('b', 'kwt', win); tx.textContent = w.text;
    return { s, win, mk, at: ctx.T(w.at), text: w.text };
  });
  // The phrase accumulates: every word stays on screen once it is spoken, so the line builds to the
  // whole phrase the way the reference does, and a three-word line ends as three words rather than
  // one. The row is fitted to the full phrase at load (fitAll measures every word, spoken or not), so
  // it shrinks to the longest the phrase ever gets and never overflows as the words arrive.
  //
  // The row is also reserved at that width: an unspoken word is hidden with visibility, not with
  // display, so it holds its place from the first frame. Hiding it with display collapsed the row to
  // the spoken words, and the flex centring re-centred the line on every arrival - which slid the
  // words already on screen sideways on each beat. Reserved, the only thing that moves is the word
  // arriving.
  spans.forEach((span) => { span.out = null; });
  return { el: box, fitRow: true, update(u) { spans.forEach(({ s, win, mk, at, out, text }, i) => {
    // Measured on the first update, when the embedded face is loaded: metrics taken before it loads
    // describe the fallback face and would put the band in the wrong place.
    // Re-measured every update, not latched on the first one: the face can load after the first
    // seek, and a band placed against the fallback face stays wrong for the rest of the render.
    if (mk) {
      const ink = mkInkBox(win.querySelector('.kwt') || win, px);
      if (ink) {
        mk.style.top = Math.round(ink.top) + 'px';
        mk.style.bottom = 'auto';
        mk.style.height = ink.height + 'px';
      }
    }
    const p = ramp(u, at - 0.05, 0.38); const q = out === null ? 0 : ramp(u, out - 0.18, 0.26);
    const live = clamp(p * 2) * (1 - q); const beat = ramp(u, at + 0.5, 0.55);
    const thump = beat > 0 && beat < 1 ? 1 + 0.05 * Math.sin(Math.PI * beat) : 1;
    // The whole line is on the frame from its first frame; only the emphasis waits for the word. A row
    // that appeared word by word opened its scene on a bare ground, and the renderer's opening-frame
    // check measured the film's own first scene at 0.00% and refused it.
    const said = live;
    win.style.opacity = (0.55 + 0.45 * said) * (1 - q); win.style.transform = 'scale(' + ((0.7 + 0.3 * eBack(p)) * thump).toFixed(3) + ') translateY(' + ((1 - eOut(p)) * 18 * SCALE - q * 14 * SCALE).toFixed(1) + 'px)'; win.style.filter = 'blur(' + ((1 - p) * 3 + q * 6).toFixed(2) + 'px)';
    // The stroke is drawn on the accent word's own cue, 0.35s, and stops at the word's box edge.
    if (mk) mk.style.setProperty('--mk', eOut(ramp(u, at + 0.06, 0.35)).toFixed(3));
    // An unspoken word keeps its space and stays out of sight: the row is the phrase's final width
    // from the first frame, so the words already spoken never move when the next one arrives.
    s.style.visibility = (1 - q) > 0.02 ? 'visible' : 'hidden';
  });
    if (kickEl) {
      kickEl.style.opacity = ramp(u, (spans[0] ? spans[0].at : 0) - 0.5, 0.4).toFixed(3);
      // Pin the label to the phrase's start edge. Layout geometry, not client rects: a word that is
      // still scaling in has a transformed rect, and the label must sit where the word will come to
      // rest, not where its first frame happens to be. The edge comes from the whole row, not from
      // the words spoken so far, so the label does not walk as the phrase builds.
      const edge = DIR === 1
        ? Math.max(...spans.map((sp) => sp.s.offsetLeft + sp.s.offsetWidth))
        : Math.min(...spans.map((sp) => sp.s.offsetLeft));
      if (DIR === 1) { kickEl.style.right = Math.round(box.clientWidth - edge) + 'px'; kickEl.style.left = 'auto'; }
      else { kickEl.style.left = Math.round(edge) + 'px'; kickEl.style.right = 'auto'; }
    }
  } };
};

C.table = (props, ctx) => {
  const panel = el('div', 'panel', null);
  const bar = el('div', 'pbar', panel);
  [0, 1, 2].forEach(() => el('i', '', bar));
  const ttl = el('b', 'mono', bar); ttl.textContent = props.title;
  const cnt = el('span', 'mono cnt', bar);
  // The count is a number and a word, and they read in different directions: the digits left to right,
  // the word in the film's own. One ltr run put the Arabic word on the right of its digits.
  const cntNum = el('span', 'cnt-num', cnt); const cntUnit = el('span', 'cnt-unit', cnt);
  // The row itself has to run in the film's direction: .mono pins ltr, so a flex row laid the digits
  // first from the left and put the Arabic word on their right, where an Arabic reader meets it first.
  cnt.style.direction = PLAN.language === 'ar' ? 'rtl' : 'ltr';
  const rowsBox = el('div', 'rows mono', panel);
  const N = 8; const rows = [];
  for (let i = 0; i < N; i++) { const r = el('div', 'row', rowsBox); rows.push({ r, a: el('span', 'c1', r), b: el('span', 'c2', r), c: el('span', 'c3', r) }); }
  const status = el('div', 'status mono', panel);
  const stat = el('div', 'bigstat', panel);
  const sv = el('div', 'v', stat); const sl = el('div', 'l', stat); sl.textContent = props.finalStat.label; sv.textContent = props.finalStat.value;
  const tEnter = ctx.T(props.enterAt), s0 = ctx.T(props.scanFrom), s1 = ctx.T(props.scanTo);
  return { el: panel, update(u, dur) {
    const pe = ramp(u, tEnter - 0.1, 0.5); setIn(panel, pe, 40);
    const count = props.total * eOut(ramp(u, tEnter, 1.0)); cntNum.textContent = fmt(count); cntUnit.textContent = PLAN.language === 'ar' ? 'صف' : 'rows';
    const scan = ramp(u, s0, s1 - s0); const cur = Math.max(1, Math.floor(1 + scan * (props.total - 1)));
    rows.forEach((o, i) => { const id = cur + i - 2; const live = u >= s0; const hot = i === 2 && live;
      const shown = live ? Math.max(1, id) : i + 1;
      o.a.textContent = fmt(shown); const h = hash(shown); o.b.textContent = NAMES[h % NAMES.length]; o.c.textContent = NAMES[h % NAMES.length] + (h % 997) + '@mail.com';
      o.r.className = 'row' + (hot ? ' hot' : ''); });
    status.textContent = u >= s0 ? (PLAN.language === 'ar' ? \`فحص الصف \${fmt(cur)} / \${fmt(props.total)}\` : \`scanning row \${fmt(cur)} / \${fmt(props.total)}\`) : '';
    
    const ps = ramp(u, s1 + 0.05, 0.35); stat.style.opacity = ps; stat.style.transform = \`scale(\${0.85 + 0.15 * eBack(ps)}) translateX(\${Math.sin(ps * 22) * (1 - ps) * 8}px)\`;
  } };
};

C.tree = (props, ctx) => {
  const box = el('div', 'treebox', null);
  const q = el('div', 'query mono', box); q.textContent = props.query;
  const svg = svgEl('svg', { viewBox: '0 0 520 325', width: 520, height: 325 }, box);
  // layout: root, 3 mids, 6 leaves. index: 0 root, 1..3 mids, 4..9 leaves
  const nodes = [ [260, 40], [100, 150], [260, 150], [420, 150], [65, 290], [135, 290], [225, 290], [295, 290], [385, 290], [455, 290] ];
  const kids = { 0: [1, 2, 3], 1: [4, 5], 2: [6, 7], 3: [8, 9] };
  const labels = ['M', 'A–F', 'G–P', 'Q–Z', 'A', 'D', 'G', 'L', 'Q', 'T'];
  const edges = []; const drawT = ctx.T(props.drawAt);
  Object.entries(kids).forEach(([p, cs]) => cs.forEach((c) => { const [x1, y1] = nodes[p], [x2, y2] = nodes[c]; const len = Math.hypot(x2 - x1, y2 - y1);
    const l = svgEl('line', { x1, y1: y1 + 20, x2, y2: y2 - 20, stroke: 'var(--line)', 'stroke-width': 3, 'stroke-linecap': 'round' }, svg); const L = Math.hypot(x2 - x1, y2 - y1 - 40);
    l.style.strokeDasharray = L; edges.push({ l, L, level: p == 0 ? 0 : 1, p: +p, c }); }));
  const hl = props.path; // node chain root -> mid -> leaf
  const hlSegs = [];
  for (let i = 0; i < hl.length - 1; i++) { const [x1, y1] = nodes[hl[i]], [x2, y2] = nodes[hl[i + 1]]; const L = Math.hypot(x2 - x1, y2 - y1 - 40);
    const l = svgEl('line', { x1, y1: y1 + 20, x2, y2: y2 - 20, stroke: 'var(--accent-text)', 'stroke-width': 5, 'stroke-linecap': 'round' }, svg); l.style.strokeDasharray = L; hlSegs.push({ l, L }); }
  const nodeEls = nodes.map(([x, y], i) => { const g = svgEl('g', {}, svg); const leaf = i >= 4; const w = leaf ? 60 : 110;
    const r = svgEl('rect', { x: x - w / 2, y: y - 20, width: w, height: 40, rx: 10, fill: 'var(--surface)', stroke: 'var(--line)', 'stroke-width': 2 }, g);
    const t = svgEl('text', { x, y: y + 6, 'text-anchor': 'middle', fill: 'var(--text)', 'font-size': 17, style: 'font-family:var(--font-mono)' }, g); t.textContent = labels[i]; return { g, r, i, level: i == 0 ? 0 : i < 4 ? 1 : 2 }; });
  const dot = svgEl('circle', { r: 9, fill: 'var(--accent-text)' }, svg);
  const stat = el('div', 'bigstat tight', box); const sv = el('div', 'v good', stat); sv.textContent = props.statValue; const sl = el('div', 'l', stat); sl.textContent = props.statLabel;
  const searchT = ctx.T(props.searchAt);
  // path polyline for travelling dot
  const pts = hl.map((i) => nodes[i]); const segLens = hlSegs.map((s) => s.L);
  return { el: box, update(u) {
    setIn(box, ramp(u, 0, 0.5), 20);
    const qp = ramp(u, drawT - 0.5, 0.45); q.style.opacity = qp; q.style.transform = \`translateY(\${(1 - eOut(qp)) * -16}px)\`;
    nodeEls.forEach((n) => { const p = ramp(u, drawT + n.level * 0.35, 0.4); n.g.style.opacity = p; n.g.style.transformOrigin = \`\${nodes[n.i][0]}px \${nodes[n.i][1]}px\`; n.g.style.transform = \`scale(\${0.6 + 0.4 * eBack(p)})\`; });
    edges.forEach((e) => { const p = eInOut(ramp(u, drawT + 0.1 + e.level * 0.35, 0.45)); e.l.style.strokeDashoffset = e.L * (1 - p); });
    // travel: per segment 0.55s starting at searchT
    let cum = 0; let pos = null;
    hlSegs.forEach((s, i) => { const p = eInOut(ramp(u, searchT + i * 0.6, 0.55)); s.l.style.strokeDashoffset = s.L * (1 - p);
      if (p > 0 && p < 1 || (i === hlSegs.length - 1 && p >= 1) || (i === 0 && p > 0 && pos === null)) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]; pos = [x1 + (x2 - x1) * p, y1 + 20 + (y2 - y1 - 40) * p]; } });
    if (pos) { dot.setAttribute('cx', pos[0]); dot.setAttribute('cy', pos[1]); dot.style.opacity = 1; } else dot.style.opacity = 0;
    const lastT = searchT + (hl.length - 1) * 0.6 + 0.5;
    const leaf = nodeEls[hl[hl.length - 1]]; const lp = ramp(u, lastT, 0.3); leaf.r.style.fill = lp > 0 ? 'var(--accent-text)' : 'var(--surface)'; leaf.r.style.stroke = lp > 0 ? 'var(--accent-text)' : 'var(--line)';
    leaf.g.querySelector('text').style.fill = lp > 0 ? 'var(--on-accent)' : 'var(--text)';
    nodeEls.slice(0, 1).concat(hl.slice(1, -1).map((i) => nodeEls[i])).forEach((n, k) => { const pp = ramp(u, searchT + k * 0.6 + 0.3, 0.2); if (pp > 0) { n.r.style.stroke = 'var(--accent-text)'; } });
    const sp = ramp(u, lastT + 0.2, 0.4); stat.style.opacity = sp; stat.style.transform = \`scale(\${0.85 + 0.15 * eBack(sp)})\`;
  } };
};

C.code = (props, ctx) => {
  const panel = el('div', 'panel codep', null);
  const bar = el('div', 'pbar', panel); [0, 1, 2].forEach(() => el('i', '', bar));
  const t = el('b', 'mono', bar); t.textContent = 'SQL';
  const body = el('pre', 'mono code', panel);
  const total = props.lines.reduce((n, ln) => n + ln.reduce((m, [s]) => m + s.length, 0), 0);
  const segs = []; props.lines.forEach((ln, li) => { ln.forEach(([s, cls]) => { const sp = el('span', 'tk ' + cls, body); segs.push({ sp, s }); }); if (li < props.lines.length - 1) segs.push({ sp: body.appendChild(document.createTextNode('\\n')), s: '\\n', nl: true }); });
  const caret = el('span', 'caret', body);
  const a = ctx.T(props.typeFrom), b = ctx.T(props.typeTo);
  return { el: panel, update(u) {
    setIn(panel, ramp(u, 0, 0.5), 30);
    let n = Math.floor(total * eInOut(ramp(u, a, b - a))); let drawn = 0;
    segs.forEach((g) => { if (g.nl) return; const take = clamp(n - drawn, 0, g.s.length); g.sp.textContent = g.s.slice(0, take); drawn += g.s.length; });
    caret.style.opacity = (Math.floor(u * 2.5) % 2 === 0 || n < total) ? 1 : 0;
  } };
};

C.bars = (props, ctx) => {
  const box = el('div', 'bars', null); const g = ctx.T(props.growAt);
  const rows = props.rows.map((r, i) => { const row = el('div', 'brow', box); const lab = el('div', 'blab', row); lab.textContent = r.label;
    const track = el('div', 'btrack', row); const fill = el('div', 'bfill' + (r.tone ? ' ' + r.tone : ''), track); const val = el('div', 'bval mono' + (r.tone ? ' ' + r.tone : ''), row); const valNum = el('span', 'bval-num', val); const valUnit = el('span', 'bval-unit', val); return { r, row, fill, val, valNum, valUnit }; });
  const max = Math.max(...props.rows.map((r) => r.value));
  return { el: box, update(u) { rows.forEach((o, i) => { // The rows are on screen within a third of a second; only the growth waits for its word, so the\n    // first thing the eye meets in this scene is never a near-black frame.\n    const pe = ramp(u, Math.min(g - 0.4, 0.05) + i * 0.1, 0.3); setIn(o.row, pe, 24);
    const p = eOut(ramp(u, g + 0.2 + i * 0.5, 0.9)); const frac = Math.max(o.r.value / max, 0.012);
    const settle = ramp(u, g + 0.2 + i * 0.5 + 0.9, 0.55); const over = settle > 0 ? 1 + 0.035 * Math.sin(Math.PI * eOut(settle)) : 1;
    o.fill.style.width = (frac * 100 * p * over) + '%';
    // Same rule as the single figure: the row's number is its number from the moment it appears, and
    // only the bar grows. A value scaled by the animation shows figures nobody said.
    // The digits read left to right in either language and the unit is its own run in the film's
    // direction: one node pinned to ltr put an Arabic unit on the wrong side of its number, and an
    // absent unit used to draw the word "undefined" under the bar.
    o.valNum.textContent = o.r.value < 1 ? o.r.value.toFixed(2) : fmt(o.r.value);
    o.valUnit.textContent = o.r.unit ? String(o.r.unit) : '';
    o.valUnit.style.display = o.r.unit ? 'inline-block' : 'none'; }); } };
};


/* ---------- the closing plate: the brand, drawn, with the last line on it ---------- */
const ctaStyle = document.createElement('style');
ctaStyle.textContent = [
'.cta{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(26px * var(--bs));padding:calc(64px * var(--bs)) calc(80px * var(--bs));border-radius:calc(28px * var(--bs));overflow:hidden;text-align:center;box-shadow:0 calc(24px * var(--bs)) calc(60px * var(--bs)) color-mix(in srgb,var(--bg) 55%,transparent),inset 0 0 0 1px color-mix(in srgb,var(--accent) 34%,transparent)}',
'.cta-bg{position:absolute;inset:0;background:radial-gradient(120% 140% at 50% 0%,color-mix(in srgb,var(--accent) 34%,var(--surface)) 0%,color-mix(in srgb,var(--accent) 10%,var(--surface)) 46%,var(--surface) 100%)}',
'.cta-mark{position:relative;display:flex;align-items:center;gap:calc(12px * var(--bs));font-family:var(--font-display);font-size:calc(26px * var(--bs));font-weight:700;letter-spacing:.02em;color:var(--text)}',
'.cta-dot{width:calc(14px * var(--bs));height:calc(14px * var(--bs));border-radius:50%;background:var(--accent);box-shadow:0 0 calc(22px * var(--bs)) color-mix(in srgb,var(--accent) 70%,transparent)}',
'.cta-line{position:relative;font-family:var(--font-display);font-size:calc(50px * var(--bs));font-weight:700;line-height:1.28;color:var(--text);max-width:calc(880px * var(--bs));display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;text-overflow:ellipsis}',
'.cta-act{position:relative;font-family:var(--font-mono);font-size:calc(22px * var(--bs));color:var(--accent-text);background:color-mix(in srgb,var(--accent) 22%,transparent);border-radius:999px;padding:calc(12px * var(--bs)) calc(26px * var(--bs))}',
'.cta-rule{position:absolute;left:0;right:0;bottom:0;height:calc(4px * var(--bs));background:linear-gradient(90deg,transparent,var(--accent),transparent);transform-origin:center}',
].join('');
document.head.appendChild(ctaStyle);

C.cta = (props, ctx) => {
  const b = el('div', 'cta', null);
  // The stage is laid out right to left for Arabic, and an English line inherited it: the plate's
  // ellipsis landed at the start of its second line and the words ran backwards. The card follows
  // the plan's own direction, so an English ad reads left to right and an Arabic one is unchanged.
  b.style.direction = PLAN.direction === 'ltr' ? 'ltr' : 'rtl';
  el('div', 'cta-bg', b);
  const mark = el('div', 'cta-mark', b); el('span', 'cta-dot', mark); const word = el('span', '', mark); word.textContent = 'Avyra';
  const line = el('div', 'cta-line', b); line.textContent = props.line;
  const act = props.action ? el('div', 'cta-act', b) : null; if (act) act.textContent = props.action;
  const rule = el('div', 'cta-rule', b);
  const t = ctx.T(props.at);
  return { el: b, fit: [line], update(u) {
    // The plate rises and settles, then the line arrives inside it, then the rule draws across.
    // Every other kind in this engine arrives in 0.3 to 0.55s, so the plate does too: card 0.45s,
    // line 0.35s from +0.10s, rule 0.50s from +0.25s. Settled at 0.75s, which leaves most of a
    // two-second beat for the card to hold.
    const plate = ramp(u, t - 0.1, 0.45);
    b.style.opacity = plate;
    b.style.transform = 'translateY(' + ((1 - eOut(plate)) * 44).toFixed(1) + 'px) scale(' + (0.955 + 0.045 * eOut(plate)).toFixed(4) + ')';
    const ln = ramp(u, t + 0.1, 0.35);
    line.style.opacity = ln;
    line.style.transform = 'translateY(' + ((1 - eOut(ln)) * 18).toFixed(1) + 'px)';
    mark.style.opacity = ramp(u, t, 0.3);
    if (act) act.style.opacity = ramp(u, t + 0.7, 0.5);
    const draw = ramp(u, t + 0.25, 0.5);
    rule.style.transform = 'scaleX(' + eOut(draw).toFixed(3) + ')';
  } };
};

C.stat = (props, ctx) => {
  const b = el('div', 'statcard ' + props.tone, null); const v = el('div', 'v mono', b); v.textContent = props.value; const l = el('div', 'l', b); l.textContent = props.label; const t = ctx.T(props.at);
  const m = /^[\\d,\\.]+/.exec(props.value); const target = m ? parseFloat(m[0].replace(/,/g, '')) : null; const suffix = m ? props.value.slice(m[0].length) : '';
  return { el: b, fit: [v], update(u) { const p = ramp(u, t - 0.1, 0.5); b.style.opacity = p; b.style.transform = \`scale(\${0.85 + 0.15 * eBack(p)})\`;
    if (target !== null) { const c = target * eOut(ramp(u, t, 1.0)); v.textContent = (target % 1 ? c.toFixed(2) : fmt(c)) + suffix; }
    // One beat after the number lands the card breathes once, so the scene is not frozen once the
    // count is over.
    const pulse = ramp(u, t + 1.15, 0.6); if (pulse > 0 && pulse < 1) { b.style.transform = \`scale(\${(0.85 + 0.15 * eBack(p)) * (1 + 0.025 * Math.sin(Math.PI * pulse))})\`; } } };
};
C.error = (props, ctx) => {
  const b = el('div', 'errbox', null); const h = el('div', 'eh mono', b); const ic = el('span', 'eic', h); ic.textContent = '!'; const ti = el('b', '', h); ti.textContent = props.title;
  const d = el('div', 'ed mono', b); d.textContent = props.detail; const t = ctx.T(props.at);
  return { el: b, fit: [d], update(u) { const p = ramp(u, t - 0.1, 0.35); b.style.opacity = p; b.style.transform = \`translateY(\${(1 - eOut(p)) * 30}px) translateX(\${Math.sin(p * 26) * (1 - p) * 10}px)\`;
    b.style.boxShadow = \`0 0 \${30 * (0.5 + 0.5 * Math.sin(u * 5)) * p}px color-mix(in srgb, var(--bad) 35%, transparent)\`; } };
};
C.flow = (props, ctx) => {
  const b = el('div', 'flow', null); const t = ctx.T(props.at); const items = [];
  props.steps.forEach((st, i) => { if (i) { const ar = el('div', 'farrow', b); ar.innerHTML = '<svg viewBox="0 0 40 20" width="40" height="20"><path d="M2 10 H30 M22 3 L32 10 L22 17" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'; if (PLAN.direction === 'rtl') ar.firstChild.style.transform = 'scaleX(-1)'; items.push({ e: ar, i: i - 0.5 }); }
    const n = el('div', 'fnode', b); n.textContent = st; items.push({ e: n, i }); });
  return { el: b, update(u) { items.forEach(({ e, i }) => { const p = ramp(u, t + i * 0.28, 0.4); e.style.opacity = p; e.style.transform = \`scale(\${0.7 + 0.3 * eBack(p)})\`; }); const last = items[items.length - 1]; const g = ramp(u, t + (props.steps.length - 1) * 0.28 + 0.4, 0.3); last.e.style.background = g > 0 ? 'var(--accent)' : ''; last.e.style.color = g > 0 ? 'var(--on-accent)' : ''; } };
};
C.compare = (props, ctx) => {
  const b = el('div', 'cmp', null); const lastT = ctx.T(999);
  const cols = [['bad', props.left], ['good', props.right]].map(([tone, c]) => { const col = el('div', 'ccol ' + tone, b); const h = el('div', 'ch', col); const ic = el('span', 'cic', h); ic.textContent = tone === 'bad' ? '✕' : '✓'; const ti = el('b', '', h); ti.textContent = c.title;
    // A side can be a picture. The header stays above it, and the picture is cropped by its own
    // window so the two panes can drift without pushing the frame around.
    const src = c.image && window.__IMAGES__ && window.__IMAGES__[c.image];
    if (src) { col.classList.add('pic'); const wrap = el('div', 'cimgwrap', col); const im = document.createElement('img'); im.className = 'cimg'; im.src = src; im.alt = ''; wrap.appendChild(im); return { col, its: [], img: im, wrap, t: ctx.T(c.at) }; }
    const its = c.items.map((x) => { const r = el('div', 'ci', col); r.textContent = x; return r; }); return { col, its, img: null, wrap: null, t: ctx.T(c.at) }; });
  return { el: b, update(u) { cols.forEach(({ col, its, img, wrap, t }) => { const p = ramp(u, t - 0.1, 0.45); col.style.opacity = p; col.style.transform = \`translateY(\${(1 - eOut(p)) * 30}px)\`;
    if (img) { const prog = eOut(clamp((u - t) / Math.max(lastT - t, 0.6))); img.style.transform = \`translateY(\${(-props.drift * (wrap ? wrap.clientHeight : col.clientHeight) * prog).toFixed(1)}px)\`; }
    its.forEach((r, i) => { const q = ramp(u, t + 0.25 + i * 0.3, 0.35); r.style.opacity = q; r.style.transform = \`translateX(\${(1 - eOut(q)) * DIR * 16}px)\`; }); }); } };
};
C.list = (props, ctx) => {
  const b = el('div', 'panel listp', null); const h = el('div', 'lh', b); h.textContent = props.title;
  const search = props.search ? el('div', 'lsearch', b) : null; if (search) search.textContent = props.search;
  // A list longer than the panel scrolls inside it, so it reads as a list rather than a tall block.
  const body = props.scroll ? el('div', 'lbody', b) : b;
  const rows = props.items.map((x, i) => { const r = el('div', 'li', body); const n = el('span', 'ln mono', r); n.textContent = PLAN.language === 'ar' ? AR(i + 1) : String(i + 1); const tx = el('span', 'lt mono', r); tx.textContent = x; return { r, i }; });
  const te = ctx.T(props.enterAt), th = ctx.T(props.highlightAt);
  return { el: b, update(u) { setIn(b, ramp(u, te - 0.2, 0.5), 30);
    if (search) search.style.opacity = ramp(u, te - 0.35, 0.4);
    if (props.scroll && body.clientHeight) { const over = Math.max(0, body.scrollHeight - body.clientHeight); body.style.transform = \`translateY(\${(-over * eOut(ramp(u, te + 0.6, 2.4))).toFixed(1)}px)\`; }
    rows.forEach(({ r, i }) => { const p = ramp(u, te + i * 0.22, 0.35); r.style.opacity = p; const hot = i === props.highlight && u >= th; const hp = hot ? eOut(ramp(u, th, 0.4)) : 0;
    r.style.transform = \`translateX(\${(1 - eOut(p)) * DIR * 24 - DIR * hp * 10}px)\`; r.style.background = hot ? \`color-mix(in srgb, var(--accent) \${Math.round(16 * hp)}%, transparent)\` : ''; r.style.borderColor = hot ? \`color-mix(in srgb, var(--accent) \${Math.round(70 * hp)}%, transparent)\` : 'transparent'; r.style.color = hot ? 'var(--accent-text)' : ''; }); } };
};
C.paper = (props, ctx) => {
  if (!document.getElementById('pgrain')) { const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute';
    const f = document.createElementNS(ns, 'filter'); f.setAttribute('id', 'pgrain'); f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', '100%'); f.setAttribute('height', '100%');
    const turb = document.createElementNS(ns, 'feTurbulence'); turb.setAttribute('type', 'fractalNoise'); turb.setAttribute('baseFrequency', '0.85'); turb.setAttribute('numOctaves', '4'); turb.setAttribute('stitchTiles', 'stitch');
    const sat = document.createElementNS(ns, 'feColorMatrix'); sat.setAttribute('type', 'saturate'); sat.setAttribute('values', '0');
    f.appendChild(turb); f.appendChild(sat); svg.appendChild(f);
    const f2 = document.createElementNS(ns, 'filter'); f2.setAttribute('id', 'pmottle'); f2.setAttribute('x', '0'); f2.setAttribute('y', '0'); f2.setAttribute('width', '100%'); f2.setAttribute('height', '100%');
    const t2 = document.createElementNS(ns, 'feTurbulence'); t2.setAttribute('type', 'fractalNoise'); t2.setAttribute('baseFrequency', '0.012'); t2.setAttribute('numOctaves', '2');
    const s2 = document.createElementNS(ns, 'feColorMatrix'); s2.setAttribute('type', 'saturate'); s2.setAttribute('values', '0');
    f2.appendChild(t2); f2.appendChild(s2); svg.appendChild(f2); document.body.appendChild(svg); }
  const box = el('div', 'paper', null); const sheet = el('div', 'psheet', box); const body = el('p', 'ptext', sheet);
  el('div', 'pmottle', sheet); el('div', 'pgrain', sheet); el('div', 'pcurl', sheet);
  // Ribbon ink: no two characters print at exactly the same weight or height, so the line never
  // reads as a vector fill. Deterministic from the index, so a re-render is identical.
  // Each word is one unbreakable unit, so a line can only break between words. Set as bare
  // characters the browser broke inside a word ("يوا" / "جهوا") and clipped the last one to a stub
  // at the sheet's edge; Arabic never breaks inside a word.
  const chars = [];
  String(props.text).split(/\u0020+/).forEach((token, wi) => {
    if (!token) return;
    if (wi > 0) body.appendChild(document.createTextNode(' '));
    const word = el('span', 'w', body);
    Array.from(token).forEach((ch) => {
      const i = chars.length;
      const s = el('span', '', word); s.textContent = ch;
      s.style.opacity = (0.84 + ((i * 37) % 11) / 11 * 0.16).toFixed(2); s.style.transform = 'translateY(' + ((((i * 53) % 7) - 3) * 0.14).toFixed(2) + 'px)';
      chars.push(s);
    });
  });
  const caret = el('span', 'pcaret', body);
  const sig = props.attribution ? el('div', 'psig', sheet) : null; if (sig) sig.textContent = props.attribution;
  // A sheet that carries a code: a grid of cells under the typed line, and the name the sentence gives
  // the code under the sheet. The cells come from the seed, so the same plan prints the same sheet and
  // a re-render is identical - a cipher that changed between two renders would be a cipher that says
  // nothing.
  const cipher = props.cipher ? el('div', 'pcipher', sheet) : null;
  const cells = [];
  if (cipher) {
    cipher.style.gridTemplateColumns = 'repeat(' + props.cipher.cols + ', 1fr)';
    const glyphs = Array.from('\u16A0\u16A2\u16A6\u16B1\u16B7\u16C1\u16C7\u16D2\u16DA\u16DF\u25CA\u25B3\u25CB\u25A1\u2715\u2295\u2318\u2302');
    const total = props.cipher.rows * props.cipher.cols;
    for (let i = 0; i < total; i += 1) {
      const cell = el('span', '', cipher);
      cell.textContent = glyphs[(i * 7 + props.cipher.seed * 13 + ((i * i) % 11)) % glyphs.length];
      cells.push(cell);
    }
  }
  const cipherLabel = props.cipher && props.cipher.label ? el('div', 'psig', sheet) : null;
  if (cipherLabel) cipherLabel.textContent = props.cipher.label;
  const t0 = ctx.T(props.at), t1 = Math.max(ctx.T(props.typeTo), t0 + 0.8);
  return { el: box, fit: [body], fitHost: sheet, update(u) {
    const enter = ramp(u, t0 - 0.3, 0.55); box.style.opacity = enter;
    const done = clamp((u - t0) / Math.max(t1 - t0, 0.3));
    const n = Math.floor(chars.length * eOut(done));
    chars.forEach((s, i) => { s.style.opacity = i < n ? 1 : 0; });
    const last = chars[Math.max(n - 1, 0)]; if (n > 0 && last.nextSibling !== caret) last.after(caret);
    caret.style.opacity = done < 1 && enter > 0 ? (Math.floor(u * 3) % 2 === 0 ? 1 : .15) : 0;
    if (sig) sig.style.opacity = ramp(u, t1 + 0.1, 0.4);
    if (cipher) {
      cipher.style.opacity = ramp(u, t0 + 0.15, 0.45);
      cells.forEach((cell, i) => { cell.style.opacity = ramp(u, t0 + 0.3 + i * 0.014, 0.22); });
    }
    if (cipherLabel) cipherLabel.style.opacity = ramp(u, t0 + 0.5 + cells.length * 0.014, 0.4);
  } };
};
C.screen = (props, ctx) => {
  const box = el('div', 'screen', null); const win = el('div', 'win', box); const bar = el('div', 'wbar', win);
  if (props.frame === 'mac') { ['r', 'y', 'g'].forEach((k) => el('span', 'wdot ' + k, bar)); }
  const title = el('div', 'wtitle', bar); title.textContent = props.title;
  const shot = el('div', 'wshot', win);
  const src = window.__IMAGES__ && window.__IMAGES__[props.query];
  // The lens reads the picture's pixels back with getImageData, and a picture loaded without CORS
  // taints the canvas: the engine then throws inside seek and the frame is never drawn. Unsplash and
  // our own assets answer with an open origin, so ask for one.
  if (src) { const img = document.createElement('img'); img.crossOrigin = 'anonymous'; img.src = src; img.alt = ''; shot.appendChild(img); }
  else { (window.__SCENES_MISSING__ = window.__SCENES_MISSING__ || []).push(props.query); shot.style.height = '300px'; }
  // The highlight is a "somebody is hovering this row" cue for a UI screenshot. The shot is always a
  // photograph here, so the box lands on a control panel and highlights nothing: a blank translucent
  // slab floating in the middle of the picture. It stays in the DOM for the cursor's sake but is never
  // drawn; the cursor and the lens carry the "someone is looking at this" beat instead.
  const hl = el('div', 'whl', shot); hl.style.display = 'none'; const cur = el('div', 'wcur', shot);
  // The lens magnifies the same picture it sits on: a second copy of the image inside a round window,
  // translated so the point under the lens centre is the point the lens shows.
  const lens = props.lens ? el('div', 'wlens', shot) : null;
  const lensImg = lens ? document.createElement('img') : null;
  if (lens && src) { lensImg.crossOrigin = 'anonymous'; lensImg.src = src; lensImg.alt = ''; lens.appendChild(lensImg); }
  const ring = props.lens ? el('div', 'wring', shot) : null;
  if (ring) { const ns2 = 'http://www.w3.org/2000/svg'; const svg2 = document.createElementNS(ns2, 'svg');
    svg2.setAttribute('viewBox', '0 0 100 100'); svg2.style.width = '100%'; svg2.style.height = '100%';
    const c2 = document.createElementNS(ns2, 'circle'); c2.setAttribute('cx', '50'); c2.setAttribute('cy', '50'); c2.setAttribute('r', '47');
    c2.setAttribute('fill', 'none'); c2.setAttribute('stroke', 'currentColor'); c2.setAttribute('stroke-width', '1.6');
    c2.setAttribute('stroke-linecap', 'round'); c2.setAttribute('pathLength', '100');
    svg2.appendChild(c2); ring.appendChild(svg2);
    // A thin dark rim with a faint light edge inside it: the glass edge of a lens, not a badge.
    ring.style.color = 'rgba(14,14,18,0.62)';
    ring.style.filter = 'drop-shadow(0 0 1px rgba(255,255,255,0.35))';
    ring._c = c2; }
  cur.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 2 L4 19 L9 14 L12.5 21 L15.5 19.5 L12 12.5 L18 12 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const t0 = ctx.T(props.at);
  const hov = props.hover || { x: 32, y: 44, w: 42, h: 9, at: props.at };
  // The row's own end is in the picture, not in the plan: sample the screenshot along the band and
  // stop the highlight where the card it sits on stops, so it can never run into the next column.
  let fitted = false;
  const fitHighlight = () => {
    const img = shot.querySelector('img'); if (!img || !img.complete || !img.naturalWidth) return;
    const w = 260, h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    if (!g) return; g.drawImage(img, 0, 0, w, h);
    const y0 = Math.max(0, Math.round((hov.y + hov.h * 0.5) / 100 * h));
    const y1 = Math.min(h - 1, Math.round((hov.y + hov.h * 0.9) / 100 * h));
    const data = g.getImageData(0, y0, w, Math.max(1, y1 - y0 + 1)).data; const rows = Math.max(1, y1 - y0 + 1);
    const med = (x) => { const r = [], gg = [], b = []; for (let y = 0; y < rows; y++) { const i = (y * w + x) * 4; r.push(data[i]); gg.push(data[i + 1]); b.push(data[i + 2]); }
      const m = (a) => a.sort((p, q2) => p - q2)[a.length >> 1]; return [m(r), m(gg), m(b)]; };
    const startX = Math.min(w - 1, Math.round(hov.x / 100 * w)); const ref = med(startX);
    let end = startX;
    for (let x = startX; x < w; x++) { const p = med(x); if (Math.abs(p[0] - ref[0]) + Math.abs(p[1] - ref[1]) + Math.abs(p[2] - ref[2]) > 34) break; end = x; }
    if (end > startX + 4) hov.w = Math.min(hov.w, ((end - startX) / w) * 100);
    fitted = true;
  };
  const hAt = ctx.T(hov.at);
  return { el: box, fit: [], update(u) {
    if (!fitted) fitHighlight();
    const enter = ramp(u, t0 - 0.25, 0.55); box.style.opacity = enter;
    const rise = ramp(u, t0 - 0.25, 0.6); win.style.transform = 'translateY(' + ((1 - eOut(rise)) * 26).toFixed(1) + 'px)';
    // The cursor crosses the line, then the line lights up behind it. A drawn rectangle over an
    // image, never a real text selection: it reads as a hover, it cannot follow the actual glyphs.
    // A hand does not travel at constant speed: the pointer accelerates, overshoots the end of the
    // line by a few pixels and settles back, with a slight arc rather than a straight ruler line.
    const trav = ramp(u, hAt - 0.45, 1.0);
    const p = trav < 1 ? eBack(trav) : 1 + 0.02 * Math.sin(Math.PI * Math.min(1, (u - (hAt + 0.55)) * 2));
    const x1 = hov.x - 3, x2 = hov.x + hov.w + 2, y1 = hov.y + hov.h * 0.55, y2 = hov.y + hov.h * 0.35;
    const cx = x1 + (x2 - x1) * Math.max(0, p), cy = y1 + (y2 - y1) * Math.min(1, trav) - 3.2 * Math.sin(Math.PI * Math.min(1, trav));
    cur.style.left = cx + '%'; cur.style.top = cy + '%';
    cur.style.opacity = trav > 0 ? (trav >= 1 ? 0.85 : 1) : 0;
    hl.style.left = hov.x + '%'; hl.style.top = hov.y + '%'; hl.style.width = hov.w + '%'; hl.style.height = hov.h + '%';
    // The line lights up only once the pointer is on it, never before it arrives.
    hl.style.opacity = ramp(u, hAt + 0.62, 0.35) * 0.9;
    if (lens && props.lens && shot.clientWidth) {
      const L = props.lens;
      // Measure the picture that is actually drawn, not the box around it: the window's gutter makes
      // the two different, and a lens that used the box would sit off centre by half the gutter.
      // Layout offsets, never getBoundingClientRect: the stage is scaled to fit, and a rect comes back
      // already multiplied by that scale, which put the disc a few percent off its own picture.
      const pic = shot.querySelector('img');
      const sw = (pic && pic.offsetWidth) || shot.clientWidth, sh = (pic && pic.offsetHeight) || shot.clientHeight;
      const bx = pic ? pic.offsetLeft : 0, by = pic ? pic.offsetTop : 0;
      const lw = (L.r * 2 / 100) * sw; const cx2 = bx + (L.x / 100) * sw, cy2 = by + (L.y / 100) * sh;
      const appear = ramp(u, hAt + 0.9, 0.5);
      lens.style.width = lw + 'px'; lens.style.height = lw + 'px';
      lens.style.left = (cx2 - lw / 2) + 'px'; lens.style.top = (cy2 - lw / 2) + 'px';
      lens.style.opacity = Math.min(1, appear * 1.4);
      lens.style.transform = 'scale(' + (0.72 + 0.28 * eBack(appear)).toFixed(3) + ')';
      const z = L.zoom * (1 + 0.06 * ramp(u, hAt + 1.6, 2.2));
      // The disc is opaque and clipped to a circle; the copy inside is the same picture at z times
      // the size, shifted so the point at the disc's centre stays the point at the disc's centre.
      lensImg.style.width = (sw * z).toFixed(2) + 'px'; lensImg.style.height = (sh * z).toFixed(2) + 'px';
      lensImg.style.left = (lw / 2 - (L.x / 100) * sw * z).toFixed(2) + 'px';
      lensImg.style.top = (lw / 2 - (L.y / 100) * sh * z).toFixed(2) + 'px';
      if (ring) { const draw = ramp(u, hAt + 1.05, 0.7); const inset = 2;
        ring.style.left = (cx2 - lw / 2 - inset) + 'px'; ring.style.top = (cy2 - lw / 2 - inset) + 'px';
        ring.style.width = (lw + inset * 2) + 'px'; ring.style.height = (lw + inset * 2) + 'px';
        ring.style.opacity = draw > 0 ? 0.95 : 0;
        if (ring._c) ring._c.setAttribute('stroke-dasharray', (100 * eOut(draw)).toFixed(1) + ' 200'); }
    }
  } };
};
C.notification = (props, ctx) => {
  const box = el('div', 'notifbox', null); const card = el('div', 'notif', box);
  const ic = el('div', 'nicon', card); ic.textContent = props.app.slice(0, 2);
  const tx = el('div', 'ntext', card); const tt = el('div', 'ntitle', tx); tt.textContent = props.title;
  const bd = el('div', 'nbody', tx); bd.textContent = props.body;
  // A banner is the scene's content, not an accent. Cued at the sixth word of a six second scene it
  // left the frame empty until then, which reads as a mistake; the cue can bring the card in earlier
  // but never later than the first third of a second.
  const t = Math.min(ctx.T(props.at), 0.35);
  return { el: box, fit: [bd], update(u) {
    // A banner arrives from above the frame, decelerating into place, and lands with a small settle
    // rather than sliding at one speed.
    const p = ramp(u, t - 0.1, 0.5); const drop = 1 - eBack(p);
    card.style.opacity = Math.min(1, p * 2);
    card.style.transform = 'translateY(' + (-96 * drop).toFixed(1) + 'px) scale(' + (0.965 + 0.035 * p).toFixed(3) + ')';
    card.style.filter = 'blur(' + ((1 - p) * 2.5).toFixed(2) + 'px)';
  } };
};
C.stamp = (props, ctx) => {
  const ns = 'http://www.w3.org/2000/svg';
  // One shared ink filter: turbulence pushes the edge about, and a second finer noise eats the
  // coverage unevenly, so the face is heavy in places and thin in others the way ink is.
  if (!document.getElementById('ink-rough')) {
    const holder = document.createElementNS(ns, 'svg'); holder.setAttribute('width', '0'); holder.setAttribute('height', '0'); holder.style.position = 'absolute';
    const defs = document.createElementNS(ns, 'defs');
    const f = document.createElementNS(ns, 'filter'); f.setAttribute('id', 'ink-rough');
    f.setAttribute('x', '-10%'); f.setAttribute('y', '-14%'); f.setAttribute('width', '120%'); f.setAttribute('height', '128%');
    const t1 = document.createElementNS(ns, 'feTurbulence'); t1.setAttribute('type', 'fractalNoise');
    t1.setAttribute('baseFrequency', '0.04'); t1.setAttribute('numOctaves', '3'); t1.setAttribute('seed', '9'); t1.setAttribute('result', 'n');
    const d1 = document.createElementNS(ns, 'feDisplacementMap'); d1.setAttribute('in', 'SourceGraphic'); d1.setAttribute('in2', 'n');
    d1.setAttribute('scale', '8'); d1.setAttribute('xChannelSelector', 'R'); d1.setAttribute('yChannelSelector', 'G'); d1.setAttribute('result', 'rough');
    const t2 = document.createElementNS(ns, 'feTurbulence'); t2.setAttribute('type', 'fractalNoise');
    t2.setAttribute('baseFrequency', '0.8'); t2.setAttribute('numOctaves', '2'); t2.setAttribute('seed', '4'); t2.setAttribute('result', 'g');
    const cm = document.createElementNS(ns, 'feColorMatrix'); cm.setAttribute('in', 'g'); cm.setAttribute('type', 'matrix');
    // Mostly opaque with occasional thin patches: heavy sandpaper grain reads as noise, not ink.
    cm.setAttribute('values', '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.5 1.32');
    const cp = document.createElementNS(ns, 'feComposite'); cp.setAttribute('in', 'rough'); cp.setAttribute('in2', 'cm'); cp.setAttribute('operator', 'in');
    [t1, d1, t2, cm, cp].forEach((node) => f.appendChild(node));
    defs.appendChild(f); holder.appendChild(defs); document.body.appendChild(holder);
  }
  const box = el('div', 'stampbox', null); const wrap = el('div', 'stampwrap ' + props.tone, box);
  const uid = 'inkcut' + ((window.__INKCUT__ = (window.__INKCUT__ || 0) + 1));
  const SW = props.size || 340, SH = Math.round(SW * 160 / 340);
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 340 160');
  svg.setAttribute('class', 'stampsvg'); svg.style.width = SW + 'px'; svg.style.height = SH + 'px';
  const defs = document.createElementNS(ns, 'defs');
  const mask = document.createElementNS(ns, 'mask'); mask.setAttribute('id', uid);
  mask.setAttribute('maskUnits', 'userSpaceOnUse'); mask.setAttribute('x', '0'); mask.setAttribute('y', '0');
  mask.setAttribute('width', '340'); mask.setAttribute('height', '160');
  const mrect = document.createElementNS(ns, 'rect'); mrect.setAttribute('x', '0'); mrect.setAttribute('y', '0');
  mrect.setAttribute('width', '340'); mrect.setAttribute('height', '160'); mrect.setAttribute('fill', '#fff');
  const mtext = document.createElementNS(ns, 'text'); mtext.setAttribute('x', '170'); mtext.setAttribute('y', '106');
  mtext.setAttribute('text-anchor', 'middle'); mtext.setAttribute('fill', '#000');
  mtext.setAttribute('font-family', 'var(--font-print)'); mtext.setAttribute('font-size', '66'); mtext.setAttribute('font-weight', '700');
  mtext.textContent = props.text;
  mask.appendChild(mrect); mask.appendChild(mtext); defs.appendChild(mask); svg.appendChild(defs);
  const g = document.createElementNS(ns, 'g'); g.setAttribute('filter', 'url(#ink-rough)');
  // The paper impression: a faint pale mark under the ink where the stamp pressed the sheet.
  const press = document.createElementNS(ns, 'rect');
  press.setAttribute('x', '15'); press.setAttribute('y', '20'); press.setAttribute('width', '312'); press.setAttribute('height', '124');
  press.setAttribute('rx', '10'); press.setAttribute('fill', '#fff'); press.setAttribute('opacity', '0.05');
  const wash = document.createElementNS(ns, 'rect');
  wash.setAttribute('x', '14'); wash.setAttribute('y', '18'); wash.setAttribute('width', '312'); wash.setAttribute('height', '124');
  wash.setAttribute('rx', '10'); wash.setAttribute('fill', 'currentColor'); wash.setAttribute('opacity', '0.66');
  // A stamped frame carries more ink than the field inside it, and the field lets the paper grain
  // through: a flat opaque block reads as a printed label, not as a rubber stamp.
  wash.setAttribute('stroke', 'currentColor'); wash.setAttribute('stroke-width', '6'); wash.setAttribute('stroke-opacity', '0.92');
  wash.setAttribute('mask', 'url(#' + uid + ')');
  g.appendChild(press); g.appendChild(wash); svg.appendChild(g); wrap.appendChild(svg);
  const t = ctx.T(props.at);
  return { el: box, fit: [], update(u) {
    const p = ramp(u, t - 0.12, 0.32);
    wrap.style.opacity = Math.min(1, p * 1.5);
    const sc = p < 1 ? 1.42 - 0.42 * eOut(p) : 1;
    wrap.style.transform = 'rotate(-4deg) scale(' + sc.toFixed(3) + ')';
    // The impact shakes the frame for a quarter of a second, decaying, then the stage is left alone.
    const sh = ramp(u, t + 0.12, 0.28);
    if (sh > 0 && sh < 1) { const amp = 7 * (SW / 340) * (1 - sh) * Math.sin(sh * Math.PI * 6); root.style.transform = 'translate(' + amp.toFixed(2) + 'px,' + (amp * 0.35).toFixed(2) + 'px)'; }
    else if (u > t + 0.4) root.style.transform = '';
  } };
};

C.newspaper = (props, ctx) => {
  const box = el('div', 'paper', null); const sheet = el('div', 'psheet np', box);
  el('div', 'pmottle', sheet); el('div', 'pgrain', sheet); el('div', 'pcurl', sheet);
  const page = el('div', 'np', sheet);
  const mast = el('div', 'npmast', page); mast.textContent = props.masthead;
  el('div', 'nprule', page);
  const head = el('div', 'nphead', page); head.textContent = props.headline;
  const deck = props.deck ? el('div', 'npdeck', page) : null; if (deck) deck.textContent = props.deck;
  el('div', 'nprule thin', page);
  const bodyWrap = el('div', 'npbody', page);
  // A page carries its own words or none. Filler copy that describes itself as filler is the most
  // visible thing on the sheet, so an empty column list means no body at all and the masthead,
  // headline and rules carry the page.
  const cols = props.columns.map((t) => t.trim()).filter((t) => t.length > 0);
  cols.forEach((t) => { const p = el('p', '', bodyWrap); p.textContent = t; });
  const foot = el('div', 'npfoot', page);
  let stampInst = null;
  if (props.stamp) {
    stampInst = C.stamp({ text: props.stamp, tone: props.stampTone || 'bad', at: props.stampAt == null ? props.at : props.stampAt, size: 190 }, ctx);
    foot.appendChild(stampInst.el);
  }
  const t0 = ctx.T(props.at); const tz = ctx.T(props.zoomTo == null ? props.at + 1 : props.zoomTo);
  return { el: box, fit: [head], fitHost: sheet, update(u) {
    const enter = ramp(u, t0 - 0.35, 0.6); box.style.opacity = enter;
    // The page comes up to the reader and the headline keeps growing inside it: the push is on the
    // type, not just on the sheet, so the line fills the frame by the end of the scene.
    const push = eOut(clamp((u - tz) / Math.max(ctx.T(999) - tz, 1.4)));
    sheet.style.transform = 'rotate(-1.2deg) scale(' + (0.982 + 0.028 * eOut(enter) + 0.05 * push).toFixed(4) + ')';
    head.style.transform = 'scale(' + (1 + 0.11 * push).toFixed(4) + ')';
    if (deck) deck.style.opacity = String((0.92 - 0.35 * push).toFixed(3));
    if (stampInst) stampInst.update(u);
  } };
};
C.receipt = (props, ctx) => {
  const box = el('div', 'paper', null);
  const wrap = el('div', 'rcptwrap', box);
  el('div', 'rcptslot', wrap); el('div', 'rcptlip', wrap);
  const slip = el('div', 'rcpt', wrap); el('div', 'rcpttear', wrap);
  const printed = [];
  const print = (node, t) => { printed.push({ node, t }); return node; };
  const row = (label, value, cls) => {
    const r = el('div', 'rline' + (cls ? ' ' + cls : ''), slip);
    const l = el('span', 'rl', r); l.textContent = label;
    el('span', 'rd', r);
    const v = el('span', 'rv', r); v.textContent = value == null ? '' : value;
    return r;
  };
  const shop = el('div', 'rshop', slip); shop.textContent = props.shop;
  // A rule belongs to the line under it, not to the line above: it prints when that line prints,
  // so the slip is never left showing a rule with nothing under it.
  el('div', 'rrule', slip);
  print(row(props.items[0].label, props.items[0].value), ctx.T(props.at));
  props.items.forEach((it, i) => {
    if (i === 0) return;
    print(row(it.label, it.value), ctx.T(props.at + i));
  });
  if (props.total) {
    const t = ctx.T(props.at + props.items.length);
    const rule = el('div', 'rrule', slip);
    print(rule, t); print(row(props.total.label, props.total.value, 'rtotal'), t);
  }
  if (props.note) {
    const n = el('div', 'rnote', slip); n.textContent = props.note;
    print(n, ctx.T(props.at + props.items.length + 1));
  }
  return { el: box, fit: [], update(u) {
    box.style.opacity = ramp(u, ctx.T(props.at) - 0.5, 0.5);
    // Each line is wiped open from its own edge, the way a head lays ink across the slip, and the
    // paper takes a small downward jolt at that moment: it is being fed, not fading in.
    let jolt = 0;
    printed.forEach((p) => {
      const k = clamp((u - p.t) / 0.26);
      p.node.style.opacity = String(k > 0 ? 1 : 0);
      p.node.style.clipPath = 'inset(0 0 0 ' + ((1 - eOut(k)) * 100).toFixed(1) + '%)';
      const j = clamp((u - p.t) / 0.16);
      if (j > 0 && j < 1) jolt = Math.max(jolt, 2.4 * (1 - j));
    });
    slip.style.transform = 'translateY(' + jolt.toFixed(2) + 'px)';
  } };
};
C.terminal = (props, ctx) => {
  const box = el('div', 'paper', null);
  const win = el('div', 'term', box);
  const bar = el('div', 'termbar', win);
  for (let i = 0; i < 3; i += 1) el('div', 'termdot', bar);
  const title = el('div', 'termtitle', bar); title.textContent = props.title;
  const body = el('div', 'termbody', win);
  const cmd = el('div', 'termcmd', body);
  const prompt = el('span', 'tprompt', cmd); prompt.textContent = '$ ';
  const typed = el('span', '', cmd);
  const cursor = el('span', 'tcursor', cmd);
  const tType0 = ctx.T(props.at);
  // Typing takes as long as typing takes. The words of the narration set where the output lands, but
  // no line may land before the command has finished being typed, or the machine answers itself.
  const outs = props.output.map((line, i) => {
    const d = el('div', 'termout', body); d.textContent = line;
    return { d, t: Math.max(ctx.T(props.at + 1 + i), tType0 + 0.85 + i * 0.1) };
  });
  const note = props.note ? el('div', 'termnote', body) : null;
  if (note) note.textContent = props.note;
  const tType = tType0;
  const tOut = outs.length ? outs[0].t : tType + 0.85;
  const tNote = Math.max(ctx.T(props.at + 1 + props.output.length), tOut + 0.35 * outs.length);
  return { el: box, fit: [], update(u) {
    box.style.opacity = ramp(u, tType - 0.45, 0.45);
    // The command is typed, not pasted: the pace follows the narration instead of finishing before
    // the first word is said.
    const typing = clamp((u - tType) / 0.78);
    const shown = Math.round(typing * props.command.length);
    typed.textContent = props.command.slice(0, shown);
    // A terminal cursor blinks only while the machine is waiting, so it stops once output runs.
    const waiting = u < tOut - 0.1;
    cursor.style.opacity = waiting ? String(0.35 + 0.65 * (Math.sin((u - tType) * 9) > 0 ? 1 : 0)) : '0';
    outs.forEach((o) => {
      const k = eOut(clamp((u - o.t) / 0.28));
      o.d.style.opacity = String(k);
      o.d.style.transform = 'translateY(' + ((1 - k) * 7).toFixed(2) + 'px)';
    });
    if (note) note.style.opacity = String(eOut(clamp((u - tNote) / 0.3)));
  } };
};
C.codeerror = (props, ctx) => {
  const wrap = el('div', 'cewrap', null);
  const panel = el('div', 'panel codep', wrap);
  const bar = el('div', 'pbar', panel); [0, 1, 2].forEach(() => el('i', '', bar));
  const ttl = el('b', 'mono', bar); ttl.textContent = props.file;
  const pre = el('div', 'cpre', panel);
  const rows = props.lines.map((ln) => {
    const row = el('div', 'cline', pre);
    const segs = ln.map(([text, cls]) => { const sp = el('span', 'tk ' + cls, row); return { sp, s: text }; });
    return { row, segs };
  });
  const err = el('div', 'errbox', wrap);
  const eh = el('div', 'eh mono', err); const ic = el('span', 'eic', eh); ic.textContent = '!';
  const eti = el('b', '', eh); eti.textContent = 'خطأ';
  const ed = el('div', 'ed mono', err); ed.textContent = props.error;
  const total = props.lines.reduce((n, ln) => n + ln.reduce((m, [x]) => m + x.length, 0), 0);
  const a = ctx.T(props.typeFrom), b = ctx.T(props.typeTo), t = ctx.T(props.at);
  return { el: wrap, update(u) {
    setIn(panel, ramp(u, 0, 0.45), 26);
    let n = Math.floor(total * eInOut(ramp(u, a, Math.max(b - a, 0.4))));
    let drawn = 0;
    rows.forEach((r) => r.segs.forEach((g) => { const take = clamp(n - drawn, 0, g.s.length); g.sp.textContent = g.s.slice(0, take); drawn += g.s.length; }));
    // The line is marked where it stands and the rest of the panel steps back, so the eye has one
    // place to go: the type does not move, only the light on it changes.
    const m = ramp(u, t - 0.05, 0.3);
    rows.forEach((r, i) => {
      const isFail = i === props.failLine;
      r.row.classList.toggle('cfl', isFail && m > 0.5);
      r.row.style.opacity = String(isFail ? 1 : 1 - 0.45 * m);
    });
    const pe = ramp(u, t + 0.1, 0.4);
    err.style.opacity = String(pe);
    err.style.transform = 'translateY(' + ((1 - eOut(pe)) * 22).toFixed(1) + 'px)';
  } };
};
/* ---------- scenes ---------- */
/* ---------- boards: a relation the sentence states, drawn from the sentence's own words ---------- */
const NS = 'http://www.w3.org/2000/svg';
const bsvg = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
const bstyle = document.createElement('style');
bstyle.textContent = [
'.brd{width:100%;display:flex;flex-direction:column;align-items:center;gap:20px}',
'.brd-lab{font-family:var(--font-display);color:var(--text);text-align:center;line-height:1.25}',
'.brd-name{font-size:calc(58px * var(--bs));font-weight:700}',
'.brd-det{font-size:calc(26px * var(--bs));color:var(--muted)}',
// The frame is the drawing. A rounded panel with a tint and an inner ring made every scene read as a
// widget: a centred shape with empty ground around it. The box keeps its clipping and nothing else.
// No clip on the drawing's box: the box is the scene's content box, inset from the picture, so
    // clipping here cut the ground 33px short of the picture's right edge while the left edge happened to
    // land on zero. The SVG clips itself, so the drawing still stays inside the frame.
    '.brd-map{position:relative;width:100%;overflow:visible}',
'.brd-map svg{display:block;width:100%;height:auto}',
'.brd-route{position:relative;width:100%;aspect-ratio:16 / 9;overflow:hidden}',
'.brd-route svg{display:block;width:100%;height:100%}',
'.brd-route-name{font-family:var(--font-display);font-size:calc(34px * var(--bs));font-weight:700;color:var(--text)}',
'.prt{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(12px * var(--bs));height:auto;overflow:visible}',
'.prt-frame{position:relative;flex:none;border:calc(3px * var(--bs)) solid color-mix(in srgb,var(--accent-text) 60%,transparent);border-radius:calc(6px * var(--bs));overflow:hidden;background:color-mix(in srgb,var(--text) 6%,transparent);background-size:cover;background-position:center}',
'.prt-frame svg{display:block;width:100%;height:100%}',
'.prt-name{position:relative;z-index:3;font-family:var(--font-display);font-size:calc(26px * var(--bs));font-weight:700;color:#fff;text-align:center;line-height:1.2;max-width:100%}',
'.prt-credit{font-family:var(--font-mono);font-size:calc(15px * var(--bs));color:var(--muted)}',
'.brd-time{position:relative;width:100%;max-width:calc(900px * var(--bs));direction:ltr;padding:calc(44px * var(--bs)) 0 calc(10px * var(--bs))}',
'.brd-track{position:relative;height:calc(6px * var(--bs));border-radius:calc(3px * var(--bs));background:linear-gradient(to right,transparent,color-mix(in srgb,var(--text) 14%,transparent) 70%)}',
'.brd-fill{position:absolute;inset-block:0;left:0;border-radius:3px;background:var(--accent-text);width:0}',
'.brd-cur{position:absolute;top:calc(-15px * var(--bs));width:calc(4px * var(--bs));height:calc(36px * var(--bs));border-radius:calc(2px * var(--bs));background:var(--accent);left:0;transform:translateX(-2px)}',
'.brd-tick{position:absolute;top:calc(18px * var(--bs));font-family:var(--font-mono);font-size:calc(17px * var(--bs));color:var(--muted);transform:translateX(-50%)}',
'.brd-mark{font-family:var(--font-display);font-size:calc(40px * var(--bs));font-weight:700;color:var(--accent-text)}',
'.brd-num{position:relative;font-family:var(--font-mono);font-size:calc(188px * var(--bs));font-weight:700;color:var(--text);direction:ltr;display:block;width:max-content;max-width:100%;line-height:.9;white-space:nowrap;flex-wrap:nowrap;padding:calc(10px * var(--bs)) calc(26px * var(--bs));border-radius:calc(18px * var(--bs));background:rgba(0,0,0,0.52);box-shadow:0 0 calc(48px * var(--bs)) rgba(0,0,0,0.45)}',
'.brd-unit{display:inline-block;width:max-content;margin-inline-start:calc(16px * var(--bs));font-size:calc(56px * var(--bs));color:var(--text);font-family:var(--font-display);direction:rtl;white-space:nowrap;overflow-wrap:normal;word-break:normal;unicode-bidi:isolate}',
'.brd-bar{position:relative;width:100%;max-width:calc(760px * var(--bs));height:calc(14px * var(--bs));border-radius:calc(7px * var(--bs));background:color-mix(in srgb,var(--text) 12%,transparent);overflow:hidden}',
'.scene-content .brd-bar{flex-shrink:0}',
'.brd-bfill{position:absolute;inset-block:0;left:0;background:var(--accent-text);width:0}',
'.brd-split{position:relative;display:flex;width:100%;height:calc(300px * var(--bs));overflow:hidden}',
'.brd-half{flex:1 1 50%;display:flex;align-items:center;justify-content:center;padding:0 6%}',
'.brd-before{background:linear-gradient(150deg,color-mix(in srgb,var(--accent) 12%,var(--surface)) 0%,var(--surface) 78%)}',
'.brd-after{background:linear-gradient(150deg,color-mix(in srgb,var(--accent) 46%,var(--surface)) 0%,color-mix(in srgb,var(--accent) 22%,var(--surface)) 100%)}',
'.brd-hl{font-family:var(--font-display);font-size:calc(36px * var(--bs));font-weight:700;text-align:center;line-height:1.25;color:var(--text)}',
'.brd-after .brd-hl{color:var(--accent-text)}',
'.brd-rule{position:absolute;top:0;bottom:0;width:calc(4px * var(--bs));background:var(--accent);left:50%;transform:translateX(-2px)}',
'.brd-chain{display:flex;align-items:center;justify-content:center;gap:calc(26px * var(--bs));width:100%;max-width:calc(940px * var(--bs))}',
'.brd-node{position:relative;font-family:var(--font-display);font-size:calc(34px * var(--bs));font-weight:700;color:var(--text);background:color-mix(in srgb,var(--text) 12%,transparent);border-radius:calc(20px * var(--bs));padding:calc(26px * var(--bs)) calc(28px * var(--bs)) calc(24px * var(--bs));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text) 24%,transparent);max-width:38%;text-align:center;line-height:1.25}',
'.brd-node.effect{background:color-mix(in srgb,var(--text) 16%,transparent);color:var(--text);box-shadow:inset 0 0 0 calc(2px * var(--bs)) color-mix(in srgb,var(--accent-text) 70%,transparent)}'
+'.brd-mark2{position:absolute;top:calc(12px * var(--bs));inset-inline-start:calc(16px * var(--bs));width:calc(9px * var(--bs));height:calc(9px * var(--bs));border-radius:50%;background:var(--accent-text);opacity:.9}',
'.brd-arrow{flex:0 0 auto;width:calc(110px * var(--bs));height:calc(44px * var(--bs))}',
'.brd-glyph{width:calc(58px * var(--bs));height:calc(58px * var(--bs));color:var(--accent-text)}',
'.brd-glyph.big{width:calc(92px * var(--bs));height:calc(92px * var(--bs))}',
'.brd-glyph.small{width:calc(40px * var(--bs));height:calc(40px * var(--bs));color:var(--accent-text)}',
'.brd-ticks{position:absolute;inset-block:auto;top:calc(-4px * var(--bs));left:0;right:0;height:calc(14px * var(--bs))}',
'.brd-ticks i{position:absolute;top:0;width:calc(2px * var(--bs));height:calc(14px * var(--bs));background:color-mix(in srgb,var(--accent) 45%,transparent);transform:translateX(-1px)}',
].join('');
document.head.appendChild(bstyle);

/* Board timing at the document's own tempo: a board lands in about a second at neutral and takes
   longer the calmer the register is. */
const bramp = (u, a, d) => ramp(u, a, d / E);

const boardPlace = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const frame = el('div', 'brd-map', wrap);
  const svg = bsvg('svg', { viewBox: '0 0 360 180', preserveAspectRatio: 'xMidYMid meet' }, frame);
  for (let lon = -150; lon <= 150; lon += 30) bsvg('line', { x1: lon + 180, y1: 0, x2: lon + 180, y2: 180, stroke: 'color-mix(in srgb, var(--text) 9%, transparent)', 'stroke-width': '0.3' }, svg);
  for (let lat = -60; lat <= 60; lat += 30) bsvg('line', { x1: 0, y1: 90 - lat, x2: 360, y2: 90 - lat, stroke: 'color-mix(in srgb, var(--text) 9%, transparent)', 'stroke-width': '0.3' }, svg);
  bsvg('path', { d: window.__WORLD__ || '', fill: 'color-mix(in srgb, var(--text) 24%, transparent)', stroke: 'color-mix(in srgb, var(--text) 38%, transparent)', 'stroke-width': '0.35' }, svg);
  const mx = props.lon + 180, my = 90 - props.lat;
  const ring = bsvg('circle', { cx: mx, cy: my, r: 2, fill: 'none', stroke: 'var(--accent)', 'stroke-width': '0.9' }, svg);
  ring.style.opacity = '0';
  const ring2 = bsvg('circle', { cx: mx, cy: my, r: 2, fill: 'none', stroke: 'var(--accent)', 'stroke-width': '0.6' }, svg);
  ring2.style.opacity = '0';
  const dot = bsvg('circle', { cx: mx, cy: my, r: 1.2, fill: 'var(--accent)' }, svg);
  dot.style.opacity = '0';
  const name = el('div', 'brd-lab brd-name', wrap); name.textContent = props.place;
  const det = props.detail ? el('div', 'brd-lab brd-det', wrap) : null;
  if (det) det.textContent = props.detail;
  const t = ctx.T(props.at);
  // The camera closes on the region before the marker lands: a pin on the whole world is a pin on
  // nothing. The viewBox is the camera, so the zoom costs nothing and the marker keeps its size on
  // screen by scaling its radius with the view it is drawn in.
  const RW = 96, RH = 48;
  const rx = clamp(mx - RW / 2, 0, 360 - RW), ry = clamp(my - RH / 2, 0, 180 - RH);
  return { el: wrap, update(u) {
    /* Present on the scene's first frame: only emphasis and motion wait for a cue. A component that faded in over the first half second opened its scene on a bare ground, and the renderer's opening-frame check measured it as a blank scene. */ const pf = 1;
    frame.style.opacity = pf; frame.style.transform = 'translateY(' + (1 - eOut(pf)) * 22 + 'px)';
    const z = eInOut(bramp(u, t - 1.5, 1.5));
    const vw = 360 + (RW - 360) * z, vh = 180 + (RH - 180) * z;
    const vx = 0 + (rx - 0) * z, vy = 0 + (ry - 0) * z;
    svg.setAttribute('viewBox', vx.toFixed(2) + ' ' + vy.toFixed(2) + ' ' + vw.toFixed(2) + ' ' + vh.toFixed(2));
    const k = vw / 360;
    const pd = bramp(u, t - 0.1, 0.4);
    dot.style.opacity = pd; dot.setAttribute('r', ((1.2 + 1.4 * eBack(pd)) * k).toFixed(3));
    const r1 = bramp(u, t, 1.1); ring.setAttribute('r', ((3 + 22 * eOut(r1)) * k).toFixed(3)); ring.style.opacity = (0.85 * (1 - r1)).toFixed(3); ring.setAttribute('stroke-width', (0.9 * k).toFixed(3));
    const r2 = bramp(u, t + 0.35, 1.1); ring2.setAttribute('r', ((3 + 22 * eOut(r2)) * k).toFixed(3)); ring2.style.opacity = (0.6 * (1 - r2)).toFixed(3); ring2.setAttribute('stroke-width', (0.6 * k).toFixed(3));
    const pn = bramp(u, t + 0.3, 0.5);
    name.style.opacity = pn; name.style.transform = 'translateY(' + (1 - eOut(pn)) * 14 + 'px)';
    if (det) det.style.opacity = 0.8 * bramp(u, t + 0.7, 0.5);
  } };
};

const boardTime = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const lab = el('div', 'brd-lab brd-det', wrap); lab.textContent = props.label;
  const bar = el('div', 'brd-time', wrap);
  const track = el('div', 'brd-track', bar);
  const fill = el('div', 'brd-fill', track);
  const cur = el('div', 'brd-cur', track);
  // One marker and no invented second number: a date is a point, and "2554" was this drawing making up
  // a year to have something to measure from. The line fades out to the left, which is what says
  // "before" without pretending the picture is a scale.
  const t1 = el('div', 'brd-tick', bar); t1.textContent = String(props.year); t1.style.left = '78%';
  const ticks = el('div', 'brd-ticks', track);
  const minor = [];
  for (let i = 1; i <= 4; i += 1) { const tick = el('i', '', ticks); tick.style.left = 78 * (i / 5) + '%'; minor.push(tick); }
  const mark = el('div', 'brd-mark', wrap); mark.textContent = props.date;
  const t = ctx.T(props.at);
  /**
   * The unit is one word and never breaks: it is sized to the width it is given instead.
   *
   * "نانومتر" came out as "نا" and "نومتر" whenever the slot narrowed - two boards in one scene split
   * the drawing share, and the unit's box shrank under the type. A word that measures a number cannot
   * be cut in half, so the type gives way: the unit starts at its own size and steps down until the
   * whole word fits on one line inside the slot.
   */
  const fitUnit = () => {
    if (!unit.textContent) return;
    unit.style.whiteSpace = 'nowrap';
    unit.style.overflowWrap = 'normal';
    unit.style.wordBreak = 'normal';
    // The slot is the frame's usable width, not the row's own box: the row is sized from its text, so
    // measuring against itself would always fit and the word would overflow the frame instead of
    // wrapping inside it. That overflow is what split "نانومتر" into two fragments outside the unit's
    // box, where the pixel gate could not see them.
    const slot = Math.round((wrap.clientWidth || 0) * 0.94);
    if (!slot) return;
    let size = parseFloat(unit.dataset.base || '') || parseFloat(getComputedStyle(unit).fontSize) || 20;
    if (!unit.dataset.base) unit.dataset.base = String(size);
    unit.style.fontSize = size + 'px';
    let guard = 0;
    while (unit.scrollWidth > slot && size > 9 && guard++ < 30) {
      size = Math.floor(size * 0.94);
      unit.style.fontSize = size + 'px';
    }
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fitUnit).observe(wrap);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitUnit);
  return { el: wrap, update(u) {
    const p = bramp(u, 0, 0.45);
    lab.style.opacity = 0.85 * p; track.style.opacity = p; t1.style.opacity = 0.7 * p;
    const g = eInOut(bramp(u, t - 0.3, 1.5));
    fill.style.width = 78 * g + '%';
    cur.style.left = 78 * g + '%';
    cur.style.opacity = p;
    minor.forEach((tick, i) => {
      const pt = bramp(u, t - 0.1 + i * 0.16, 0.35);
      tick.style.opacity = pt; tick.style.transform = 'translateX(-1px) scaleY(' + (0.2 + 0.8 * eOut(pt)).toFixed(3) + ')';
    });
    const pm = bramp(u, t + 0.9, 0.5);
    mark.style.opacity = pm; mark.style.transform = 'translateY(' + (1 - eOut(pm)) * 12 + 'px)';
  } };
};


/* ---------- the glyph a board puts beside its words ----------
   A board used to be two boxes of type. These are the shapes that say what the words are about:
   drawn, stroked in the identity's own colours, and they arrive with the board rather than before
   it, so the frame is never a still. */
const GLYPHS = {
  person: 'M12 6a3.2 3.2 0 1 0 0 6.4A3.2 3.2 0 0 0 12 6zM5.5 21c0-3.6 2.9-6.2 6.5-6.2s6.5 2.6 6.5 6.2',
  bolt: 'M13.5 3 6 13.5h4.5L9.8 21l7.7-10.6h-4.6z',
  cube: 'M12 3 4 7.5v9L12 21l8-4.5v-9L12 3zM4 7.5 12 12l8-4.5M12 12v9',
  ruler: 'M3 9h18v6H3zM7 9v3M11 9v4M15 9v3M19 9v4',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v8M9.5 10.5h5M9.5 13.5h5',
  atom: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  cell: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
};
const GLYPH_WORDS = [
  [['روح','أشخاص','اشخاص','شخص','نسمة','نسمه','قتيل','قتلى','ضحايا','سكان','ناس','حياة','عامل','عمال','عاملين','عاملون','موظف','موظفين','صنايعي','صنايعية'], 'person'],
  [['ميجاوات','ميجاواط','جيجاوات','كيلووات','واط','طاقة','كهرباء','قدرة'], 'bolt'],
  [['طن','أطنان','اطنان','حديد','غاز','وقود','فحم','نفط','بضاعة','بلوكة','بلوك','بلوكات','طوبة','طوب','حجر','حجارة'], 'cube'],
  [['متر','كم','كيلومتر','كيلومترين','ميل','مسافة','قطر','ارتفاع'], 'ruler'],
  [['سنة','سنوات','عام','أعوام','يوم','ساعة','دقيقة','ثانية','قرن','الميلاد','ميلاد','تاريخ'], 'clock'],
  [['دولار','جنيه','ريال','يورو','درهم','تكلفة','سعر','مليار','مليون'], 'coin'],
  [['انفجار','قنبلة','ذرية','انشطار','إشعاع','اشعاع','مفاعل','ذرة'], 'atom'],
];
/* A glyph is chosen by the word a board names, and it has to be that word. Matching on substrings
   put a clock over the word "عامل" on 17 Dec, because "عام" (a year) sits inside it, so a board
   counting workers drew a watch face. Arabic builds words by prefix and suffix, so the comparison is
   on whole words with the article allowed in front, not on whether one string occurs in another. */
const glyphWords = (text) =>
  String(text || '')
    .split(/[^\\p{L}\\p{N}]+/u)
    .map((token) => token.replace(/^ال/u, ''))
    .filter(Boolean);
const glyphKindOf = (text) => {
  const tokens = glyphWords(text);
  for (const [words, kind] of GLYPH_WORDS) {
    if (tokens.some((token) => words.indexOf(token) >= 0)) return kind;
  }
  return null;
};
const glyphFor = (text, fallback) => {
  const tokens = glyphWords(text);
  for (const [words, kind] of GLYPH_WORDS) {
    if (tokens.some((token) => words.indexOf(token) >= 0)) return kind;
  }
  return fallback;
};
const glyphSvg = (kind) => {
  const svg = bsvg('svg', { viewBox: '0 0 24 24', class: 'brd-glyph', 'aria-hidden': 'true' }, null);
  bsvg('path', { d: GLYPHS[kind] || GLYPHS.cell, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  return svg;
};

const boardQuantity = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  // No glyph. A shape that answers no word in the sentence is an ornament, and on the pyramids film it
  // sat stranded in the corner of the frame answering nothing. The board is the number, its unit, its
  // noun and the bar that gives it scale.
  const num = el('div', 'brd-num', wrap);
  const val = el('span', 'brd-val', num);
  // A quantity is a number and the measure it is counted in. A plan may name that measure in its unit
  // field or in its noun field; s8's board carried noun "نانومتر" and no unit at all, so the number drew with an
  // empty slot beside it and the ink gate refused the whole film - "the board drew no ink where its
  // unit goes". The measure is drawn wherever the plan put it, and the label is dropped rather than
  // repeating it: the board used to print "1,650 ميجاوات" over the label "ميجاوات".
  const unitText = String(props.unit || props.noun || '').trim();
  const nounText = String(props.noun || '').trim();
  const unit = el('span', 'brd-unit', num); unit.textContent = unitText;
  const repeated = !nounText || nounText === unitText;
  const noun = el('div', 'brd-lab brd-name', wrap); noun.textContent = repeated ? '' : nounText;
  // No bar. A horizontal track with a partial fill under a number is a progress indicator, whatever it
  // is meant to be: a quantity is carried by the number's size and position, not by a fill.
  const t = ctx.T(props.at);
  return { el: wrap, update(u) {
    // The board arrives when its number is spoken - the whole board, not only the digits. It used to
    // fade in on the scene's first frame with its noun and its unit and leave the digits until the
    // word that states them, so a scene whose number is cued two seconds in showed a card with
    // "نانومتر" and nothing to measure. Sharing one opacity fixed the half-drawn frame and left an
    // empty one, which is worse: there was nothing at all to read while the voice was still talking
    // about something else. One cue, one entrance, and the board leaves with its scene.
    // The board lands on its number's word rather than after it: the same 0.45-second entrance starting
    // at the cue put the figure on the frame a third of a second behind the voice.
    // The board is on the frame from its scene's first frame; only its arrival motion waits for the word.
    const g = eOut(bramp(u, t - 0.2, 0.3));
    wrap.style.opacity = 1;
    wrap.style.transform = 'translateY(' + ((1 - g) * 12).toFixed(1) + 'px) scale(' + (0.97 + 0.03 * g).toFixed(3) + ')';
    num.style.opacity = 1;
    // The digits the scene's caption writes, when the plan carries them: a board that printed
    // Arabic-Indic digits over a Latin-digit caption put one number in two numeral systems in the same
    // frame. Falls back to the formatted value for a plan built before this field existed.
    val.textContent = props.digits || fmt(props.value);
    val.style.direction = 'ltr';
    val.style.unicodeBidi = 'isolate';
    val.style.opacity = 1;
    unit.style.opacity = 1;
    noun.style.opacity = 1;
    // The number is drawn at its value and holds. It used to count up from zero over 1.4s, which put
    // numbers on the picture that the narration never says: on 17 Dec a film showed 326 and then 428
    // while the voice said seven hundred. A factual figure is not an animation; the motion is the
    // digits arriving, a short fade and a small settle.
    val.style.transform = 'scale(' + (0.92 + 0.08 * g).toFixed(3) + ')';
    noun.style.transform = 'translateY(' + (1 - g) * 12 + 'px)';
  } };
};

const boardChange = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const split = el('div', 'brd-split', wrap);
  const before = el('div', 'brd-half brd-before', split); const bt = el('div', 'brd-hl', before); bt.textContent = props.before;
  const after = el('div', 'brd-half brd-after', split); after.style.flex = '0 0 0%'; const at2 = el('div', 'brd-hl', after); at2.textContent = props.after;
  const rule = el('div', 'brd-rule', split);
  const t = ctx.T(props.at);
  return { el: wrap, update(u) {
    const p = bramp(u, 0, 0.45);
    split.style.opacity = p; split.style.transform = 'translateY(' + (1 - eOut(p)) * 20 + 'px)';
    const g = eInOut(bramp(u, t - 0.2, 1.2));
    // The new side arrives over the old one, and the rule is its leading edge: a line that slides on
    // its own says nothing, a line that a new state is pushing across the frame says what changed.
    after.style.flex = '0 0 ' + 50 * g + '%';
    after.style.overflow = 'hidden';
    rule.style.left = 50 + 50 * g + '%';
    rule.style.opacity = g > 0 ? 1 : 0;
    const pb = bramp(u, t - 0.6, 0.5); bt.style.opacity = pb * (1 - 0.85 * g); bt.style.transform = 'scale(' + (1 - 0.06 * g).toFixed(3) + ')';
    const pa = bramp(u, t + 0.55, 0.5); at2.style.opacity = pa; at2.style.transform = 'scale(' + (0.92 + 0.08 * eBack(pa)) + ')';
  } };
};

/**
 * A framed portrait with the name set beneath it.
 *
 * The first template that composes two things side by side needs one half that does not change: this
 * is that half. It is a card - a border, a stylised head and shoulders, the name under the frame -
 * because a real photograph of a named person is usually not licensed, and the wrong face is worse
 * than no face. When a licensed image is supplied it fills the frame and the credit carries it; the
 * drawing stays the fallback, never a stock photograph of somebody else.
 */
const boardPortrait = (props, ctx) => {
  const wrap = el('div', 'brd prt', null);
  const frame = el('div', 'prt-frame', wrap);
  const name = el('div', 'prt-name', wrap); name.textContent = props.name || '';
  if (props.credit) { const cr = el('div', 'prt-credit', wrap); cr.textContent = props.credit; }
  const art = props.image ? null : bsvg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'xMidYMid slice' }, frame);
  if (art) {
    // The same silhouette the scale uses, cropped to head and shoulders: one drawing language across
    // the film, so a person looks like the film's person wherever they appear.
    const tone = 'color-mix(in srgb, var(--accent) 34%, var(--text))';
    // Inset from the border: a figure that runs into the frame reads as a crop, not a portrait.
    bsvg('circle', { cx: 50, cy: 36, r: 16, fill: tone }, art);
    bsvg('path', { d: 'M22 92 L26 68 Q50 53 74 68 L78 92 Z', fill: tone }, art);
  } else {
    frame.style.backgroundImage = 'url(' + props.image + ')';
  }
  const t = ctx.T(props.at);
  return { el: wrap, update(u) {
    const p = bramp(u, 0, 0.5);
    frame.style.opacity = p;
    frame.style.transform = 'scale(' + (0.94 + 0.06 * eOut(p)).toFixed(3) + ')';
    const pn = bramp(u, t + 0.2, 0.5);
    name.style.opacity = pn;
    name.style.transform = 'translateY(' + (1 - eOut(pn)) * 8 + 'px)';
  } };
};

const boardCause = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const row = el('div', 'brd-chain', wrap);
  const a = el('div', 'brd-node', row); el('span', 'brd-mark2', a);
  const glyphA = glyphSvg(glyphFor(props.cause, 'bolt')); a.appendChild(glyphA);
  a.appendChild(document.createTextNode(props.cause));
  const svg = bsvg('svg', { viewBox: '0 0 120 40', class: 'brd-arrow' }, row);
  const path = bsvg('path', { d: 'M6 20 H96 M84 9 L100 20 L84 31', fill: 'none', stroke: 'var(--accent)', 'stroke-width': '3.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  const b = el('div', 'brd-node effect', row); el('span', 'brd-mark2', b);
  // A different shape from the cause's: two boxes with the same mark read as one thing said twice.
  // A node that names no thing gets no glyph. The fallback used to alternate to a person, so
  // "ارتفعت الحرارة" was drawn with a person beside it - which on a story about gas and heat reads
  // as people, and is the wrong fact on the wrong board.
  const glyphBKind = glyphKindOf(props.effect);
  const glyphB = glyphBKind ? glyphSvg(glyphBKind) : null;
  if (glyphB) { glyphB.classList.add('small'); b.appendChild(glyphB); }
  b.appendChild(document.createTextNode(props.effect));
  if (PLAN.direction === 'rtl') svg.style.transform = 'scaleX(-1)';
  const len = 110;
  path.setAttribute('stroke-dasharray', String(len));
  path.setAttribute('stroke-dashoffset', String(len));
  const t = ctx.T(props.at);
  return { el: wrap, update(u) {
    const pa = bramp(u, 0, 0.45);
    a.style.opacity = pa; a.style.transform = 'translateX(' + (1 - eOut(pa)) * 20 * DIR + 'px)';
    const pg = eInOut(bramp(u, t - 0.2, 0.9));
    path.setAttribute('stroke-dashoffset', String(len * (1 - pg)));
    const pb = bramp(u, t + 0.75, 0.5);
    b.style.opacity = pb; b.style.transform = 'scale(' + (0.9 + 0.1 * eBack(pb)) + ')';
    const ga = bramp(u, 0.1, 0.4); glyphA.style.opacity = ga;
    if (glyphB) {
      const gb = bramp(u, t + 0.75, 0.4);
      glyphB.style.opacity = gb;
      glyphB.style.transform = 'scale(' + (0.7 + 0.3 * eBack(gb)) + ')';
    }
  } };
};

C.board = (props, ctx) => {
  if (props.relation === 'place') return boardPlace(props, ctx);
  if (props.relation === 'portrait') return boardPortrait(props, ctx);
  if (props.relation === 'time') return boardTime(props, ctx);
  if (props.relation === 'quantity') return boardQuantity(props, ctx);
  if (props.relation === 'change') return boardChange(props, ctx);
  return boardCause(props, ctx);
};

/* ---------- processes: a mechanism the sentence names, drawn as the mechanism ---------- */
/* A board answers "what shape is this sentence"; a process answers "how does it work". Fission
   drawn as a chain of nuclei splitting is convincing because it is correct: the neutrons are the
   thing that makes it a chain, and the eye reads the causality without a caption. Colour comes from
   the theme like everything else, so a channel's explosion is drawn in its own accent. */
const PFX = 'var(--accent)';
const processLabel = (props) => (props && typeof props.label === 'string' ? props.label : '');

const processFission = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const frame = el('div', 'brd-map', wrap);
  const svg = bsvg('svg', { viewBox: '45 8 270 164', preserveAspectRatio: 'xMidYMid meet' }, frame);
  const label = el('div', 'brd-lab brd-det', wrap); label.textContent = processLabel(props);
  const gens = Math.min(3, Math.max(2, Number(props.generations) || 3));
  // A fixed tree, so the drawing is the same every render: three generations fanning out from one
  // nucleus. Two neutrons leave each split, which is why a chain reaction is a chain.
  const TREE = [[[180, 95]], [[115, 58], [245, 132]], [[58, 26], [168, 84], [198, 112], [302, 166]]];
  const nuclei = [];
  for (let g = 0; g < gens; g++) TREE[g].forEach(([x, y]) => nuclei.push({ g, x, y }));
  const drawNucleus = (n) => {
    const grp = bsvg('g', {}, svg);
    const halo = bsvg('circle', { cx: n.x, cy: n.y, r: 13, fill: 'none', stroke: PFX, 'stroke-width': '0.9' }, grp);
    halo.style.opacity = '0';
    const frag = [];
    for (const dx of [-1, 1]) {
      const c = bsvg('circle', { cx: n.x, cy: n.y, r: 8.5, fill: 'color-mix(in srgb, var(--accent) 34%, transparent)', stroke: PFX, 'stroke-width': '1.1' }, grp);
      frag.push({ c, dx });
    }
    const protons = [];
    for (let i = 0; i < 3; i++) {
      const p = bsvg('circle', { cx: n.x + Math.cos((i / 3) * 6.28) * 4, cy: n.y + Math.sin((i / 3) * 6.28) * 4, r: 1.5, fill: PFX }, grp);
      protons.push(p);
    }
    return { n, grp, halo, frag, protons };
  };
  const drawn = nuclei.map(drawNucleus);
  const neutrons = [];
  const childrenOf = (g, i) => (g + 1 < gens ? [TREE[g + 1][i * 2], TREE[g + 1][i * 2 + 1]] : []);
  const t0 = ctx.T(props.at);
  return { el: wrap, update(u) {
    /* Present on the scene's first frame: only emphasis and motion wait for a cue. A component that faded in over the first half second opened its scene on a bare ground, and the renderer's opening-frame check measured it as a blank scene. */ const pf = 1;
    frame.style.opacity = pf; frame.style.transform = 'translateY(' + (1 - eOut(pf)) * 18 + 'px) scale(' + (1 + 0.02 * clamp(u / 7)).toFixed(4) + ')';
    label.style.opacity = 0.8 * bramp(u, t0 + 0.4, 0.5);
    // Each generation is its own beat, a little after the one before it.
    drawn.forEach((d) => {
      const start = t0 + d.n.g * 0.85;
      const appear = bramp(u, start - 0.45, 0.35);
      const split = eInOut(bramp(u, start, 0.45));
      d.grp.style.opacity = appear > 0 ? 1 : 0;
      d.frag.forEach((f) => {
        f.c.setAttribute('cx', (d.n.x + f.dx * 7 * split).toFixed(2));
        f.c.setAttribute('cy', (d.n.y - 2 * split).toFixed(2));
        f.c.setAttribute('r', (8.5 - 1.5 * split).toFixed(2));
      });
      d.protons.forEach((p) => { p.style.opacity = String(Math.max(0, 1 - split * 1.6)); });
      const ring = bramp(u, start + 0.1, 0.6);
      d.halo.setAttribute('r', (10 + 16 * eOut(ring)).toFixed(2));
      d.halo.style.opacity = String(ring > 0 && ring < 1 ? 0.75 * (1 - ring) : 0);
    });
    // The neutrons that make it a chain: they leave the split and travel to the next generation.
    if (!neutrons.length) {
      drawn.forEach((d) => {
        childrenOf(d.n.g, TREE[d.n.g].findIndex(([x, y]) => x === d.n.x && y === d.n.y)).forEach((child, k) => {
          const dot = bsvg('circle', { cx: d.n.x, cy: d.n.y, r: 1.9, fill: PFX }, svg);
          dot.style.opacity = '0';
          neutrons.push({ dot, from: d.n, to: { x: child[0], y: child[1] }, k, g: d.n.g });
        });
      });
    }
    neutrons.forEach((nt) => {
      const start = t0 + nt.g * 0.85 + 0.42;
      const p = bramp(u, start, 0.4);
      const on = p > 0 && p < 1;
      nt.dot.style.opacity = on ? '1' : '0';
      const bow = nt.k === 0 ? -1 : 1;
      const mx = (nt.from.x + nt.to.x) / 2 + bow * 10;
      const my = (nt.from.y + nt.to.y) / 2 - 12;
      const x = (1 - p) * (1 - p) * nt.from.x + 2 * (1 - p) * p * mx + p * p * nt.to.x;
      const y = (1 - p) * (1 - p) * nt.from.y + 2 * (1 - p) * p * my + p * p * nt.to.y;
      nt.dot.setAttribute('cx', x.toFixed(2));
      nt.dot.setAttribute('cy', y.toFixed(2));
    });
  } };
};

const processExplosion = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const frame = el('div', 'brd-map', wrap);
  const svg = bsvg('svg', { viewBox: '0 0 360 180', preserveAspectRatio: 'xMidYMid meet' }, frame);
  // The city is a silhouette, drawn from a fixed pattern so the frame is the same every render: a
  // skyline is what makes the scale of the thing legible, and it is not a sticker.
  const sky = bsvg('g', {}, svg);
  const heights = [10, 16, 8, 22, 12, 26, 14, 9, 18, 11, 20, 13, 7, 24, 15, 10];
  heights.forEach((h, i) => {
    const w = 22;
    bsvg('rect', { x: 2 + i * w, y: 172 - h, width: w - 3, height: h, fill: 'color-mix(in srgb, var(--text) 22%, transparent)' }, sky);
  });
  const ground = bsvg('rect', { x: 0, y: 172, width: 360, height: 8, fill: 'color-mix(in srgb, var(--text) 14%, transparent)' }, svg);
  const flash = bsvg('circle', { cx: 180, cy: 74, r: 1, fill: PFX }, svg);
  const ball = bsvg('circle', { cx: 180, cy: 74, r: 1, fill: 'color-mix(in srgb, var(--accent) 70%, white)', opacity: '0.95' }, svg);
  const stem = bsvg('path', { d: 'M172 172 C166 140 164 112 172 92 L188 92 C196 112 194 140 188 172 Z', fill: 'color-mix(in srgb, var(--accent) 40%, var(--surface))' }, svg);
  const cap = bsvg('ellipse', { cx: 180, cy: 80, rx: 1, ry: 1, fill: 'color-mix(in srgb, var(--accent) 46%, var(--surface))' }, svg);
  const capTop = bsvg('ellipse', { cx: 180, cy: 66, rx: 1, ry: 1, fill: 'color-mix(in srgb, var(--accent) 60%, var(--surface))' }, svg);
  const ring = bsvg('circle', { cx: 180, cy: 74, r: 1, fill: 'none', stroke: PFX, 'stroke-width': '1.4' }, svg);
  const label = el('div', 'brd-lab brd-det', wrap); label.textContent = processLabel(props);
  const t0 = ctx.T(props.at);
  const soft = 1;
  return { el: wrap, update(u) {
    /* Present on the scene's first frame: only emphasis and motion wait for a cue. A component that faded in over the first half second opened its scene on a bare ground, and the renderer's opening-frame check measured it as a blank scene. */ const pf = 1;
    frame.style.opacity = pf;
    sky.style.opacity = String(0.9 * pf);
    ground.style.opacity = String(pf);
    const fl = bramp(u, t0, 0.22);
    flash.setAttribute('r', (2 + 46 * eOut(fl)).toFixed(2));
    flash.style.opacity = String(fl > 0 ? Math.max(0, 1 - fl * 1.4) : 0);
    const fb = eOut(bramp(u, t0 + 0.05, 0.7));
    ball.setAttribute('r', (1 + 26 * fb).toFixed(2));
    ball.style.opacity = String(fb > 0 ? Math.max(0, 0.95 - 0.45 * bramp(u, t0 + 0.8, 1.2)) : 0);
    const st = eInOut(bramp(u, t0 + 0.25, 1.1));
    stem.style.opacity = String(st > 0 ? 0.9 : 0);
    stem.setAttribute('transform', 'translate(180 172) scale(1 ' + (0.02 + 0.98 * st).toFixed(3) + ') translate(-180 -172)');
    const cp = eOut(bramp(u, t0 + 0.5, 1.0)) * (1 + 0.06 * clamp((u - t0 - 1.5) / 4));
    cap.setAttribute('rx', (1 + 44 * cp).toFixed(2)); cap.setAttribute('ry', (1 + 15 * cp).toFixed(2));
    cap.style.opacity = String(cp > 0 ? 0.92 : 0);
    capTop.setAttribute('rx', (1 + 30 * cp).toFixed(2)); capTop.setAttribute('ry', (1 + 13 * cp).toFixed(2));
    capTop.style.opacity = String(cp > 0 ? 0.8 : 0);
    const rg = bramp(u, t0 + 0.18, 2.0);
    ring.setAttribute('r', (2 + 150 * eOut(rg)).toFixed(2));
    ring.style.opacity = String(rg > 0 && rg < 1 ? 0.55 * (1 - rg) : 0);
    label.style.opacity = 0.8 * bramp(u, t0 + 1.1, 0.5);
  } };
};

C.process = (props, ctx) => (props.relation === 'fission' ? processFission(props, ctx) : processExplosion(props, ctx));

/* ---------- parts: the reusable drawings a figure is composed from ---------- */
/* Each part is drawn in its own 0-100 box and placed by the figure, so a part is written once and
   used by every sentence that names it. Colour comes from the tone the figure asks for, which is a
   role, never a hex: the identity still decides what the frame looks like. */
const PART_TONE = { accent: 'var(--accent)', text: 'var(--text)', muted: 'var(--muted)', surface: 'var(--surface)' };
const FLAGS = {
  jp: [['rect', { x: 0, y: 0, width: 100, height: 66, fill: 'var(--text)' }], ['circle', { cx: 50, cy: 33, r: 18, fill: '#B02418' }]],
  eg: [['rect', { x: 0, y: 0, width: 100, height: 22, fill: '#B02418' }], ['rect', { x: 0, y: 22, width: 100, height: 22, fill: 'var(--text)' }], ['rect', { x: 0, y: 44, width: 100, height: 22, fill: '#111' }], ['circle', { cx: 50, cy: 33, r: 5, fill: '#C9A227' }]],
  us: [['rect', { x: 0, y: 0, width: 100, height: 66, fill: 'var(--text)' }], ['rect', { x: 0, y: 0, width: 42, height: 36, fill: '#1B2E6B' }], ['rect', { x: 0, y: 8, width: 100, height: 6, fill: '#B02418' }], ['rect', { x: 0, y: 22, width: 100, height: 6, fill: '#B02418' }], ['rect', { x: 0, y: 36, width: 100, height: 6, fill: '#B02418' }], ['rect', { x: 0, y: 50, width: 100, height: 6, fill: '#B02418' }]],
  sa: [['rect', { x: 0, y: 0, width: 100, height: 66, fill: '#0B6B3A' }], ['rect', { x: 18, y: 26, width: 64, height: 4, fill: 'var(--text)' }], ['rect', { x: 26, y: 38, width: 48, height: 3, fill: 'var(--text)' }]],
  fr: [['rect', { x: 0, y: 0, width: 34, height: 66, fill: '#1B2E6B' }], ['rect', { x: 34, y: 0, width: 33, height: 66, fill: 'var(--text)' }], ['rect', { x: 67, y: 0, width: 33, height: 66, fill: '#B02418' }]],
  gb: [['rect', { x: 0, y: 0, width: 100, height: 66, fill: '#1B2E6B' }], ['rect', { x: 0, y: 27, width: 100, height: 12, fill: 'var(--text)' }], ['rect', { x: 44, y: 0, width: 12, height: 66, fill: 'var(--text)' }], ['rect', { x: 0, y: 30, width: 100, height: 6, fill: '#B02418' }], ['rect', { x: 47, y: 0, width: 6, height: 66, fill: '#B02418' }]],
  de: [['rect', { x: 0, y: 0, width: 100, height: 22, fill: '#111' }], ['rect', { x: 0, y: 22, width: 100, height: 22, fill: '#B02418' }], ['rect', { x: 0, y: 44, width: 100, height: 22, fill: '#C9A227' }]],
};
const PARTS = {
  flag: (tone, opts) => {
    const code = String((opts && opts.country) || '').toLowerCase();
    const flag = FLAGS[code];
    if (flag) return flag.map(([tag, attrs]) => [tag, attrs]);
    // No country given or one we do not hold: a plain banner, never a guess at a nation's flag.
    return [['rect', { x: 0, y: 0, width: 100, height: 66, fill: tone }], ['rect', { x: 0, y: 22, width: 100, height: 10, fill: 'var(--bg)', opacity: '0.5' }]];
  },
  // A stone block: the thing the pyramids are made of, and the subject of the scale sentence in the
  // film. Drawn with a lit top and a shaded side and two courses, the way the route's marks are, so a
  // block looks like stone wherever it appears.
  block: (tone) => [
    ['rect', { x: 8, y: 30, width: 84, height: 62, fill: tone }],
    ['polygon', { points: '8,30 92,30 78,18 22,18', fill: tone, opacity: '0.55' }],
    ['polygon', { points: '92,30 92,92 84,92 84,22', fill: '#000', opacity: '0.25' }],
    ['line', { x1: 8, y1: 56, x2: 92, y2: 56, stroke: 'var(--bg)', 'stroke-width': 1.6, opacity: '0.5' }],
    ['line', { x1: 44, y1: 56, x2: 44, y2: 92, stroke: 'var(--bg)', 'stroke-width': 1.6, opacity: '0.5' }],
    ['line', { x1: 62, y1: 30, x2: 62, y2: 56, stroke: 'var(--bg)', 'stroke-width': 1.6, opacity: '0.5' }],
  ],
  person: (tone) => [
    // One silhouette, not parts placed beside each other: the arms are part of the outline, the legs meet
    // the torso, and nothing has a gap to get wrong. The head sits on the shoulders rather than above
    // them, and low enough that the frame's crop cannot cut it.
    ['circle', { cx: 50, cy: 26, r: 10, fill: tone }],
    ['path', { d: 'M36 36 L30 40 L30 72 L35 72 L36 60 L36 64 L39 92 L48 92 L50 66 L52 92 L61 92 L64 64 L64 60 L65 72 L70 72 L70 40 L64 36 Z', fill: tone }],
  ],
  // A wave with its wavelength marked: the thing a sentence about light actually names.
  wave: (tone) => {
    const out = [['line', { x1: 2, y1: 62, x2: 98, y2: 62, stroke: tone, 'stroke-width': 1.2, opacity: '0.35' }]];
    const d = [];
    for (let i = 0; i <= 100; i += 2) d.push((i === 0 ? 'M' : 'L') + i + ' ' + (62 - 26 * Math.sin((i / 100) * Math.PI * 4)).toFixed(2));
    out.push(['path', { d: d.join(' '), fill: 'none', stroke: tone, 'stroke-width': 3.4, 'stroke-linecap': 'round' }]);
    // One wavelength, marked between two crests.
    out.push(['line', { x1: 25, y1: 30, x2: 75, y2: 30, stroke: tone, 'stroke-width': 1.4, opacity: '0.8' }]);
    out.push(['line', { x1: 25, y1: 26, x2: 25, y2: 34, stroke: tone, 'stroke-width': 1.4, opacity: '0.8' }]);
    out.push(['line', { x1: 75, y1: 26, x2: 75, y2: 34, stroke: tone, 'stroke-width': 1.4, opacity: '0.8' }]);
    return out;
  },
  city: (tone) => {
    // A skyline, not a bar chart: unequal widths, buildings touching each other, windows, and a
    // ground line. Evenly spaced bars of one width read as data, which is a different sentence.
    const out = [['rect', { x: 2, y: 88, width: 96, height: 3, fill: tone, opacity: '0.55' }]];
    const blocks = [[4, 20, 46], [24, 14, 30], [38, 18, 62], [56, 12, 38], [68, 20, 54], [88, 10, 34]];
    blocks.forEach(([x, w, h], i) => {
      out.push(['rect', { x, y: 88 - h, width: w, height: h, fill: tone, opacity: i % 2 ? '0.8' : '1' }]);
      for (let wy = 88 - h + 6; wy < 82; wy += 9) {
        for (let wx = x + 3; wx < x + w - 3; wx += 7) {
          out.push(['rect', { x: wx, y: wy, width: 2.6, height: 3.2, fill: 'var(--bg)', opacity: '0.65' }]);
        }
      }
    });
    return out;
  },
  atom: (tone) => [
    ['circle', { cx: 50, cy: 50, r: 8, fill: tone }],
    ['ellipse', { cx: 50, cy: 50, rx: 42, ry: 16, fill: 'none', stroke: tone, 'stroke-width': '2', transform: 'rotate(0 50 50)' }],
    ['ellipse', { cx: 50, cy: 50, rx: 42, ry: 16, fill: 'none', stroke: tone, 'stroke-width': '2', transform: 'rotate(60 50 50)' }],
    ['ellipse', { cx: 50, cy: 50, rx: 42, ry: 16, fill: 'none', stroke: tone, 'stroke-width': '2', transform: 'rotate(120 50 50)' }],
  ],
  mushroom: (tone) => [
    ['path', { d: 'M42 92 C40 70 40 56 45 44 L55 44 C60 56 60 70 58 92 Z', fill: tone, opacity: '0.85' }],
    ['ellipse', { cx: 50, cy: 40, rx: 30, ry: 14, fill: tone }],
    ['ellipse', { cx: 50, cy: 30, rx: 20, ry: 11, fill: tone, opacity: '0.8' }],
  ],
  reactor: (tone) => [
    ['path', { d: 'M34 92 C34 62 40 44 50 36 C60 44 66 62 66 92 Z', fill: tone }],
    ['rect', { x: 16, y: 76, width: 24, height: 16, fill: tone, opacity: '0.7' }],
    ['rect', { x: 62, y: 70, width: 22, height: 22, fill: tone, opacity: '0.7' }],
  ],
  planet: (tone) => [
    ['circle', { cx: 50, cy: 50, r: 26, fill: tone }],
    ['ellipse', { cx: 50, cy: 52, rx: 44, ry: 10, fill: 'none', stroke: tone, 'stroke-width': '2.5', opacity: '0.75' }],
  ],
  stars: (tone) => {
    const out = [['circle', { cx: 50, cy: 50, r: 34, fill: tone, opacity: '0.18' }]];
    const pts = [[20, 22], [34, 44], [58, 18], [72, 38], [80, 62], [26, 66], [46, 78], [64, 72], [88, 30], [14, 48]];
    pts.forEach(([x, y], i) => out.push(['circle', { cx: x, cy: y, r: i % 3 === 0 ? 2.4 : 1.4, fill: tone }]));
    return out;
  },
  pyramid: (tone) => {
    // A pyramid, not a triangle: courses of stone, a shadow on one face and the plateau it stands on.
    // The narration of the film this was written for says the pyramids are still standing, and no
    // picture in the film said it.
    const out = [
      ['path', { d: 'M50 8 L92 88 L8 88 Z', fill: tone, opacity: '0.92' }],
      ['path', { d: 'M50 8 L92 88 L50 88 Z', fill: tone, opacity: '0.6' }],
    ];
    for (let y = 24; y < 84; y += 8) {
      const half = ((y - 8) / 80) * 42;
      out.push(['line', { x1: 50 - half, y1: y, x2: 50 + half, y2: y, stroke: 'var(--bg)', 'stroke-width': '0.9', opacity: '0.55' }]);
    }
    out.push(['rect', { x: 2, y: 88, width: 96, height: 4, fill: tone, opacity: '0.5' }]);
    return out;
  },
  book: (tone) => [
    ['path', { d: 'M50 24 C40 18 26 18 14 22 L14 78 C26 74 40 74 50 80 Z', fill: tone, opacity: '0.9' }],
    ['path', { d: 'M50 24 C60 18 74 18 86 22 L86 78 C74 74 60 74 50 80 Z', fill: tone, opacity: '0.7' }],
  ],
  pin: (tone) => [
    ['path', { d: 'M50 92 C50 92 24 62 24 44 A26 26 0 0 1 76 44 C76 62 50 92 50 92 Z', fill: tone }],
    ['circle', { cx: 50, cy: 44, r: 9, fill: 'var(--bg)' }],
  ],
  chart: (tone) => [
    ['rect', { x: 14, y: 78, width: 72, height: 3, fill: tone }],
    ['rect', { x: 14, y: 20, width: 3, height: 61, fill: tone }],
    ['rect', { x: 26, y: 58, width: 12, height: 20, fill: tone, opacity: '0.85' }],
    ['rect', { x: 44, y: 44, width: 12, height: 34, fill: tone, opacity: '0.85' }],
    ['rect', { x: 62, y: 28, width: 12, height: 50, fill: tone }],
  ],
  arrow: (tone) => [
    ['path', { d: 'M8 50 H70 M54 34 L72 50 L54 66', fill: 'none', stroke: tone, 'stroke-width': '6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
  ],
};

const drawPart = (parent, name, tone, opts) => {
  const build = PARTS[name];
  const grp = bsvg('g', {}, parent);
  if (!build) return grp;
  build(tone, opts).forEach(([tag, attrs]) => bsvg(tag, attrs, grp));
  return grp;
};

/**
 * The ground every drawing stands on.
 *
 * Two layers and no line between them: the surface is a gradient that starts at nothing at the horizon
 * and darkens toward the viewer, so the horizon is where two values meet rather than a rule drawn across
 * the frame. It runs well past the frame on both sides, because a band that stops short of an edge reads
 * as a bug at the edge where it stops.
 */
const bandLayers = (frame) => {
  const ground = el('div', 'fig-ground', frame);
  ground.style.cssText = 'position:absolute;left:-40%;right:-40%;bottom:0;height:30%;background:linear-gradient(to bottom,rgba(0,0,0,0) 0%,rgba(0,0,0,.10) 22%,rgba(0,0,0,.34) 55%,rgba(0,0,0,.62) 100%);z-index:0;pointer-events:none';
  return { ground };
};

const figurePart = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const frame = el('div', 'brd-map', wrap);
  // A figure lives in a 16:9 stage, not a square one: the parts are drawn in a 0-100 box and the
  // frame letterboxes them, so a wide frame stays wide and the labels keep their room underneath.
  // Both of these are placeholders. fitScene overwrites the frame's aspect, height, width and
  // maxHeight with a computed pixel budget before the scene is measured, so nothing written here
  // decides how big a figure draws. On 2026-12-16 a change to the line below was shipped as the fix
  // for thin figures and moved not one pixel: the budget inside fitScene is the lever.
  frame.style.aspectRatio = '16 / 9';
  // A 16:9 box, not a square one. A square drawing letterboxed inside a wide frame left a centred shape
  // with empty ground either side of it, which is the widget he was looking at. The parts are placed in
  // a 160-wide box now, so the drawing spreads across the frame and can bleed off an edge.
  // The band. A figure scene composes as a landscape: ground and a horizon that run the frame's full
  // width, with the objects standing on the horizon at the band's own height. They are HTML boxes rather
  // than SVG shapes so they reach both edges exactly - a square view box letterboxes inside a wide frame,
  // which is what left a horizon that stopped short of the edge.
  bandLayers(frame);
  // Slice, not meet: the drawing covers the frame instead of letterboxing inside it, so a part's x is a
  // fraction of the frame's width rather than of a box in the middle of it. Meet was why two objects sat
  // in the left two thirds with the right third empty.
  const svg = bsvg('svg', { viewBox: '0 0 300 100', preserveAspectRatio: 'xMidYMid slice' }, frame);
  // The frame is 16:9 and the drawing is square, so the SVG fills the frame and letterboxes inside
  // it. Left on its own aspect the SVG was taller than the frame and the part was clipped away.
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.display = 'block';
  const parts = Array.isArray(props.parts) ? props.parts : [];
  // The label row is shown when a part has a name. It was hidden because on the film's s4 the part
  // names repeated the first words of the caption - but a drawn panel with no words on it tells a
  // viewer nothing at all: the zodiac film delivered nine bare orange shapes, a chart and a bar row
  // among them, and the owner read that as the platform not understanding its own script. The name
  // is the panel's own subject, taken from the sentence the plan was made from; when a part has no
  // name the row stays hidden rather than drawing an empty line.
  const labelRow = el('div', '', wrap);
  labelRow.style.display = parts.some((part) => typeof part.label === 'string' && part.label.trim()) ? 'flex' : 'none';
  const drawn = parts.map((p) => {
    const tone = PART_TONE[p.tone || 'accent'];
    const box = 100 / Math.max(1, parts.length);
    // Off centre by default: the composition is pushed left of the middle rather than centred in it.
    // Spread along the horizon rather than stacked in the middle: one object stands right of centre and
    // may run off the edge; several distribute across the band, the outermost bleeding past it.
    // A part that names where it goes sits there, mapped into the band with a margin so it cannot be
    // clipped in half at the frame edge; only a part with no place of its own is distributed along the
    // horizon. Distributing everything is what drew a planet as a half-disc at the edge of the frame.
    const n = Math.max(1, parts.length);
    const scale = typeof p.scale === 'number' ? p.scale : 0.8;
    const grp = bsvg('g', {}, svg);
    // A part at scale 1 covers about a fifth of the frame, which is what the composition rule counts.
    // The base sits on the horizon: the art is drawn in a 100-unit box, so its bottom is placed at y = 74
    // and the object stands on the ground instead of floating over it.
    // One or two objects stand at the band's full height and sit in opposite thirds; from three up they
    // share the band. Smaller objects clustered in the middle left a gap the eye reads as an error.
    // A lone part is the scene's subject, and the subject owns the frame: the art inside a part's
    // 100-unit box is drawn well inside it, so the band's own scale left a planet at about a quarter
    // of the frame height. A subject gets the frame - the multiplier is measured on the film, not
    // guessed - and a part among several keeps the band's scale.
    const subjectScale = parts.length === 1 ? ${FIGURE_SUBJECT_SCALE} : 1;
    const wanted = Math.max(parts.length > 1 ? 1.45 : 0, (${FIGURE_BAND_HEIGHT} * scale * subjectScale) / Math.sqrt(Math.max(1, Math.min(2, parts.length))) / Math.sqrt(Math.max(1, parts.length - 1)));
    const size = Math.min(wanted, 1);
    // The plan places parts in a 0-100 frame and checks that their boxes stay inside it. The stage drew
    // them into a narrower band (52 to 278 of 300), so a gap the plan calls clear was two thirds of its
    // width on screen while each part is about 85 stage units wide: two parts 35 units apart in the plan
    // were drawn 79 units apart with 85-unit bodies, one on the other's shoulder. The stage now maps the
    // plan's frame one to one - x/100 of the stage - and keeps the art inside the edge by its own half
    // width, so the frame the planner reasons about is the frame that is drawn.
    const ART_HALF = 42 * size;
    const x = typeof p.x === 'number'
      ? Math.max(ART_HALF, Math.min(300 - ART_HALF, (Math.max(0, Math.min(100, p.x)) / 100) * 300))
      : (n === 1 ? 186 : 36 + (parts.indexOf(p) * 228) / (n - 1));
    const horizon = parts.length > 1 ? 96 : 88;
    // A transform is a LIST, not a nesting: "translate(x y scale(s) translate(-50 -100))" is invalid SVG and
    // Chrome drops the whole attribute, which drew every part of a multi-part figure at the origin, one on
    // top of another - the placement test measured the same box twice and was right. The three subject
    // groups below had the same shape.
    const inner = bsvg('g', { transform: 'translate(' + x.toFixed(2) + ' ' + horizon + ') scale(' + size.toFixed(3) + ') translate(-50 -100)' }, grp);
    drawPart(inner, p.part, tone, p);
    const label = el('div', 'brd-lab brd-det', labelRow);
    label.textContent = p.label || '';
    label.style.fontSize = '22px';
    return { p, grp, label, at: ctx.T(typeof p.at === 'number' ? p.at : 0) };
  });
  const caption = props.caption ? el('div', 'brd-lab brd-name', null) : null;
  if (caption) {
    caption.textContent = props.caption;
    caption.style.fontSize = '32px';
    wrap.insertBefore(caption, frame);
  }
  return { el: wrap, update(u) {
    /* Present on the scene's first frame: only emphasis and motion wait for a cue. A component that faded in over the first half second opened its scene on a bare ground, and the renderer's opening-frame check measured it as a blank scene. */ const pf = 1;
    frame.style.opacity = pf;
    drawn.forEach((d) => {
      // A part belongs to its scene, not to the word that names it. It used to be drawn only once
      // its cue arrived, so a figure scene opened on an empty stage while the narration was still
      // saying what was about to be drawn: measured on the film's own frames, the board-and-figure
      // scene drew 0.63% of the frame a second into itself. The drawing is there from the first
      // frame now and only its motion lands on the cue - the same split the board uses, where the
      // shape and the noun are present and only the number waits for its word.
      const p = eOut(bramp(u, d.at, 0.55));
      d.grp.style.opacity = '1';
      d.grp.setAttribute('transform', 'translate(0 ' + ((1 - p) * 8).toFixed(2) + ')');
      d.label.style.opacity = '0.85';
    });
    if (caption) caption.style.opacity = '0.9';
  } };
};

/**
 * The route: a path across the frame with the sentence's own thing travelling along it.
 *
 * Drawn at scene scale - the frame is the picture, not a plate in the middle of one - because a route
 * that fits in a small box reads as an icon of a route rather than as the journey the voice describes.
 * Each item arrives on its own beat after the component's cue, so the picture keeps moving while the
 * sentence is being said instead of arriving once and holding.
 */
const routePart = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const frame = el('div', 'brd-route', wrap);
  const svg = bsvg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none' }, frame);
  svg.style.width = '100%';
  svg.style.height = '100%';
  const across = props.direction === 'across';
  const rising = props.direction !== 'down';
  const x0 = across ? 6 : (rising ? 10 : 90);
  const x1 = across ? 94 : (rising ? 90 : 10);
  const y0 = across ? 50 : 78;
  const y1 = across ? 50 : 24;
  // The path itself: a thin line, the thing the sentence says the movement happens on.
  bsvg('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: 'var(--accent)', 'stroke-width': 1.1, 'stroke-linecap': 'round', opacity: 0.55 }, svg);
  // The surface: short ticks under the line, so it reads as ground rather than as a graph.
  const ticks = 9;
  for (let i = 0; i < ticks; i += 1) {
    const t = i / (ticks - 1);
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    bsvg('line', { x1: cx, y1: cy + 1.6, x2: cx, y2: cy + (across ? 5 : 4.4), stroke: 'var(--text)', 'stroke-width': 0.5, opacity: 0.18 }, svg);
  }
  const count = typeof props.items === 'number' ? props.items : 4;
  const cue = ctx.T(typeof props.at === 'number' ? props.at : 0);
  const marks = [];
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    // A block being dragged, not a rounded rectangle on a line.
    //
    // Four even bars on a line read as a bar chart. What the sentence says is stone going up a ramp, so
    // the mark is a block with a lit top face and a shaded side, resting on the path rather than floating
    // over it, on a sledge, with a rope back to where it came from. All of it is the route's own drawing:
    // no new component kind, nothing for the planner to learn.
    const mark = bsvg('g', { transform: 'translate(' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ')' }, svg);
    // The rope, first so the block covers where it meets it: pulled from behind, down the slope.
    bsvg('line', { x1: -6.2, y1: 0.4, x2: -2.6, y2: 0.1, stroke: 'var(--text)', 'stroke-width': 0.35, 'stroke-linecap': 'round', opacity: 0.45 }, mark);
    // The sledge: a plank under the block, wider than it, sitting on the path.
    bsvg('rect', { x: -3.9, y: 0.5, width: 7.8, height: 0.8, rx: 0.15, fill: 'var(--text)', opacity: 0.32 }, mark);
    // The block: a front face, a lit top and a shaded side, so it has weight instead of being a fill.
    bsvg('polygon', { points: '-3.1,0.5 3.1,0.5 3.1,-3.6 -3.1,-3.6', fill: 'var(--accent)' }, mark);
    bsvg('polygon', { points: '-3.1,-3.6 3.1,-3.6 2.2,-4.6 -2.2,-4.6', fill: 'var(--accent)', opacity: 0.55 }, mark);
    bsvg('polygon', { points: '3.1,0.5 3.1,-3.6 2.2,-4.6 2.2,0.4', fill: 'var(--text)', opacity: 0.22 }, mark);
    // Two courses, so it reads as cut stone rather than as a crate.
    bsvg('line', { x1: -3.1, y1: -1.5, x2: 3.1, y2: -1.5, stroke: 'var(--bg)', 'stroke-width': 0.22, opacity: 0.5 }, mark);
    bsvg('line', { x1: 0.2, y1: -1.5, x2: 0.2, y2: -3.6, stroke: 'var(--bg)', 'stroke-width': 0.22, opacity: 0.5 }, mark);
    marks.push({ mark, at: cue + i * 0.45, cx, cy });
  }
  // No label under the route: it repeated the caption in the film's own words, two lines saying the
  // same thing, and on a product whose rule is no words over the picture beyond the caption band.
  return { el: wrap, update(u) {
    marks.forEach(({ mark, at, cx, cy }) => {
      // Each one slides a short way and settles where it belongs, in step with the voice. The group's
      // own place on the path is part of the transform, so it is written here rather than in a second
      // transform: overwriting it with the slide alone piled every block on the frame's origin.
      const p = eOut(bramp(u, at, 0.45));
      mark.style.opacity = p;
      mark.setAttribute('transform', 'translate(' + cx.toFixed(2) + ' ' + (cy + (1 - p) * -3).toFixed(2) + ')');
    });
  } };
};

/**
 * The scale: the subject drawn against something the viewer already knows the size of.
 *
 * A weight, a height, a distance or a span of years is a magnitude, and a magnitude on a board is a
 * number with a unit. Drawn against a person it becomes a size the eye can feel, and the number, when
 * there is one, is an annotation on the dimension line rather than the picture.
 */
/** Units of mass: a weight is never drawn as a measured length. */
const MASS_UNITS = /(طن|كجم|كيلو|جرام|gram|kg|ton|t\\b)/i;
const TONNES = /(طن|ton|t\\b)/i;
/** How tall a person is drawn to be, in metres: the reference every viewer already has. */
const PERSON_HEIGHT_M = 1.7;
/** What a cubic metre of the subject weighs, where the material is known. Anything else: no comparison. */
const DENSITY = { block: 2500, pyramid: 2500, city: 600, water: 1000, sand: 1600, metal: 7800, person: 1000 };

const scalePart = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const frame = el('div', 'brd-map', wrap);
  bandLayers(frame);
  const svg = bsvg('svg', { viewBox: '0 0 300 100', preserveAspectRatio: 'xMidYMid slice' }, frame);
  svg.style.width = '100%';
  svg.style.height = '100%';
  // A closer camera, not a bigger subject. The pair fills the frame vertically - the person stands about
  // 60% of the picture's height - and the horizon sits at their feet, so the ground is a floor rather
  // than a third of the frame. The subject's size is the quantity's business and nothing here changes it.
  const GROUND = 75;
  // 80 is the ceiling, not a taste: the person's art spans 83 units of the drawing's 100, the slice shows
  // about 85 of them, and at 86 the head is cut by the crop. Filling the band whole is about 40% of the
  // picture's height; the rest of the height is the header and the caption band's clearance.
  const REF = 80;
  const ratio = Math.max(1, Math.min(40, Number(props.ratio) || 4));
  // A mass is not a height. Where the material is known, the mass divided by its density is a volume,
  // the cube root of that is an edge, and the edge against a person's height is the proportion - so a
  // 2.5-tonne stone block comes out waist-high on an adult, which is what it is. An unknown material
  // falls back to the height the caller asked for, with the number as the annotation.
  const massKg = MASS_UNITS.test(String(props.unit || '')) && typeof props.value === 'number'
    ? props.value * (TONNES.test(String(props.unit)) ? 1000 : 1)
    : null;
  const density = massKg !== null ? DENSITY[String(props.subject || '')] : null;
  const edgeMetres = massKg !== null && density ? Math.cbrt(massKg / density) : null;
  const physical = edgeMetres !== null ? Math.max(0.3, Math.min(40, edgeMetres / PERSON_HEIGHT_M)) : null;
  const subjectH = Math.min(66, REF * (physical ?? ratio));
  // The reference first, small and plain, where the eye can take it in one look.
  const refGrp = bsvg('g', { transform: 'translate(112 ' + GROUND + ') scale(' + (REF / 100) + ') translate(-50 -100)' }, svg);
  PARTS.person('color-mix(in srgb, var(--accent) 34%, var(--text))').forEach(([tag, attrs]) => bsvg(tag, { ...attrs, opacity: 0.9 }, refGrp));
  // The subject, drawn at its proportion beside it, standing on the same ground.
  const subjGrp = bsvg('g', { transform: 'translate(176 ' + GROUND + ') scale(' + (subjectH / 100) + ') translate(-50 -100)' }, svg);
  const art = PARTS[props.subject] || PARTS.block || PARTS.person;
  art('var(--accent)').forEach(([tag, attrs]) => bsvg(tag, { ...attrs }, subjGrp));
  // The dimension line: how tall, marked against the subject's own height, with the sentence's number
  // as an annotation on it.
  // A dimension line measures a length. A weight is not a length: writing tonnes on a height is a wrong
  // drawing, not a loose one. So the line is drawn only when the sentence measures distance, height or
  // time, and a weight is an annotation beside the subject with nothing measuring it.
  const measured = !MASS_UNITS.test(String(props.unit || ''));
  const dimX = 232;
  const dim = measured
    ? bsvg('line', { x1: dimX, y1: GROUND, x2: dimX, y2: GROUND - subjectH, stroke: 'var(--accent)', 'stroke-width': 0.6, 'stroke-dasharray': '2 1.6' }, svg)
    : null;
  if (measured) {
    bsvg('line', { x1: dimX - 4, y1: GROUND, x2: dimX + 4, y2: GROUND, stroke: 'var(--accent)', 'stroke-width': 0.8 }, svg);
    bsvg('line', { x1: dimX - 4, y1: GROUND - subjectH, x2: dimX + 4, y2: GROUND - subjectH, stroke: 'var(--accent)', 'stroke-width': 0.8 }, svg);
  }
  // Clear space on the left of the subject - the reading side of an RTL frame - never over it.
  // Inside the visible frame: the drawing is cropped top and bottom by the slice, so an annotation at
  // the subject's full height fell off the top of the picture.
  // Near the face it annotates, in clear space to the left of the subject, inside the visible frame.
  const annotationY = GROUND - Math.min(subjectH, 54) - 3;
  const num = bsvg('text', { x: 176, y: annotationY, 'font-size': 9, fill: 'var(--text)', 'font-family': 'var(--font-mono)', 'text-anchor': 'middle' }, svg);
  num.textContent = typeof props.value === 'number' ? fmt(props.value) + (props.unit ? ' ' + props.unit : '') : '×' + ratio;
  const t = ctx.T(typeof props.at === 'number' ? props.at : 0);
  return { el: wrap, update(u) {
    // The reference is there from the first frame - it is what the viewer measures with. The subject
    // grows to its proportion on the cue, so the size arrives with the word that states it.
    const p = eOut(bramp(u, t, 0.9));
    const h = REF + (subjectH - REF) * p;
    subjGrp.setAttribute('transform', 'translate(176 ' + GROUND + ') scale(' + (h / 100) + ') translate(-50 -100)');
    subjGrp.style.opacity = String(0.35 + 0.65 * p);
    if (dim) dim.style.opacity = String(p);
    num.style.opacity = String(p);
    num.setAttribute('y', String(GROUND - Math.min(h, 54) - 3));
  } };
};

C.scale = (props, ctx) => scalePart(props, ctx);
C.route = (props, ctx) => routePart(props, ctx);
C.figure = (props, ctx) => figurePart(props, ctx);

/**
 * A diagram: the sentence drawn from primitives. Shapes with a place on a 300x100 stage, drawn large on
 * the flat ground, because the fixed components could not draw what a sentence said.
 */

/**
 * The box a shape occupies in the drawing's own 300x100 coordinates, so its label can be placed under it.
 * Every primitive in the diagram vocabulary has a box that is decidable from its own numbers.
 */
const shapeBox = (sh) => {
  if (!sh || typeof sh !== 'object') return null;
  if (sh.shape === 'band') return [Number(sh.x) || 0, Number(sh.y) || 40, (Number(sh.x) || 0) + (Number(sh.w) || 60), (Number(sh.y) || 40) + (Number(sh.h) || 14)];
  if (sh.shape === 'circle') { const cx = Number(sh.x) || 150, cy = Number(sh.y) || 50, r = Number(sh.size) || 14; return [cx - r, cy - r, cx + r, cy + r]; }
  if (sh.shape === 'triangle') { const cx = Number(sh.x) || 150, cy = Number(sh.y) || 55, sz = Number(sh.size) || 40; return [cx - sz * 0.92, cy - sz, cx + sz * 0.92, cy + sz * 0.62]; }
  if (sh.shape === 'wave') { const x = Number(sh.x) || 10, y = Number(sh.y) || 55, w = Number(sh.w) || 280, amp = Number(sh.amp) || 10; return [x, y - amp, x + w, y + amp]; }
  const point = (q) => (Array.isArray(q) ? { x: Number(q[0]) || 0, y: Number(q[1]) || 0 } : { x: 0, y: 0 });
  if (sh.shape === 'line' || sh.shape === 'beam' || sh.shape === 'arrow') { const a = point(sh.from), b = point(sh.to); return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)]; }
  if (sh.shape === 'fan') { const a = point(sh.from); const ends = Array.isArray(sh.to) ? (Array.isArray(sh.to[0]) ? sh.to : [sh.to]) : []; const pts = ends.map(point); return [Math.min(a.x, ...pts.map((p) => p.x)), Math.min(a.y, ...pts.map((p) => p.y)), Math.max(a.x, ...pts.map((p) => p.x)), Math.max(a.y, ...pts.map((p) => p.y))]; }
  return null;
};
C.diagram = (props, ctx) => {
  const wrap = el('div', 'brd', null);
  const frame = el('div', 'brd-map', wrap);
  // A diagram names what it drew. The rules that build a diagram know what it is - a prism, a comparison,
  // a cause - and the frame has to say so, or the viewer reads shapes with no words on them. The label is
  // part of the drawing, emitted where the drawing is made rather than bolted on by a later pass.
  frame.style.aspectRatio = '16 / 9';
  bandLayers(frame);
  const svg = bsvg('svg', { viewBox: '0 0 300 100', preserveAspectRatio: 'xMidYMid meet' }, frame);
  svg.style.width = '100%'; svg.style.height = '100%'; svg.style.display = 'block';
  // The drawing surface stays inside the frame. A union scale could push it out to x=-142 and the beam's
  // tail was cut at the frame edge, which reads as a line that starts nowhere.
  frame.style.maxWidth = '100%';
  frame.style.overflow = 'hidden';
  const accent = (typeof theme === 'object' && theme && theme.accent) || '#E65660';
  const ink = (typeof theme === 'object' && theme && theme.text) || '#F4F7F6';
  const shapes = Array.isArray(props.shapes) ? props.shapes : [];
  const point = (q) => (Array.isArray(q) ? { x: Number(q[0]) || 0, y: Number(q[1]) || 0 } : { x: 0, y: 0 });
  // A drawing reads in the language's own direction. The rules are written in absolute coordinates on a
  // 300-wide stage, so a prism drawn for Arabic still had its light entering from the left and its
  // spectrum leaving to the right - the one thing an Arabic viewer reads backwards. Mirrored here, once,
  // for every shape the rules can emit: x becomes 300 - x, and a shape that has width becomes 300 - x - w
  // so its box mirrors too rather than sliding off the stage. Labels are placed from the same mirrored
  // shapes, so a label stays under the thing it names.
  const mirrorX = (value) => 300 - Number(value);
  const mirrorPoint = (q) => {
    if (!Array.isArray(q)) return q;
    if (Array.isArray(q[0])) return q.map((inner) => mirrorPoint(inner));
    return [mirrorX(q[0]), q[1]];
  };
  const mirrored = PLAN.direction === 'rtl'
    ? shapes.map((sh) => {
        const next = { ...sh };
        if (Array.isArray(next.from)) next.from = mirrorPoint(next.from);
        if (Array.isArray(next.to)) next.to = mirrorPoint(next.to);
        if (typeof next.x === 'number') next.x = typeof next.w === 'number' ? mirrorX(next.x) - Number(next.w) : mirrorX(next.x);
        return next;
      })
    : shapes;
  mirrored.forEach((sh) => {
    const colour = sh.color || ink;
    const width = Number(sh.width) || 3.6;
    if (sh.shape === 'triangle') {
      const size = Number(sh.size) || 40;
      const cx = Number(sh.x) || 150, cy = Number(sh.y) || 55;
      bsvg('polygon', { points: cx + ',' + (cy - size) + ' ' + (cx - size * 0.92) + ',' + (cy + size * 0.62) + ' ' + (cx + size * 0.92) + ',' + (cy + size * 0.62), fill: sh.fill || 'none', stroke: colour, 'stroke-width': width, 'stroke-linejoin': 'round' }, svg);
    } else if (sh.shape === 'circle') {
      bsvg('circle', { cx: Number(sh.x) || 150, cy: Number(sh.y) || 50, r: Number(sh.size) || 14, fill: sh.fill || 'none', stroke: colour, 'stroke-width': width }, svg);
    } else if (sh.shape === 'line' || sh.shape === 'beam') {
      const a = point(sh.from), b = point(sh.to);
      bsvg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: colour, 'stroke-width': width, 'stroke-linecap': 'round' }, svg);
    } else if (sh.shape === 'arrow') {
      const a = point(sh.from), b = point(sh.to);
      bsvg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: colour, 'stroke-width': width, 'stroke-linecap': 'round' }, svg);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const head = 6;
      bsvg('polygon', { points: b.x + ',' + b.y + ' ' + (b.x - head * Math.cos(ang - 0.45)) + ',' + (b.y - head * Math.sin(ang - 0.45)) + ' ' + (b.x - head * Math.cos(ang + 0.45)) + ',' + (b.y - head * Math.sin(ang + 0.45)), fill: colour }, svg);
    } else if (sh.shape === 'fan') {
      const a = point(sh.from);
      const ends = Array.isArray(sh.to) ? (Array.isArray(sh.to[0]) ? sh.to : [sh.to]) : [];
      const colours = Array.isArray(sh.colors) ? sh.colors : [];
      ends.forEach((end, index) => {
        const b = point(end);
        bsvg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: colours[index] || colour, 'stroke-width': width, 'stroke-linecap': 'round' }, svg);
      });
    } else if (sh.shape === 'band') {
      // A band with no fill, no width and no height is not a drawing. It is what a plan with nothing in
      // it leaves behind, and filling it with the text colour painted a 246 by 57 near-white block in
      // the middle of every frame of the 26 Dec film: fourteen scenes, fourteen bare bands, and the one
      // drawn thing on the frame was the placeholder. A real fill band always carries its own fill and
      // its own size, so this cannot catch one.
      if (sh.fill === undefined && sh.w === undefined && sh.h === undefined) return;
      // A fill is a bar from zero, not a pill: the rules mark a fill band with rx 0 so its value end is
      // square, and the track it sits on keeps the rounded ends.
      const bandR = sh.rx === undefined ? 3 : Number(sh.rx);
      bsvg('rect', { x: Number(sh.x) || 0, y: Number(sh.y) || 40, width: Number(sh.w) || 60, height: Number(sh.h) || 14, rx: bandR, fill: sh.fill || colour }, svg);
    } else if (sh.shape === 'wave') {
      const x0 = Number(sh.x) || 10, y0 = Number(sh.y) || 55, w = Number(sh.w) || 280, amp = Number(sh.amp) || 10;
      const steps = 48;
      let d = 'M ' + x0 + ' ' + y0;
      for (let i = 1; i <= steps; i += 1) { const t = i / steps; d += ' L ' + (x0 + w * t).toFixed(2) + ' ' + (y0 + Math.sin(t * Math.PI * 4) * amp).toFixed(2); }
      bsvg('path', { d, fill: 'none', stroke: colour, 'stroke-width': width, 'stroke-linecap': 'round' }, svg);
    }
  });
  if (props.caption && !CAP_BAND) {
    const cap = el('div', 'brd-lab brd-name', wrap);
    cap.textContent = props.caption;
    wrap.insertBefore(cap, frame);
  }
  // The label is type at the spec's own size: 21px at 720p, weight 500, white at 0.92 alpha, four words at
  // most. Drawn in the view box it came out at 16px in the ink grey, 2.93:1 on the ground; inside the frame
  // it was scaled with the drawing and, on a scene whose art ran past the caption band, it landed behind
  // the band where the reviewer scanning for text found nothing at all. It hangs on the scene root now, at
  // the foot of the content box - above the band by construction, and outside the union scale, so 21px
  // stays 21px whatever the drawing does.
  // Each shape can carry its own label, and it is placed from that shape's own box rather than from the
  // centre of the drawing: two blocks with one label naming both is the same failure as a rectangle
  // labelled "شبكة", because the viewer cannot tell which part is which. The label divs are moved to the
  // stage with the drawing's own label (see the scene map) so the union scale cannot resize them, and
  // their position is worked out after layout, when the svg's box is known.
  mirrored.forEach((sh, index) => {
    if (typeof sh.label !== 'string' || !sh.label.trim()) return;
    const words = String(sh.label).trim().split(/\s+/).slice(0, 4).join(' ');
    const box = shapeBox(sh);
    if (!box) return;
    const elLabel = el('div', 'brd-elabel', frame);
    elLabel.textContent = words;
    elLabel.dataset.vb = box.join(',');
    elLabel.dataset.shape = String(index);
    elLabel.style.cssText = 'position:absolute;left:0;right:0;bottom:0;text-align:center;color:rgba(255,255,255,0.92);'
      + 'font-family:var(--font-display);font-size:' + Math.round(28 * (W / 1280)) + 'px;font-weight:700;line-height:1.2;'
      + 'z-index:3;pointer-events:none';
  });
  if (typeof props.label === 'string' && props.label.trim()) {
    const words = String(props.label).trim().split(/\s+/).slice(0, 4).join(' ');
    const host = (ctx && ctx.root) || wrap;
    const label = el('div', 'brd-label', host);
    label.textContent = words;
    label.style.cssText = 'position:absolute;left:0;right:0;bottom:0;text-align:center;color:rgba(255,255,255,0.92);'
      + 'font-family:var(--font-display);font-size:' + Math.round(28 * (W / 1280)) + 'px;font-weight:700;line-height:1.2;'
      + 'z-index:3;pointer-events:none';
  }
  // A drawing that appears whole on frame one and then sits still is a slide, not animation: Ali, 22 Dec,
  // "the animation still shows up as images, not as video animation". Each part arrives on the word it
  // belongs to - ctx.T(i) is when the narration reaches word i - travelling a short way in the reading
  // direction as it fades in, and a band growing from its own edge rather than blinking on. Parts past
  // the sentence's last word land with it, and nothing waits past seven tenths of the scene: the rest is
  // the drawing being read, not the drawing still arriving.
  const svgParts = Array.from(svg.children).map((node, index) => {
    const source = mirrored[index] || {};
    return { node: node, kind: String(source.shape || ''), w: Number(source.w) || 0 };
  });
  const shapeLabels = Array.from(frame.querySelectorAll('.brd-elabel'));
  const travel = PLAN.direction === 'rtl' ? 1 : -1;
  const partCue = (index, dur) => {
    let cue = 0.1 + index * 0.3;
    if (ctx && typeof ctx.T === 'function') {
      const at = Number(ctx.T(index));
      if (isFinite(at) && at >= 0) cue = at;
    }
    // Measured on the film: a part cued on a word reached the frame 0.14 to 0.42 seconds after it, because
    // its ramp began at the cue and ran 0.45s. Ali's note is "only sync is left"; the drawing arriving
    // after the word that names it is the largest of the measured offsets, so the ramp starts a fifth of
    // a second before the word and is shorter: the part is there as the word is said, not after it.
    const lead = Math.min(0.2, Math.max(0, cue - 0.02));
    return Math.max(0.02, Math.min(cue - lead, Math.max(0.1, (Number(dur) || 0) * 0.7)));
  };
  return {
    el: wrap,
    update(u, dur) {
      svgParts.forEach((part, index) => {
        const p = ramp(u, partCue(index, dur), 0.3);
        // A part arrives whole and travels into place; it does not fade up. A drawing at 40 percent is a
        // drawing that can be missed, and the reviewer who skims a second of a scene is the person this
        // film is for. Opacity is the switch for "not here yet"; the movement is what makes it arrive.
        part.node.style.opacity = p <= 0 ? '0' : '1';
        part.node.setAttribute('transform', 'translate(' + (travel * 6 * (1 - p)).toFixed(2) + ' 0)');
        if (part.kind === 'band' && part.w > 0) {
          part.node.setAttribute('width', (part.w * (0.25 + 0.75 * p)).toFixed(2));
        }
      });
      // A shape's own word arrives with the shape it names.
      shapeLabels.forEach((node) => {
        const index = Number(node.dataset.shape || '-1');
        if (index < 0) return;
        const p = ramp(u, partCue(index, dur), 0.3);
        node.style.opacity = p <= 0 ? '0' : '1';
      });
    },
  };
};


// A scene's picture ends at its last word, and the next sentence often begins a pause later: s3s2 ended
// at 13.59s and s4 began at 14.25s, so the film dropped to a bare backdrop for two thirds of a second
// before the next picture. Measured on film35, the picture disappeared 0.85s before the sentence in four
// scenes. A scene now holds until the next one begins - at most 1.2s of extra hold, so a long pause is
// not one frozen frame - and the cut is the only change the eye sees.
const PLAN_SCENES = PLAN.scenes.map((sc, index, all) => {
  const next = all[index + 1];
  if (!next) return sc;
  // A drawing does not survive a scene boundary. The hold exists so a photograph does not vanish into a
  // bare ground before the next sentence; on a scene that draws it carried the drawing into the next
  // scene's caption, and the sky film's call to action played under the previous scene's prism. A scene
  // with a drawing ends with its own sentence.
  const draws = (sc.components || []).some((c) => c && c.kind && c.kind !== 'photograph' && c.kind !== 'cta');
  if (draws) return sc;
  const hold = Math.min(Number(next.start) || sc.end, Number(sc.end) + 1.2);
  return hold > sc.end + 0.01 ? Object.assign({}, sc, { end: hold }) : sc;
});

const scenes = PLAN_SCENES.map((sc, idx) => {
  // Where the picture ends. The backdrop is a sibling of the scene column, so it has to stop at the
  // same place or the photograph runs under the caption and the strip is the image again.
  const SCENE_BOTTOM = Number(window.__SCENE_BOTTOM__ || 0) || SCENE_INSET_Y;
  
/**
 * A photograph is graded into the film's ground rather than left standing beside it. The plate's own
 * brightness decides the grade: a bright sky needs more of the ground laid over it than a dusk photo
 * does, and a plate no grade can bring inside the band is not used at all - a photograph you cannot see
 * is not a photograph, and a photograph that outshines the film is another film. Returns the opacity the
 * shade takes, or null when the plate has to go.
 */
// A photograph keeps its own contrast. The old grade darkened every plate toward the ground and dropped
// the ones it could not place, which deleted the sky photograph from a sky film: contrast is a property of
// the type against the pixels behind it, not of the photograph against the whole frame. What is left here
// is a mild grade for cohesion across a film, and nothing else - no target luma, no drop.
const PHOTO_COHESION_GRADE = 0.15;
/**
 * The shade a plate takes. One number for the whole film so the photographs belong to it, and low enough
 * that the plate keeps its subject: at 0.15 a plate keeps 85 percent of its own contrast.
 */
const photoGradeFor = () => PHOTO_COHESION_GRADE;

const bd = el('div', 'bd', root);
  // The plate runs to the foot of the frame when there is a caption band: a plate that stops at the band's
  // top edge leaves a line across the picture that no fade can hide, because the fade is over the plate.
  if (CAP_BAND > 0) bd.style.bottom = '0px'; let shade = null; let clip = null;
  // The medium decides the scene: a scene that draws gets a flat ground and no photograph behind it,
  // a photographed scene keeps the picture and no drawn layer.
  const drawsScene = (sc.components || []).some((c) => c && c.kind && c.kind !== 'photograph' && c.kind !== 'cta');
  // A drawing sits on the sentence's own photograph now. On empty black it was a slide whatever its
  // lines weighed; the plate is the ground the marks stand on, and a drawn scene takes the deeper
  // grade so the ink and the accent stay the brightest things in the frame.
  const DRAWN_PHOTO_GRADE = 0.82;
  // A photograph graded until it reads as a black frame is not a photograph on screen. The plate's own
  // mean luminance is measured once it loads, and the grade is lifted until the graded picture clears
  // this floor - a floor, not a lift to daylight, so the marks drawn over it keep their contrast.
  const PHOTO_FLOOR = 0.1;
  if (sc.backdrop && window.__IMAGES__ && window.__IMAGES__[sc.backdrop.query]) { const plate = window.__IMAGES__[sc.backdrop.query]; // The grade exists to keep the words readable over a photograph, so the question is whether a photograph is behind them - not whether this scene draws. A drawn scene standing on a generated ground was being graded like a plate, which darkened the middle of the frame and left the top and the foot alone: two grounds, 7.6 grey levels apart, with an edge where the gradient stopped. A photograph carries a credit and a generated ground does not, so the credit is the fact the question is asked of.
  const hasPhotograph = Boolean(sc.backdrop && sc.backdrop.credit); const grade = hasPhotograph ? (drawsScene ? DRAWN_PHOTO_GRADE : photoGradeFor()) : 0; bd.style.backgroundImage = \`url(\${plate})\`; bd.dataset.dim = String(grade); (function (element, src, gradeValue) { try { var probe = new Image(); probe.crossOrigin = 'anonymous'; probe.onload = function () { try { var canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 18; var cx = canvas.getContext('2d'); cx.drawImage(probe, 0, 0, 32, 18); var data = cx.getImageData(0, 0, 32, 18).data; var sum = 0; for (var i = 0; i < data.length; i += 4) { sum += Math.pow((0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255, 2.2); } var mean = Math.pow(sum / (data.length / 4), 1 / 2.2); var graded = mean * (1 - gradeValue); if (graded > 0.001 && graded < PHOTO_FLOOR) { var lift = Math.min(2.5, PHOTO_FLOOR / graded); element.style.filter = 'saturate(.62) brightness(' + lift.toFixed(2) + ')'; } } catch (e) { } }; probe.src = src; } catch (e) { } })(bd, plate, grade); if (grade > 0) { shade = el('div', 'shade', bd); shade.style.opacity = String(grade); } if (sc.backdrop.clipUrl) { clip = document.createElement('video'); clip.muted = true; clip.playsInline = true; clip.preload = 'auto'; clip.setAttribute('muted', ''); clip.src = sc.backdrop.clipUrl; clip.className = 'clip'; bd.insertBefore(clip, shade); } } else bd.style.display = 'none';
  const sceneEl = el('div', 'scene', root);
  // Keep the scene's natural component sizes. A tight lane must scale the whole
  // column, not let flexbox shrink a board's bar or ornament all the way to zero.
  const chip = document.querySelector('[data-chip="' + sc.id + '"]');
  // The union scale lands on a wrapper, never on the scene root. The root carries the diagram's label,
  // and a scaled root scales the label with the drawing: at a union scale of 1.6 the 21px label measured
  // 34px and its foot was pushed under the caption band, which is why two of three drawings had a label
  // in the plan and no text on the frame. The wrapper takes the root's own column layout, so nothing
  // else about the composition moves.
  const content = chip ? el('div', 'scene-content', sceneEl) : el('div', 'scene-scale', sceneEl);
  if (chip) content.style.cssText = 'display:flex;flex:none;flex-direction:column;width:100%;gap:inherit';
  else content.style.cssText = 'display:flex;flex-direction:column;justify-content:center;gap:inherit;width:100%;height:100%;min-height:0';
  // The scene box used to sit on fixed 150px insets, so a 720p frame gave it 420px and a 1080p frame
  // 780px: not the same fraction, which is why every size derived from that box came out
  // non-proportional between the two. The insets are a fraction of the frame now.
  // The bottom inset is the caption strip when there is one, the frame's margin when captions are
  // off, and the proportional inset otherwise. The band is resolved before the scenes are built, so
  // the picture stops exactly where the caption starts instead of running under it.
  // The content box. A drawn element used to be laid out against the whole frame, so a template that
  // sized itself to a fraction of the column ended up a small object in a large empty field - the wave
  // at 48s sat in the corner of a frame that was 96% ground. The box is now a fixed fraction of the
  // frame, centred, and the picture's bottom edge is the caption band's top edge: 60% of the width and
  // 60% of the height, clamped to the room the band leaves. Every component is laid out inside this
  // box, so the drawing owns the frame instead of decorating a corner of it.
  const CONTENT_W = 0.6, CONTENT_H = 0.6;
  const boxRegion = Math.max(60, H - SCENE_INSET_Y - SCENE_BOTTOM);
  const boxW = Math.round(W * CONTENT_W);
  const boxH = Math.min(Math.round(H * CONTENT_H), boxRegion);
  const boxTop = SCENE_INSET_Y + Math.round((boxRegion - boxH) / 2);
  const boxLeft = Math.round((W - boxW) / 2);
  sceneEl.style.top = boxTop + 'px'; sceneEl.style.bottom = (H - boxTop - boxH) + 'px';
  sceneEl.style.left = boxLeft + 'px'; sceneEl.style.right = boxLeft + 'px';
  // Word times are absolute in the plan and every component compares them with u, its own
  // scene-relative clock. Left absolute, a scene that starts at 13.5s never reached its words:
  // the first scene drew, the later ones stayed empty. Converted once, here.
  // A mark is clamped to the scene it lives in.
  //
  // The mark's at is a word index: a board or a chip arrives when that word is spoken. Two ways that makes an
  // undrawable scene, both seen on 25 Dec: a plan that names a word the scene does not have, so the
  // index runs past the last word, and a mark placed so late that the scene ends before it arrives -
  // a 3.2s scene asking for its fifth word. The mark then never draws, the frame is refused as empty
  // ("The frame from 7.00s holds no content for 1.0s"), and the film stops for a timing that was
  // never possible. The clamp keeps the planner's intent and makes it drawable: a mark arrives at its
  // word when that word is inside the scene, at the scene's first frame when the index is missing or
  // past the end, and never later than the last moment that still leaves it on screen.
  const sceneSpan = Math.max(0, Number(sc.end) - Number(sc.start));
  const lastMarkAt = Math.max(0, sceneSpan - 0.35);
  const T = (index) => {
    const words = Array.isArray(sc.words) ? sc.words : [];
    const at = Number(index);
    const word = Number.isFinite(at) && words.length > 0 ? words[Math.max(0, Math.min(Math.trunc(at), words.length - 1))] : undefined;
    const spoken = word ? Number(word[1]) - Number(sc.start) : 0;
    return Math.max(0, Math.min(Number.isFinite(spoken) ? spoken : 0, lastMarkAt));
  };
  const ctx = { T, root: sceneEl };
  // A scene that pairs a portrait card with a drawing is composed as two panels: the card is the fixed
  // half and the explanation takes the rest. The share lives here, once, rather than in each template -
  // the first composition rule in the engine, and the one every later two-panel scene will use.
  const duo = sc.components.length === 2
    && sc.components.some((c) => c.kind === 'board' && c.props && c.props.relation === 'portrait');
  if (duo) {
    // The arithmetic under the rule, in pixels of the usable box rather than fractions of a column:
    // the card is 38% of the usable width and square, capped by the usable height so the name below it
    // always has room; the explanation takes 56%; the gap is what is left over.
    const usableW = boxW;
    const usableH = boxH;
    // Margins at both outer edges and one gap between the panels, then the card takes 38% of what is
    // left and the explanation fills the rest: the pair is symmetric inside the box rather than running
    // to the frame on one side and stopping short on the other.
    const margin = Math.round(usableW * 0.02);
    const gap = Math.round(usableW * 0.035);
    const inner = usableW - 2 * margin - gap;
    const cardW = Math.round(inner * 0.38);
    const explW = inner - cardW;
    const cardSide = Math.min(cardW, usableH - Math.round(usableH * 0.2));
    content.style.flexDirection = 'row';
    content.style.alignItems = 'center';
    // The pair fills the width it is given: the card at the right edge of the padded box and the
    // explanation taking everything left of it, so the outer margins are equal by construction.
    content.style.justifyContent = 'space-between';
    content.style.gap = gap + 'px';
    content.style.padding = '0 ' + margin + 'px';
    content.style.boxSizing = 'border-box';
    content.dataset.duoCard = String(cardSide);
    content.dataset.duoExpl = String(explW);
  }
  if (duo) {
    // Whatever a panel holds is scaled to fill that panel, with the same margin all round. The rule is
    // applied to the parts before they are drawn, so a wave, a pyramid, a block and a chart all arrive at
    // the same size in the same panel instead of each carrying the scale it happened to be written with.
    const panelScale = 0.8;
    sc.components.forEach((c) => {
      if (c.kind !== 'figure' || !c.props || !Array.isArray(c.props.parts)) return;
      const parts = c.props.parts;
      const largest = Math.max(...parts.map((part) => Number(part.scale) || 1), 0.0001);
      const factor = panelScale / largest;
      // The scale is the panel's business; the position is the sentence's. Scaling a position as well
      // put a part authored at x=60 off the canvas entirely.
      c.props.parts = parts.map((part) => ({ ...part, scale: (Number(part.scale) || 1) * factor }));
    });
  }
  const componentIndex = new Map(sc.components.map((c, i) => [c, i]));
  // One drawn subject per scene, and the picture outranks the number: a figure and a board split the
  // box between them and the figure came out 135px tall with its objects clipped into half-circles.
  // The engine draws every component the plan carries. Dropping one here - a board that shared a
  // scene with a figure - left the plan saying "this scene draws its number on a board" while nothing
  // drew, and the guard refused the film, rightly. One subject per scene belongs in preparation, where
  // the plan and the engine see the same thing.
  const keptComponents = sc.components.filter((c) => c.kind !== 'term');
  hideNamesIfCaptioned();
  const comps = keptComponents.map((c) => {
    const draw = C[c.kind];
    // A kind this engine cannot draw used to vanish without a word. It still cannot be drawn,
    // but it is said out loud now, where the worker can read it.
    if (!draw) { (window.__SCENES_SKIPPED__ = window.__SCENES_SKIPPED__ || []).push(sc.id + ':' + c.kind); return { el: el('div', 'scene', content), update() {} }; }
    // A figure on a sentence that is not explaining anything is decoration mounted on the frame: the
    // picture keeps it instead, and the label carries the words. A scene that explains keeps its drawing.
    // Only when there is a picture to keep the frame. A figure dropped from a scene with no photograph
    // leaves a blank card with a label on it, which is worse than the figure it replaced.
    // The film's own ground is not a picture: counting it as one dropped every figure on a ground
    // scene as decoration, and those scenes opened on a bare ground.
    const groundPlate = sc.backdrop && String(sc.backdrop.query || '') !== '__ground__' && window.__IMAGES__ && window.__IMAGES__[sc.backdrop.query];
    // A planet beside a star is not a drawing of anything a sentence says: it is the same pair the plan
    // reaches for whatever the scene is about. A figure made only of those icons, with no part carrying a
    // label from the sentence, does not draw at all - the photograph and the label carry the scene.
    const INVENTED_ICON = /^(planet|stars|star|atom|person|pin|bulb|lightbulb|rocket|brain|cloud|clouds)$/;
    const parts = (c.props && Array.isArray(c.props.parts)) ? c.props.parts : [];
    const iconOnly = parts.length > 0
      && parts.every((part) => INVENTED_ICON.test(String(part && part.part || '')))
      && !parts.some((part) => String(part && part.label || '').trim());
    if (LOOK_GROUND && c.kind === 'figure' && (iconOnly || (!explainsScene(sc) && groundPlate))) {
      const blank = el('div', '', content);
      blank.style.display = 'none';
      return { el: blank, update: function () {} };
    }
    const inst = draw(c.props, ctx);
    if (duo) {
      const isCard = c.kind === 'board' && c.props && c.props.relation === 'portrait';
      const side = Number(content.dataset.duoCard || 0);
      const expl = Number(content.dataset.duoExpl || 0);
      inst.el.style.flex = 'none';
      inst.el.style.minWidth = '0';
      inst.el.style.width = isCard ? side + 'px' : 'auto';
      if (!isCard) {
        inst.el.style.flex = '1 1 ' + expl + 'px';
      }
      if (isCard) {
        // Inline, because the board's own column rules would otherwise clip the name below the frame.
        inst.el.style.height = 'auto';
        inst.el.style.overflow = 'visible';
        const frame = inst.el.querySelector('.prt-frame');
        if (frame) { frame.style.width = side + 'px'; frame.style.height = side + 'px'; }
      }
    }
    // Which component this element is, by the plan's own addressing: the scene's id and the
    // component's position in it. A board has to be findable as itself, not as "the first board on
    // screen": the pixel gate checked the first visible board and passed a film whose 700 board never
    // drew at all, because the 450 board beside it had ink.
    if (inst.el) inst.el.dataset.comp = sc.id + ':' + componentIndex.get(c);
    content.appendChild(inst.el); return inst;
  });
  // The fit is growToUnion's job and only its job. A second fitter lived here for an
  // afternoon and the two fought: this one scaled the content from a layout measured before the fonts
  // and the marks settled, the other measured the marks themselves, and the frame ended up with a
  // drawing 41% wider than its box. One mechanism, in one place.
  // The source line sits on the stage, not inside the backdrop: the backdrop is scaled for its slow zoom and would push a bottom line out of frame.
  // The credit sits below the caption's glyph box, not inside it: 22px of clear space, its baseline 40px
  // above the foot of the frame, 16px at 70 percent so it reads as a credit rather than a smudge.
  // The spec allows the caption plate and the watermark over a photograph, and nothing else: the
  // credit line is kept in the plan for the licence record and is not drawn.
  // The source line is drawn: a real photograph carries its source in small type under it, which is
  // Ali's own rule even where the licence does not require it. Small enough not to fight the caption.
  // The credit is a string from a stock provider drawn onto a frame: it is text, not markup and not a
  // comment. Tags and control characters are stripped, runs of space collapsed, and the line is capped,
  // so a pathological name cannot carry markup into the composition or reach across the picture. The
  // box is fixed by the styles below and the overflow is clipped, so it cannot move the layout either.
  // The label is Arabic because the film is, and the photographer and the provider stay in Latin
  // because a name is a name: the prefix is the only part that is translated, and it is counted in
  // the cap so the whole line still fits the box.
  const creditLabel = PLAN.language === 'ar' ? '\u0635\u0648\u0631\u0629 \u062a\u0648\u0636\u064a\u062d\u064a\u0629: ' : 'Illustrative photo: ';
  // The provider's own label is English, and the line is Arabic now: one label, not two. The strip used
  // to name "photo" alone, so a clip's own label - "Illustrative clip:" - survived it and every clip
  // frame carried both: the Arabic prefix and the English one, one after the other.
  const creditRaw = (sc.backdrop && sc.backdrop.credit ? String(sc.backdrop.credit) : '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/[\\p{Cc}]+/gu, ' ')
      .replace(/ +/g, ' ')
      .trim()
      .replace(/^(?:illustrative|stock|source|file)[ ]+(?:photo|photograph|clip|video|image):[ ]*/i, '');
  // A credit with no " / Source" is not a credit: the name alone leaves the library unstated, which is
  // the licence line, not a caption. The library is known from the picture's own URL, so it is filled
  // in rather than dropped - a name that cannot be sourced keeps its name and gains the source.
  const creditSourceOf = (u) => {
      const s = String(u || '');
      if (s.indexOf('images.unsplash.com') >= 0) return 'Unsplash';
      if (s.indexOf('images.pexels.com') >= 0 || s.indexOf('videos.pexels.com') >= 0) return 'Pexels';
      if (s.indexOf('cdn.pixabay.com') >= 0) return 'Pixabay';
      return '';
  };
  const creditPlate = (sc.backdrop && window.__IMAGES__ && window.__IMAGES__[sc.backdrop.query]) || (sc.backdrop && sc.backdrop.clipUrl) || '';
  const creditParts = creditRaw.split(' / ');
  let creditName = creditParts.length > 1 ? creditRaw : '';
  if (!creditName && creditRaw) {
      const source = creditSourceOf(creditPlate);
      creditName = source ? creditRaw + ' / ' + source : creditRaw;
  }
  // The cap used to sit here, over the whole string: 64 characters minus the label, cut before the
  // fitter ever ran. A long creator name therefore lost the end of the line - "...Al-Khatib / Unspl"
  // and, worse, "...Rodriguez /" with the library gone - on a chip that was nowhere near the frame's
  // width. fitCredit already fits: it shrinks the type, then shortens the name word by word, and it
  // never touches the library. So the name goes in whole and the fitter decides.
  // The label goes on only when a name sits under it. Built the other way round the string was never
  // empty, so the emptiness test below could never fire and every scene in the film drew a chip
  // reading "صورة توضيحية:" with a dangling colon, photograph or not.
  const creditText = creditName ? creditLabel + creditName : '';
  // The source line goes on the stage, not on the scene root: the root is not a positioned ancestor
  // in this layout, so an absolute line inside it landed on a box that is not the frame and never
  // showed. It sits under the caption band's z-order and carries its own contrast, because a white
  // line on a bright sky is invisible: a dark chip behind it, like the caption's own plate.
  // No name, no node. The emptiness test used to set display:none on a node that the per-frame scene
  // toggle then set back to block, so an empty credit still drew its 0.62 black chip on every
  // photograph that had no credit: a dark pill, measured at 18x8px against a bright sky.
  const creditHost = document.getElementById('stage') || root;
  const cr = creditText ? el('div', 'credit', creditHost) : null;
  if (cr) {
    cr.textContent = creditText;
    cr.style.display = creditText ? 'block' : 'none';
    cr.style.position = 'absolute';
    cr.style.right = Math.round(22 * (W / 1280)) + 'px';
    cr.style.bottom = Math.round(10 * (H / 720)) + 'px';
    cr.style.fontSize = Math.round((LOOK_GROUND ? 12 : 15) * (H / 720)) + 'px';
    cr.style.lineHeight = '1.2';
    cr.style.padding = LOOK_GROUND ? '0' : Math.round(4 * (H / 720)) + 'px ' + Math.round(9 * (H / 720)) + 'px';
    cr.style.borderRadius = Math.round(6 * (H / 720)) + 'px';
    cr.style.background = LOOK_GROUND ? 'transparent' : 'rgba(0,0,0,0.62)';
    cr.style.color = '#FFFFFF';
    cr.style.opacity = LOOK_GROUND ? '0.55' : '0.82';
    cr.style.textAlign = 'right';
    cr.style.maxWidth = '72%';
    cr.style.direction = PLAN.language === 'ar' ? 'rtl' : 'ltr';
    cr.style.whiteSpace = 'nowrap';
    // The line is fitted, not clipped. It used to be capped at 42% with the overflow hidden, and on a
    // clip frame the box cut the end of the string: the frame read "/ Pex" where the library was
    // Pexels, which is a false credit on the one frame a licence cares about. Type shrinks first, then
    // the creator's name shortens, and the library at the end of the line is never touched.
    cr.style.overflow = 'visible';
    // Above the caption band, not under it: the band is an overlay at z-index 6 with a fade over
    // the foot of the frame, and a credit under that fade measured on the frame at about a quarter
    // of its colour - a white line on a dark chip that reads as a smudge. Same fix the diagram
    // label needed: on the stage, above the fade, still small and still at 0.82.
    cr.style.zIndex = '7';
    (function fitCredit(node, label, name) {
      var split = name.lastIndexOf(' / ');
      var person = split > 0 ? name.slice(0, split) : name;
      var source = split > 0 ? name.slice(split) : '';
      var size = Math.round(15 * (H / 720));
      node.style.fontSize = size + 'px';
      var fits = function () { return node.scrollWidth <= node.clientWidth + 1; };
      while (!fits() && size > 9) { size -= 1; node.style.fontSize = size + 'px'; }
      // Still too wide: give up letters of the name, never the library. Word by word, so the name stays
      // readable rather than turning into a stump.
      if (!fits() && source) {
        var words = person.split(' ');
        while (!fits() && words.length > 1) {
          words.pop();
          node.textContent = label + words.join(' ') + '…' + source;
        }
      }
      // A frame narrower than the line at 9px is not a frame this credit can sit on: the name goes
      // entirely and the library stands alone, which is still a true credit.
      if (!fits() && source) node.textContent = label + source.replace(/^ \\/ /, '');
    })(cr, creditLabel, creditName);
  }
  // The lane takes the chip’s exact occupied height, with a gap above it.
  if (chip) {
    const laneTop = chip.getBoundingClientRect().top;
    sceneEl.style.bottom = Math.max(SCENE_BOTTOM, Math.ceil(H - laneTop + 14 * SCALE)) + 'px';
    chip.style.display = 'none';
  }
  // The label leaves the scene's own stacking context. The caption band is an overlay at z-index 6 with a
  // fade over the foot of the picture, and the label at the foot of the content box sat inside that fade:
  // measured on the frame it drew at about a quarter of its colour, which is a label in the DOM and
  // nothing on the screen. On the stage, above the band, it keeps the frame's own 21px and its full
  // contrast, and it still appears and disappears with its scene.
  const labelEl = sceneEl.querySelector('.brd-label');
  const elLabels = [...sceneEl.querySelectorAll('.brd-elabel')];
  if (elLabels.length) {
    elLabels.forEach((node) => {
      node.style.zIndex = '7';
      node.style.display = 'none';
      node.style.left = '0';
      node.style.right = '0';
      node.style.bottom = '0';
      root.appendChild(node);
    });
  }
  if (labelEl) {
    labelEl.style.left = '0'; labelEl.style.right = '0';
    labelEl.style.bottom = (SCENE_BOTTOM + Math.round(H * 0.02)) + 'px';
    labelEl.style.zIndex = '7';
    labelEl.style.display = 'none';
    root.appendChild(labelEl);
  }
  return { sc, sceneEl, content, bd, cr, chip, shade, clip, labelEl, elLabels, hasBd: bd.style.display !== 'none', comps, idx, plate: sc.components.length === 1 && sc.components[0].kind === 'cta' };
});
// The picture and the caption cannot overlap, and a film that draws under its words is not a film
// anyone can review. Both numbers come from the band above; this refuses the document if a future
// change lets them drift apart again, which is how the collision survived a whole afternoon.
if (CAP_BAND > 0) {
  const capsTop = H - CAP_BAND;
  const offenders = scenes.filter((entry) => {
    const rect = entry.sceneEl.getBoundingClientRect();
    return rect.height > 0 && Math.round(rect.bottom) > Math.round(capsTop) + 2;
  });
  if (offenders.length) {
    throw new Error('the picture runs under the caption: ' + offenders.map((entry) => entry.sc.id + '@' + Math.round(entry.sceneEl.getBoundingClientRect().bottom) + 'px').join(', ') + ' against a caption top of ' + capsTop + 'px');
  }
}
const TOTAL = PLAN.scenes[PLAN.scenes.length - 1].end;
const EXIT = 0.4 / E;

function seek(t) {
  if (OPEN && OPEN.sec > 0 && openNode) {
    const on = t < OPEN.sec;
    openNode.classList.toggle('on', on);
    if (on) {
      const u = clamp(t / Math.max(OPEN.sec, 0.001));
      const out = clamp((t - (OPEN.sec - 0.3)) / 0.3);
      const style = OPEN.style || 'card';
      const inP = style === 'slam' ? ramp(u, 0, 0.18) : ramp(u, 0, 0.45);
      const tP = ramp(u, style === 'slam' ? 0.12 : 0.35, 0.4);
      openNode.style.opacity = String(1 - out);
      if (openRule) openRule.style.transform = 'scaleX(' + eOut(ramp(u, 0, 0.4)) + ')';
      if (openBrand) { openBrand.style.opacity = String(inP); const sc = style === 'slam' ? 1.25 - 0.25 * eOut(inP) : style === 'stamp' ? 1.06 - 0.06 * eOut(inP) : 1; openBrand.style.transform = 'translateY(' + ((1 - eOut(inP)) * 14) + 'px) scale(' + sc + ')'; }
      if (openTitle) openTitle.style.opacity = String(tP);
    }
  }
  progFill.style.width = (clamp(t / TOTAL) * 100) + '%';
  { const at = scenes.findIndex((sc) => t >= sc.sc.start && t < sc.sc.end); chromeForScene(at < 0 ? scenes.length - 1 : at, scenes.length); }
  let active = scenes.find((s) => t >= s.sc.start && t < s.sc.end) || scenes[scenes.length - 1];
  scenes.forEach((s) => {
    const u = t - s.sc.start, dur = s.sc.end - s.sc.start;
    const on = u >= -0.001 && u < dur + 0.001; s.sceneEl.style.display = on ? 'flex' : 'none';
    // The growth runs here as well as at layout: a scene that is laid out later than fitAll - a font
    // arriving, a component built on its cue - never got the pass, which is why one scene in the film
    // stayed at 17.5% while its neighbour reached the target.
    if (on && !s.grown) {
      s.grown = true;
      // After the fonts and two frames: the first measurement ran before the face had loaded, so every
      // rect was the fallback face's and the pass returned without growing anything. The log is the
      // instrument - per scene, the union it measured and the scale it reached, whether or not it grew.
      const run = () => requestAnimationFrame(() => requestAnimationFrame(() => growToUnion(s)));
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(run); else run();
    } if (s.cr) s.cr.style.display = on ? 'block' : 'none'; if (s.chip) s.chip.style.display = on ? 'block' : 'none'; if (s.labelEl) s.labelEl.style.display = on ? 'block' : 'none'; if (s.elLabels) s.elLabels.forEach((n) => { n.style.display = on ? 'block' : 'none'; }); if (s.hasBd && !on) s.bd.style.display = 'none';
    if (!on) return;
    if (s.clip && s.clip.readyState >= 2) { const d = s.clip.duration || 0; const want = d > 0.2 ? Math.min(Math.max(u, 0), d - 0.08) : 0; if (Math.abs(s.clip.currentTime - want) > 0.004) { CLIP_SEEKS.push(new Promise((res) => { const done = () => { s.clip.removeEventListener('seeked', done); res(); }; s.clip.addEventListener('seeked', done); setTimeout(res, 500); s.clip.currentTime = want; })); } }
    s.comps.forEach((c) => c.update(u, dur));
    // A shape's word follows its shape for the whole scene, not just for the layout pass. The label divs
    // live on the stage and are placed once, from the svg's box at that moment; the caption's own words
    // arrive as they are spoken, the drawing column re-centres under them, and the svg's box moves and
    // shrinks after the placement - on the sky film the red bar's label sat 100px right of its bar, half
    // on the ground. Placing them again for the scene that is on screen costs one rect read a frame and
    // keeps every label on the shape it names.
    if (s.elLabels && s.elLabels.length) placeElementLabels(s);
    if (s.chip) {
      const fit = Math.min(1, Math.max(1, s.sceneEl.clientHeight) / Math.max(1, s.content.offsetHeight));
      s.content.style.transform = fit < 1 ? 'scale(' + fit + ')' : '';
    }
    // The plate is the one beat whose whole job is to land, so it does not dissolve: a brand card
    // fading out reads as the video running out rather than ending.
    const ex = s.plate ? 0 : eInOut(ramp(u, dur - EXIT, EXIT)); if (s.hasBd) { // A photograph is on the frame from its first frame.
    const en = 1; s.bd.style.display = 'block'; s.bd.style.opacity = Math.min(en, 1 - ex); if (s.cr) s.cr.style.opacity = 0.88 * Math.min(en, 1 - ex); if (s.shade) s.shade.style.transform = ''; s.bd.style.transform = CAMERA[s.idx % CAMERA.length](clamp(u / dur)); } // A scene is never frozen: a slow push runs the whole time it is on screen, so the frame at the
// five second mark is not the frame at the first. Six percent of push and a few pixels of drift over the whole scene: small enough that type stays
// sharp, large enough that the last second of a scene is visibly not its first.
    // The push runs from the design layout down to 1/1.12 of it and grows back to exactly the layout at the\n    // scene's end, so the widest zoom is the frame every label was laid out for and nothing leaves it.\n    // The push is an entrance, not a drift: it lands by sixty percent of the scene and holds, and the
    // motion from then on is the content's own (a cursor, a beat, a typing line).
    const prog = clamp(u / Math.max(dur, 0.001)); const push = (1 + 0.12 * E * eOut(Math.min(1, prog / (0.6 / E)))) / (1 + 0.12 * E);
    // A drift that never stops, on top of the entrance push. The push lands by sixty percent of the
    // scene and holds, so after that the only thing moving was the caption, and Ali read the frame as
    // frozen: "الفريمات بتقف". The whole composition travels a little for the entire scene - a slow
    // pan, no zoom, so nothing is cropped and no label leaves the frame it was laid out in - and the
    // frame at any second is measurably not the frame at the one before it.
    const driftX = (prog - 0.5) * 26 * DIR;
    const driftY = (0.5 - prog) * 12;
    // A scene leaves with the cut, not with a fade. The exit took the whole column to zero over the last
    // 0.4s, so a drawing was a ghost for a second while its own sentence was still on screen - measured
    // on the sky film at 56s, where the bands read 62,46,41 against 73,69,58 two seconds later. The
    // entrance was fixed the same way: a drawing is whole until it is gone.
    s.sceneEl.style.opacity = 1;
    if (s.labelEl) s.labelEl.style.opacity = '1';
    s.sceneEl.style.transform = \`translate(\${driftX.toFixed(2)}px, \${(driftY - ex * 24).toFixed(2)}px) scale(\${push - ex * 0.02})\`;
  });
  const sc = active.sc; const u = t - sc.start;
  // The chip is chrome, so it obeys the title's rule: first scene only. Its own per-scene ramp used
  // to write the chrome's opacity on every frame, which is why the chip outlived the title and was
  // still on the picture at 20 seconds while the head was gone.
  sectText.textContent = sc.section; sect.style.opacity = (active.idx === 0 ? 1 : 0) * clamp(ramp(u, 0, 0.3) * (1 - ramp(u, sc.end - sc.start - 0.25, 0.25)) * 1.5);
  // captions: one clause per line, from the same rule the motion engine uses, with the spoken word
  // highlighted. Word times are absolute in the plan, like the component cues; the caption compares
  // them with u, the scene's own clock. Left absolute, only the first scene (which starts at 0) ever
  // matched a word and every later scene drew an empty caption band.
  // Captions off hides the band and the progress rule together, so the underline cannot outlive the
  // text it belongs to.
  // A board that says the sentence is the caption. Printing the same words twice on one frame - once
  // large in the picture and once small in the band - is never right: where the row carries every word
  // the scene says, the board wins and the band stays quiet for that scene. The band comes back for
  // the next scene that does not speak its own sentence.
  const rowWords = (sc.components || []).filter((c) => c && c.kind === 'kinetic' && c.props && Array.isArray(c.props.words)).flatMap((c) => c.props.words);
  const speaksWholeSentence = sc.words && sc.words.length > 0 && rowWords.length === sc.words.length && rowWords.every((w, i) => String(w.text).trim() === String(sc.words[i][0]).trim());
  if (window.__CAPTIONS__ === false || speaksWholeSentence) { caps.style.display = 'none'; prog.style.display = 'none'; }
  else {
  caps.style.display = ''; prog.style.display = '';
  const relWords = sc.words.map((w) => [w[0], w[1] - sc.start, w[2] - sc.start]);
  // A scene that ends mid-clause leaves the band holding a stub - the sky film's s3br ended on
  // "بينما الضوء" under a 700 panel. The picture is a meaning unit and does not change for a caption,
  // so the band finishes the clause from the next scene's words: display only, never past the first
  // clause mark, at most five words. The next scene's own steps continue from where the borrowed words
  // ended, so nothing is drawn twice and no scene is added or removed.
  const CAP_BORROW_MAX = 5;
  const endsOnClause = (token) => /[,،;؛:.!?؟]$/.test(String(token || '').trim());
  let capWords = relWords;
  const sceneIndex = scenes.indexOf(active);
  const nextScene = sceneIndex >= 0 && sceneIndex + 1 < scenes.length ? scenes[sceneIndex + 1].sc : null;
  if (relWords.length > 0 && nextScene && nextScene.words && !endsOnClause(relWords[relWords.length - 1][0])) {
    const borrow = [];
    for (let k = 0; k < nextScene.words.length && borrow.length < CAP_BORROW_MAX; k += 1) {
      const token = nextScene.words[k][0];
      borrow.push([token, relWords[relWords.length - 1][2], relWords[relWords.length - 1][2]]);
      if (endsOnClause(token)) break;
    }
    if (borrow.length > 0 && borrow.length <= CAP_BORROW_MAX) {
      capWords = relWords.concat(borrow);
      window.__BORROW__ = window.__BORROW__ || [];
      window.__BORROW__.push({ scene: sc.id, at: Number(sc.end), words: borrow.map((w) => w[0]).join(' ') });
    }
  }
  let wi = relWords.findIndex((w) => u >= w[1] && u < w[2]); if (wi < 0) wi = relWords.findIndex((w) => u < w[1]) - 1;
  if (wi < 0 && u >= relWords[relWords.length - 1][2]) wi = relWords.length - 1;
  if (wi < 0) { caps.style.opacity = 0; capKey = ''; } else {
    // Which line holds the spoken word, and where that line starts. A line used to be a fixed four
    // words, which cut every fourth word wherever it fell, mid-clause as often as not; the boundary
    // is a pause in the voice now, from captionLines, the same rule the motion engine ends a line
    // on. The character budget only decides how far a line may reach, never where it ends.
    const groups = captionLines(capWords.map((w) => ({ text: w[0], start: w[1], end: w[2] })));
    // The last line is led: it arrives CAP_LEAD before its first word is spoken, so the sentence is
    // legible before the cut instead of completing a tenth of a second before the picture changes.
    // Only the choice of which line is showing moves; the accent stays on the word being spoken and
    // no word moves against the voice.
    const CAP_LEAD = 0.2;
    let wiLine = wi;
    if (wi >= 0 && wi < relWords.length - 1) {
      const uLead = u + CAP_LEAD;
      let k = relWords.findIndex((w) => uLead >= w[1] && uLead < w[2]);
      if (k > wi) wiLine = k;
    }
    let start = 0, count = relWords.length, seen = 0, prevStart = -1, prevCount = 0;
    for (let g = 0; g < groups.length; g += 1) {
      if (wiLine < seen + groups[g].length) { start = seen; count = groups[g].length; break; }
      prevStart = seen; prevCount = groups[g].length;
      seen += groups[g].length;
    }
    // A one-word line at the end of a scene is a lone word on a black band. Take it back into the
    // line before it when the two still fit one line at the caption's own size; a fragment that
    // genuinely cannot fit keeps its own line rather than shrinking the band's type.
    let merged = count === 1 && prevStart >= 0 && start + count === relWords.length;
    if (merged) { start = prevStart; count = prevCount + 1; }
    const drawRange = (s0, n0) => {
      capPill.innerHTML = '';
      capWords.slice(s0, s0 + n0).forEach((w) => { const sp = el('span', '', capPill); sp.textContent = w[0] + ' '; });
      const fit = fitCaps();
      window.__CAPFIT__ = window.__CAPFIT__ || [];
      window.__CAPFIT__.push(Object.assign({ scene: active.idx, text: capWords.slice(s0, s0 + n0).map((w) => w[0]).join(' ') }, fit));
      return fit;
    };
    // The whole sentence, on one line, when the band takes it at the caption's own size. A viewer
    // reads a sentence, not a line: the last line arriving alone before the cut is a fragment even
    // when it carries the word the sentence is about. A line that has to wrap or shrink to fit is
    // not one line, so the probe decides, at the band's own size, and the sentence breaks as before
    // when it will not fit.
    if (groups.length > 1) {
      const probe = drawRange(0, relWords.length);
      if (captionMergedLineFits(probe, CAP_FS)) { start = 0; count = relWords.length; }
    }
    caps.style.opacity = 1;
    let key = active.idx + ':' + start + ':' + count;
    if (key !== capKey) {
      capKey = key;
      const fit = drawRange(start, count);
      if (merged && !captionMergedLineFits(fit, CAP_FS)) { start = prevStart + prevCount; count = 1; capKey = active.idx + ':' + start + ':' + count; drawRange(start, count); }
    }
    // A caption word appears when the voice reaches it. The whole clause used to be drawn from its
    // first word, so the line carried the number and the rest of the sentence seconds before they
    // were spoken: Ali, 17 Dec, watching "700" sit in the subtitle before the narrator said it. The
    // span keeps its space so the line cannot reflow mid-clause, and only its visibility changes.
    // The whole line stands from its first word and the voice moves through it: a word not yet
    // spoken sits at 35 percent, a spoken word is full white, and the word being spoken carries the
    // accent. Hiding the unspoken words left one orange word alone on a black band at the top of a
    // scene, which reads as a fault rather than as a reveal.
    [...capPill.children].forEach((s, k) => {
      const at = start + k;
      s.className = at === wi ? 'on' : '';
      s.style.visibility = 'visible';
      s.style.opacity = at <= wi ? '1' : '0.35';
    }); }
  }
}
/* ---------- text fit: measured once after fonts load; pure afterwards ---------- */
const SAFE_X = Math.round(W * 0.069), SAFE_W = W - 2 * SAFE_X;
/**
 * How much a scene may be squeezed before it is a different design rather than a smaller one.
 * The scene's own box already ends above the caption band; this is the second line of defence for
 * the case where its contents are taller than that box, which is what a board plus a kinetic
 * produces: two blocks in a column, centred, and the lower one spilling into the band.
 */
const SCENE_ZOOM_FLOOR = 0.55;

function fitScene(s) {
  const H = s.sceneEl.clientHeight;
  const W = s.sceneEl.clientWidth;
  if (!H || !W) return;
  // A board is a drawing with its own labels, whether or not it happens to contain a map frame. The
  // quantity and time boards have no map, and classifying them as "text" meant they were handed to
  // the word fitter, which only knows how to shrink .kw spans - so their labels kept their size and
  // were clipped by the board's own box.
  const isBoard = (c) => !!(c.el && (c.el.classList.contains('brd') || c.el.querySelector('.brd-map')));
  const blocks = s.comps.filter(isBoard);
  const texts = s.comps.filter((c) => c.el && !isBoard(c));
  // The scene is a column of a fixed height, so its parts share that height instead of each asking
  // for what it would like. The drawing gets a height it can plan against and the words get the
  // rest, sized to fit it. Before this, a board asked for a 16:9 frame as wide as the scene and the
  // kinetic under it was drawn at a size that ran under the caption band and was clipped.
  const shares = sceneShares(H, s.comps.length, blocks.length > 0, texts.length > 0);
  // Every part gets a slice of its own portion. A scene with two drawings and a line of words used
  // to hand the whole drawing portion to each drawing, so the parts summed to more than the scene
  // and the last one was clipped at the edge. The portions are split, not repeated.
  const blockShare = blocks.length ? Math.floor(shares.blockShare / blocks.length) : 0;
  const textPortion = texts.length ? shares.textShare : 0;
  // Ink that touches the scene edge is ink that has been cut. The words keep a hair of clearance
  // from the bottom of the column so "fits" means a visible gap, not a glyph resting on the clip.
  const textInset = Math.max(4, Math.round(textPortion * 0.05));
  const textShare = texts.length ? Math.max(24, Math.floor(textPortion / texts.length) - textInset) : 0;
  blocks.forEach((c) => {
    const wrap = c.el;
    // A portrait card is composed by the two-panel rule and sized there. Fitting it to a share of the
    // scene height clipped its own name away: the text was laid out 12px below the frame and the wrapper
    // was 190px tall, so the name was painted outside its own box and never appeared.
    if (wrap.classList.contains('prt')) {
      wrap.style.height = 'auto';
      wrap.style.maxHeight = 'none';
      wrap.style.overflow = 'visible';
      return;
    }
    const frame = wrap.querySelector('.brd-map');
    if (s.chip && !frame) {
      // A compact chip lane takes room from the entire board, not from its last row.
      // Fit the natural board as a unit so the bar and its rounded ends stay visible.
      wrap.style.zoom = '1';
      const natural = wrap.offsetHeight;
      if (natural > blockShare && blockShare > 0) wrap.style.zoom = String((blockShare - 1) / natural);
      return;
    }
    // The wrapper is the box that clips, so everything the board draws has to live inside it: the
    // map frame, the name above it and the detail below it. Giving the frame the whole share and
    // leaving the labels outside it is what cut the noun in half and left a sliver of the date.
    wrap.style.height = blockShare + 'px';
    wrap.style.maxHeight = blockShare + 'px';
    // A board with a drawing frame clips its labels to the frame; a board whose drawing is a band lets it
    // run past the box, or the ground ends in a visible edge inside the picture.
    wrap.style.overflow = frame ? 'visible' : 'hidden';
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.alignItems = 'flex-start';
    wrap.style.justifyContent = 'center';
    // A label resting exactly on the box that clips it is a label about to be cut: the descenders of
    // the line below are enough to shear it. The box keeps a small inset at both ends so "inside"
    // means a visible gap.
    wrap.style.boxSizing = 'border-box';
    wrap.style.paddingBlock = Math.round(6 * (H / 720)) + 'px';
    if (frame) {
      const labels = [...wrap.children].filter((k) => k !== frame);
      const labelH = labels.reduce((n, k) => n + (k.getBoundingClientRect().height || 0), 0);
      // A label 8px above the caption band is a label about to collide with it, and a longer one would.
      // The block keeps a fixed clearance under the drawing instead of resting on the band.
      // The reserve under the drawing was 26px of every block, which on a two-component scene is a fifth
      // of the drawing's height for a label that is often not there. What the frame does not take, the
      // frame shows as ground: a small drawing on a large dark field is what the black-frame guard refuses.
      const room = Math.max(40, blockShare - labelH - Math.round(6 * (H / 720)));
      // The frame keeps the drawing's own 3:1 aspect. It used to take the whole column width (1.18W) and
      // whatever height the column had left, which made the SVG viewport a five-to-one strip; the art is
      // drawn in a 300x100 view box with preserveAspectRatio="slice", so it was scaled to cover the strip
      // and cropped top and bottom - a full circle drew as a half disc at the edge of the frame. Height
      // comes from the room the column has, width follows from it, and the frame is centred on the content
      // centre instead of pushed off it.
      const wantH = Math.max(60, Math.min(room, Math.round((W * 1.18) / 3)));
      const wantW = Math.min(Math.round(W * 1.18), wantH * 3);
      frame.style.aspectRatio = 'auto';
      frame.style.height = wantH + 'px';
      frame.style.maxHeight = wantH + 'px';
      frame.style.width = wantW + 'px';
      frame.style.margin = '0 auto';
      // The frame no longer clips: it was the box cutting the ground 31px short of the picture's edge.
      // The drawing clips itself - the SVG has its own viewport - so nothing spills that should not.
      frame.style.overflow = 'visible';
      const art = frame.querySelector('svg');
      if (art) { art.style.width = '100%'; art.style.height = '100%'; art.style.display = 'block'; }
    }
    // A board drawn without a map frame (a timeline, a bar, a chain) is one block of type and rules
    // that has no height budget of its own. It is scaled as a whole to the share instead of being
    // clipped: a smaller board is legible, a board with half a date is not.
    const inner = [...wrap.children].find((k) => k !== frame) || null;
    const tallest = inner ? Math.max(...[...wrap.children].map((k) => k.getBoundingClientRect().height)) : 0;
    if (!frame && inner && tallest > blockShare - 2) {
      const sc = Math.max(0.35, (blockShare - 2) / tallest);
      [...wrap.children].forEach((k) => { k.style.transformOrigin = 'center center'; k.style.transform = 'scale(' + sc + ')'; });
      wrap.style.height = blockShare + 'px';
    }
  });
  texts.forEach((c) => {
    const box = c.el;
    const words = [...box.querySelectorAll('.kw')];
    const base = words.length ? parseFloat(getComputedStyle(words[0]).fontSize) : parseFloat(getComputedStyle(box).fontSize) || 60;
    const setSize = (px) => {
      if (words.length) words.forEach((word) => { word.style.fontSize = px + 'px'; });
      else box.style.fontSize = px + 'px';
    };
    // The budget has to be on the box before it is measured. With maxHeight written after the loop,
    // scrollHeight always equalled clientHeight, so the loop believed every box fitted, the first
    // box that was genuinely too tall was clipped by overflow:hidden, and the word lost the bottom
    // of its letters.
    box.style.maxHeight = textShare + 'px';
    box.style.overflow = 'hidden';
    // The words themselves are what the reader sees, so the spans are what the budget is measured
    // on. The kicker above a kinetic is absolutely positioned outside the box and would otherwise
    // count as overflow forever.
    const inner = words.length ? words : [...box.children];
    const measure = () => {
      const b = box.getBoundingClientRect();
      let bottom = -Infinity, top = Infinity, right = -Infinity, left = Infinity;
      inner.forEach((k) => {
        const r = k.getBoundingClientRect();
        if (!r.width && !r.height) return;
        bottom = Math.max(bottom, r.bottom); top = Math.min(top, r.top);
        right = Math.max(right, r.right); left = Math.min(left, r.left);
      });
      if (bottom === -Infinity) return null;
      return { b, h: bottom - top, w: right - left, bottom, top, right, left };
    };
    const overflows = () => {
      const m = measure();
      if (!m) return false;
      return m.bottom > m.b.bottom + 1 || m.top < m.b.top - 1 || m.right > m.b.right + 1 || m.left < m.b.left - 1;
    };
    // Solve for the size instead of stepping towards it. Stepping made the two frame sizes
    // disagree: the same word landed at a different fraction of the frame at 720p and 1080p
    // because the number of 0.94 steps it took to fit depended on the frame. One ratio, taken from
    // the measured ink and the box it has to live in, scales the type with the frame.
    const m0 = measure();
    if (m0 && (m0.h > 0 || m0.w > 0)) {
      const availH = m0.b.height;
      const availW = m0.b.width;
      const ratio = Math.min(1, availH / (m0.h || availH), availW / (m0.w || availW));
      if (ratio < 1) setSize(Math.max(8, Math.floor(base * ratio * 0.98)));
    }
    // The ratio is exact arithmetic on a measured box; this only takes up the rounding and the
    // difference a reflow makes after the first write.
    const floor = Math.max(12, Math.round(H * 0.016));
    let guard = 0;
    let fs = words.length ? parseFloat(getComputedStyle(words[0]).fontSize) : parseFloat(getComputedStyle(box).fontSize);
    while (overflows() && fs > floor && guard++ < 24) {
      fs = Math.floor(fs * 0.97);
      setSize(fs);
    }
  });
  const worst = () => {
    const box = s.sceneEl.getBoundingClientRect();
    let out = 0;
    s.comps.forEach((c) => {
      if (!c.el) return;
      const r = c.el.getBoundingClientRect();
      out = Math.max(out, r.bottom - box.bottom, box.top - r.top);
    });
    return out;
  };
  s.overflowPx = worst();
}

/**
 * The drawn content fills the frame as one union.
 *
 * A figure that clears every per-element check can still be an icon on a plate: two planets at a fifth
 * of the frame height, a wave in a corner. The spec asks the drawn content, as one union and with the
 * caption excluded, to reach 40% of the frame height and 50% of the frame width, so this measures the
 * bounding box of everything the scene draws and grows it until the union reaches both. Scaling parts
 * one at a time let a two-part scene through - the pair is the subject, and the pair grows together.
 *
 * A transform, not a zoom: the layout stays where fitScene put it, and the union is read straight back
 * off the same rectangles the check uses, so the next pass sees what the last one did. The scene is
 * centred in the space above the caption because the content box already is.
 */
/**
 * Puts each element's label under its own shape. The label divs live on the stage so the union scale
 * cannot resize them, which means their position has to be computed from the shape's own box once the
 * svg has a size: the viewBox is 300x100 with meet, so a point in the drawing maps to
 * offset + point * min(w/300, h/100), and the label sits centred under the shape's bottom edge.
 */
function placeElementLabels(s) {
  if (!s.elLabels || !s.elLabels.length) return;
  const svg = s.sceneEl ? s.sceneEl.querySelector('svg') : null;
  const stage = document.getElementById('stage');
  if (!svg || !stage) return;
  const v = svg.getBoundingClientRect(), st = stage.getBoundingClientRect();
  if (!v.width || !v.height) return;
  const scale = Math.min(v.width / 300, v.height / 100);
  const ox = v.left + (v.width - 300 * scale) / 2;
  const oy = v.top + (v.height - 100 * scale) / 2;
  s.elLabels.forEach((node) => {
    const box = String(node.dataset.vb || '').split(',').map(Number);
    if (box.length !== 4 || box.some((n) => !Number.isFinite(n))) return;
    const cx = ox + ((box[0] + box[2]) / 2) * scale;
    const bottom = oy + box[3] * scale;
    // Under the shape, not on it: the div is anchored by its top edge, four pixels below the shape's
    // bottom. Anchoring by the bottom edge put the words inside the block they name, which reads as a
    // label printed on the shape rather than a name under it.
    node.style.left = Math.round(cx - st.left) + 'px';
    node.style.right = 'auto';
    node.style.width = 'auto';
    node.style.whiteSpace = 'nowrap';
    node.style.transform = 'translateX(-50%)';
    node.style.bottom = 'auto';
    node.style.top = Math.round(bottom - st.top + 4) + 'px';
  });
}

function growToUnion(s) {
  const root = s.sceneEl;
  if (!root) return;
  const box = root.getBoundingClientRect();
  if (!box.height || !box.width) return;
  const content = s.content || root;
  // Measure the drawing at the scene's settled size, not at whatever part of the entrance push the pass
  // happened to run on. The push runs from 1/1.12 up to 1.0 across the scene, so a fit measured early
  // came out 12 percent small and the drawing grew past its region by the end of the scene. The root is
  // neutralised for the measurement and put back before anything paints.
  const savedRootTransform = root.style.transform;
  root.style.transform = 'none';
  // Measure what is on screen, not what the plan says. Reading s.comps[i].el missed every scene whose
  // content was drawn into the column itself or rebuilt on its cue - one such scene sat at 2.1% of the
  // frame while the pass reported nothing to grow. The union is every visible descendant of the scene
  // root; the caption and the chrome are siblings of that root, so they are excluded by construction.
  const measure = () => {
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    // The marks the viewer sees, not the boxes that hold them. Measured over every descendant the union
    // was the frame's own column - the same 314x678 for every scene - so the pass compared the container
    // with itself, never grew a small subject and took 10% off for a hairline overflow instead.
    const marks = root.querySelectorAll('svg path, svg circle, svg ellipse, svg rect, svg line, svg polyline, svg polygon, svg text');
    const nodes = marks.length ? marks : root.querySelectorAll('*');
    nodes.forEach((el) => {
      if (!el.getClientRects().length) return;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) return;
      const r = el.getBoundingClientRect();
      // A flat line has no height and an upright one no width, and the old height-or-width guard dropped both:
      // the prism's beam and its fan measured 462 wide when the ink on the frame ran 820, so the fit was
      // computed from the middle of the drawing and the beam was cut at x=0. A mark counts if it has any
      // extent, and its stroke is added back, because the rect is the path and the ink is wider.
      if (!r.width && !r.height) return;
      const stroke = Number(style.strokeWidth) || 0;
      const half = stroke / 2;
      // A mark wider than 1.2 boxes used to be dropped here, to skip the frame and the ground. It also
      // dropped the very marks that proved an overflow, so the union measured the art that fit and the
      // pass grew a drawing out of the frame while reporting it had stopped. The non-art nodes are named
      // instead, and everything else counts whatever its size.
      if (/(^| )(fig-ground|shade)( |$)/.test(String(el.className || ''))) return;
      top = Math.min(top, r.top - half); bottom = Math.max(bottom, r.bottom + half);
      left = Math.min(left, r.left - half); right = Math.max(right, r.right + half);
    });
    // A shape's own word is part of the drawing. The marks are what the SVG draws, and the word under a
    // bar is a div beside it - so the box stopped at the shape and the label was laid on the caption.
    // Every label's own height is added to the bottom, for any shape that has one.

    return Number.isFinite(top) ? { top, bottom, left, right, h: bottom - top, w: right - left } : null;
  };
  // The region the drawing has to live in: the stage above the caption band, less a margin, less the
  // label's own strip when the scene carries one. The band's top edge is where the picture stops, so art
  // past it is art nobody sees - and a label past it is a label the reviewer finds by scanning for text
  // and getting nothing. This is the measurement the record used to report and nothing acted on.
  const stageEl = document.getElementById('stage');
  const stage = stageEl ? stageEl.getBoundingClientRect() : box;
  const bandH = CAP_BAND > 0 ? CAP_BAND * (stage.height / H) : 0;
  const bandTop = stage.bottom - bandH;
  const padX = Math.round(stage.width * 0.02), padY = Math.round(stage.height * 0.02);
  const labelEl = s.labelEl || root.querySelector('.brd-label');
  // The label's own strip, measured when it is on screen; a strip of a fixed fraction when it is not yet
  // displayed, so a scene grown before its label is shown still leaves the room for it.
  const labelRect = labelEl ? labelEl.getBoundingClientRect() : null;
  const labelTop = labelRect && labelRect.height > 0 ? labelRect.top - 6 : bandTop - Math.round(stage.height * 0.05);
  // The caption's own strip is reserved too. The band's top edge is where the caption sits, and a caption
  // drawn above the band - which is what the caption's own layout does on a drawn scene - is text the
  // drawing is allowed to reach through unless its height is taken out of the region as well.
  const capsEl = root.querySelector('.caps');
  const capsRect = capsEl ? capsEl.getBoundingClientRect() : null;
  // The caption's box is empty at the moment a scene is fitted - its words arrive as they are spoken -
  // so measuring it alone reserved nothing and the drawing was laid through the sentence. The strip is
  // the measured box when there is one, and a fixed share of the stage when there is not.
  const captionStrip = Math.round(stage.height * 0.2);
  // A shape's own word is drawn under the shape, and those words live on the stage rather than inside the
  // scene - so the box the fitter measured stopped at the marks and the word was laid on the caption.
  // Their height comes out of the region for every drawing that has one.
  const labelStrip = (() => {
    const nodes = [...document.querySelectorAll('.brd-elabel')].filter((node) => node.getClientRects().length);
    return nodes.length ? Math.round(Math.max(...nodes.map((node) => node.getBoundingClientRect().height)) + 6) : 0;
  })();
  const captionTop = capsRect && capsRect.height > 0 ? Math.min(capsRect.top - 8, bandTop) : bandTop - captionStrip;
  const region = {
    left: stage.left + padX, right: stage.right - padX,
    top: stage.top + padY, bottom: Math.min(bandTop - padY, labelTop, captionTop) - labelStrip,
  };
  const regionW = region.right - region.left, regionH = region.bottom - region.top;
  if (regionW <= 0 || regionH <= 0) { root.style.transform = savedRootTransform; return; }
  const targetArea = regionW * regionH * (0.18 / 0.36);
  const minWidth = regionW * (0.35 / 0.6);
  const inside = (u) => u.left >= region.left - 1 && u.right <= region.right + 1
    && u.top >= region.top - 1 && u.bottom <= region.bottom + 1;
  const apply = (scale, dx, dy) => {
    content.style.transformOrigin = '50% 50%';
    content.style.transform = 'translate(' + dx.toFixed(2) + 'px,' + dy.toFixed(2) + 'px) scale(' + scale.toFixed(3) + ')';
  };
  // One scale, decided from the drawing at its laid-out size, then placed by measuring where it landed.
  // The old loop grew until the union fit the content box and shrank 10% per pass when it did not, which
  // is how a drawing ended up at x=-343 with a width of 1966 on a 1280 frame: the marks that proved the
  // overflow were the marks the measurement dropped, so the fit test never saw them.
  apply(1, 0, 0);
  const start = measure();
  if (!start || start.w <= 0 || start.h <= 0) { root.style.transform = savedRootTransform; return; }
  const svg0 = root.querySelector('svg');
  const surface = svg0 ? svg0.getBoundingClientRect() : null;
  const needed = Math.max(1, Math.sqrt(targetArea / (start.w * start.h)), minWidth / start.w);
  // The art and the surface that holds it both have to fit, so a small subject cannot be grown until its
  // own svg reaches past the frame either.
  const artRoom = Math.min(regionW / start.w, regionH / start.h);
  const surfaceRoom = surface && surface.width > 0 && surface.height > 0
    ? Math.min(regionW / surface.width, regionH / surface.height) : artRoom;
  const scale0 = Math.max(0.2, Math.min(2.6, needed, artRoom, surfaceRoom));
  console.log('fit ' + (s.sc.id || '?') + ' start ' + Math.round(start.w) + 'x' + Math.round(start.h)
    + ' needed ' + needed.toFixed(2) + ' art ' + artRoom.toFixed(2) + ' surface ' + surfaceRoom.toFixed(2)
    + ' surfaceBox ' + (surface ? Math.round(surface.width) + 'x' + Math.round(surface.height) : 'none')
    + ' region ' + Math.round(regionW) + 'x' + Math.round(regionH) + ' scale ' + scale0.toFixed(3));
  let scale = scale0;
  let dx = 0, dy = 0;
  apply(scale, dx, dy);
  for (let pass = 0; pass < 5; pass += 1) {
    const u = measure();
    if (!u) break;
    // The scale was decided from a measurement taken before the transform; the drawing is what decides
    // whether it fits. A pass that measured the art as fitting and left it running off both frame edges
    // is how the prism came out cut at x=0 and x=1279 with the record saying insideRegion true.
    const fitX = regionW / u.w, fitY = regionH / u.h;
    if (fitX < 0.999 || fitY < 0.999) {
      scale = Math.max(0.15, scale * Math.min(fitX, fitY) * 0.985);
      dx = 0; dy = 0;
      apply(scale, dx, dy);
      continue;
    }
    let moveX = 0, moveY = 0;
    if (u.left < region.left) moveX = region.left - u.left;
    else if (u.right > region.right) moveX = region.right - u.right;
    if (u.top < region.top) moveY = region.top - u.top;
    else if (u.bottom > region.bottom) moveY = region.bottom - u.bottom;
    if (!moveX && !moveY) break;
    dx += moveX; dy += moveY;
    apply(scale, dx, dy);
  }
  content.dataset.unionScale = String(Number(scale.toFixed(3)));
  const done = measure();
  console.log('union ' + (s.sc.id || '?') + ' ' + (done ? (done.h.toFixed(1) + 'x' + done.w.toFixed(1)) : 'none')
    + ' scale ' + scale.toFixed(3) + ' region ' + Math.round(regionW) + 'x' + Math.round(regionH));
  // The picture is what the viewer judges, so the check is the picture's own geometry: the art inside the
  // region above the band, no ink touching a frame edge, and nothing cut by the surface that holds it.
  // Recorded for every drawn scene and warned on, so a regression is loud in the render log.
  if (done) {
    const art = done;
    const svg = svg0;
    const view = svg ? svg.getBoundingClientRect() : null;
    const clipped = !!view && (art.top < view.top - 1 || art.bottom > view.bottom + 1
      || art.left < view.left - 1 || art.right > view.right + 1);
    const touchesEdge = art.left < stage.left + 2 || art.right > stage.right - 2
      || art.top < stage.top + 2 || art.bottom > bandTop - 2;
    const rec = {
      scene: s.sc.id || '?',
      scale: Number(scale.toFixed(3)),
      fillH: Number((art.h / regionH).toFixed(3)),
      fillW: Number((art.w / regionW).toFixed(3)),
      insideRegion: inside(art), touchesEdge, clipped,
      bandTop: Math.round(bandTop),
      art: { x: Math.round(art.left), y: Math.round(art.top), w: Math.round(art.w), h: Math.round(art.h) },
      svg: view ? { x: Math.round(view.left), y: Math.round(view.top), w: Math.round(view.width), h: Math.round(view.height) } : null,
    };
    (window.__DRAWBOX__ = window.__DRAWBOX__ || []).push(rec);
    if (!rec.insideRegion || touchesEdge || clipped) console.warn('drawbox ' + JSON.stringify(rec));
  }
  root.style.transform = savedRootTransform;
  placeElementLabels(s);
}

function fitAll() {
  // A measuring pass shows every scene at once and must hide every scene again. It hid them at the end of
  // each iteration with nothing around the measurement, so one throw - a fit row with no kids, a sheet with
  // no band, a node detached mid-layout - left that scene and every scene after it on screen at once. The
  // frames of the sky film show exactly that shape: a later scene's drawing stacked over an earlier scene's
  // caption. The restore lives in a finally now, so the pass cannot leave a scene visible whatever throws.
  scenes.forEach((s) => { s.sceneEl.style.display = 'flex'; s.sceneEl.style.opacity = 0;
    try {
    fitScene(s);
    growToUnion(s);
    s.comps.forEach((c) => {
      if (c.fitRow) { const box = c.el; const kids = [...box.children].filter((k) => k.classList.contains('kw')); let size = parseFloat(kids[0].style.fontSize); const min = Math.max(24, Math.round(34 * SCALE));
        const gap = Math.round(22 * SCALE); const rowW = () => kids.reduce((n, k) => n + k.getBoundingClientRect().width, 0) + gap * (kids.length - 1); while (rowW() > SAFE_W && size > min) { size = Math.max(min, Math.floor(size * 0.94)); kids.forEach((k) => { k.style.fontSize = size + 'px'; }); }
        box.dataset.fitted = size; if (rowW() > SAFE_W + 1) { box.style.flexWrap = 'wrap'; box.style.whiteSpace = 'normal'; } }
      // A block that does not fit shrinks until it does, in both directions: the width check alone
      // let a wrapped line grow past the bottom of the sheet, and a line that overflows sideways lost
      // its last letters to the clip.
      (c.fit || []).forEach((e) => { const host = c.fitHost || e; let fs = parseFloat(getComputedStyle(host).fontSize);
        const sheet = e.closest('.psheet') || e.parentElement || e;
        // A paper device is laid out in em off the sheet's own font-size, so the card shrinks as one
        // piece: shrinking only the paragraph left the padding and the signature at full size and the
        // sheet taller than the frame. The last term is that frame: the sheet has to fit the band the
        // scene is drawn in, which at 16:9 is far shorter than the prototype it was designed on.
        const band = (sheet.closest('.scene') || sheet.parentElement || sheet).getBoundingClientRect().height;
        const over = () => Math.max(e.scrollWidth - e.clientWidth, Math.round(e.getBoundingClientRect().bottom - (sheet.getBoundingClientRect().bottom - 24)), Math.round(sheet.getBoundingClientRect().height - band));
        while (over() > 0.5 && fs > 20) { fs -= 2; host.style.fontSize = fs + 'px'; } });
    });
    } finally { s.sceneEl.style.display = 'none'; s.sceneEl.style.opacity = 1; } });
}
/* Layout gate: at the settled moment of each scene, every visible block must sit inside the safe area. Returns offenders. */
function layoutReport() {
  const out = [];
  scenes.forEach((s) => { const t = s.sc.end - 0.55; seek(t);
    s.sceneEl.querySelectorAll('*').forEach((e) => {
      if (e.closest('svg') && e.tagName.toLowerCase() !== 'svg') return; if (getComputedStyle(e).opacity === '0') return; const r = e.getBoundingClientRect(); if (!r.width) return;
      const clipped = e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline';
      if (r.left < 24 || r.right > W - 24 || r.top < 140 || r.bottom > 895 || clipped) out.push({ scene: s.sc.id, cls: String(e.className.baseVal ?? e.className).slice(0, 30), text: (e.textContent || '').slice(0, 20), left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), clipped }); }); 
    const used = [...s.sceneEl.children].map((e) => e.getBoundingClientRect()); const top = Math.min(...used.map((r) => r.top)), bottom = Math.max(...used.map((r) => r.bottom));
    out.push({ scene: s.sc.id, info: 'content', top: Math.round(top), bottom: Math.round(bottom), fillPct: Math.round(((bottom - top) / (890 - 150)) * 100) }); });
  return out;
}
window.__layoutReport = layoutReport;
window.__DURATION__ = TOTAL; window.__seek = seek; window.__seekSettled = () => Promise.all(CLIP_SEEKS.splice(0)).then(() => undefined);
// The grade a photograph gets depends on how bright it is, and a plate cannot be measured until it has
// decoded. So every plate is measured here, before the film is declared ready: the worker waits on
// __ready, which means no frame is ever captured with a plate at the wrong grade.
// The accent word in the caption is the channel's accent, and a channel's accent is chosen to look right
// as a shape, not to be read as type on a dark band. The engine derives the tint from the accent - same
// hue, lifted until it can be read - and refuses a tint that cannot reach three to one against the worst
// pixel the band allows, because a caption nobody can read is not a caption.
const CAP_WORST_PIXEL = 0.1;
const CAP_ACCENT_MIN_RATIO = 3;
// The tint is derived to a margin, not to the line: compression softens an edge and eats a tenth of a ratio.
const CAP_ACCENT_TARGET_RATIO = 3.6;
const deriveCapAccent = () => {
  const read = (name, fallback) => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const hex = /^#([0-9a-f]{6})$/i.exec(raw);
    if (!hex) return fallback;
    return [parseInt(hex[1].slice(0, 2), 16) / 255, parseInt(hex[1].slice(2, 4), 16) / 255, parseInt(hex[1].slice(4, 6), 16) / 255];
  };
  const luma = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const toHsl = (rgb) => {
    const mx = Math.max(...rgb), mn = Math.min(...rgb), d = mx - mn;
    let h = 0;
    if (d !== 0) {
      if (mx === rgb[0]) h = 60 * (((rgb[1] - rgb[2]) / d) % 6);
      else if (mx === rgb[1]) h = 60 * ((rgb[2] - rgb[0]) / d + 2);
      else h = 60 * ((rgb[0] - rgb[1]) / d + 4);
    }
    const l = (mx + mn) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    return [h < 0 ? h + 360 : h, s, l];
  };
  const fromHsl = (h, s, l) => {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const seg = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return seg.map((v) => Math.min(1, Math.max(0, v + m)));
  };
  const hexOf = (rgb) => '#' + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const accent = read('--accent', [1, 0.42, 0.21]);
  const [hue, sat] = toHsl(accent);
  let lightness = toHsl(accent)[2];
  let tint = accent;
  // Lift the same hue until it reads, and stop at the point where it stops looking like the accent.
  for (let guard = 0; guard < 40; guard += 1) {
    tint = fromHsl(hue, Math.max(0.55, sat), lightness);
    if (ratio(luma(tint), CAP_WORST_PIXEL) >= CAP_ACCENT_TARGET_RATIO) break;
    lightness = Math.min(0.92, lightness + 0.02);
  }
  const ok = ratio(luma(tint), CAP_WORST_PIXEL) >= CAP_ACCENT_MIN_RATIO;
  document.documentElement.style.setProperty('--cap-on', ok ? hexOf(tint) : 'var(--text)');
  window.__CAP_ACCENT__ = { accent: hexOf(accent), tint: ok ? hexOf(tint) : 'var(--text)', hue: Math.round(hue), ratio: Math.round(ratio(luma(tint), CAP_WORST_PIXEL) * 100) / 100, ok };
};
document.fonts.ready.then(async () => {
  deriveCapAccent(); fitAll(); seek(0);
  /* The pictures are CSS backgrounds, not <img>, so the renderer's readiness wait - fonts and
     document.images - never saw them. The delivered zodiac film opened on five identical frames of
     bare ground and the first photograph arrived at 0.167s as a hard cut: the page said it was ready
     while the first scene's picture was still decoding. Every backdrop the plan resolved is decoded
     here, before the page says it is ready, with a cap so one slow image cannot hold a render. */
  try {
    const urls = [];
    document.querySelectorAll('.bd').forEach((el) => {
      const m = /url\("?([^")]+)"?\)/.exec(el.style.backgroundImage || '');
      if (m && m[1] && urls.indexOf(m[1]) < 0) urls.push(m[1]);
    });
    const decode = (u) => new Promise((res) => {
      const img = new Image();
      const done = () => { if (img.decode) img.decode().then(res, res); else res(); };
      img.onload = done; img.onerror = res; img.src = u;
    });
    await Promise.race([
      Promise.all(urls.map(decode)),
      new Promise((res) => setTimeout(res, 8000)),
    ]);
    window.__BACKDROPS_DECODED__ = urls.length;
  } catch (e) { window.__BACKDROPS_DECODED__ = -1; }
  window.__ready = true;
});
})();
`;
