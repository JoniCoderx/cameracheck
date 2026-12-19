// Static site generator for MicTest+. No dependencies: `node build.mjs`
// Reads src/locales/*.json + site.config.json and writes the deployable site to docs/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, 'docs');
const SRC = path.join(ROOT, 'src');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const DOMAIN = cfg.domain.replace(/\/$/, '');
const BRAND = cfg.siteName;
const AD = cfg.adsense || {};
const adsOn = /^ca-pub-\d+$/.test(AD.client || '');

const PAGES = {
  home: { slug: '', tools: ['mic', 'cam', 'spk'], devices: true },
  mic: { slug: 'mic-test/', tools: ['mic'], devices: true },
  webcam: { slug: 'webcam-test/', tools: ['cam'], devices: true },
  speaker: { slug: 'speaker-test/', tools: ['spk'], devices: false }
};
Object.assign(PAGES, {
  discord: { slug: 'discord-mic-test/', tools: ['mic'], devices: false, variant: true, icon: 'mic' },
  zoom: { slug: 'zoom-mic-test/', tools: ['mic'], devices: false, variant: true, icon: 'mic' },
  iphone: { slug: 'iphone-mic-test/', tools: ['mic'], devices: false, variant: true, icon: 'mic' },
  android: { slug: 'android-mic-test/', tools: ['mic'], devices: false, variant: true, icon: 'mic' },
  airpods: { slug: 'airpods-mic-test/', tools: ['mic'], devices: true, variant: true, icon: 'mic' },
  headphone: { slug: 'headphone-test/', tools: ['spk'], devices: false, variant: true, icon: 'spk' },
  recorder: { slug: 'voice-recorder/', tools: ['rec'], devices: false, variant: true, icon: 'rec' },
  decibel: { slug: 'decibel-meter/', tools: ['db'], devices: false, variant: true, icon: 'gauge' },
  keyboard: { slug: 'keyboard-test/', tools: ['kb'], devices: false, variant: true, icon: 'kbd' },
  mouse: { slug: 'mouse-test/', tools: ['ms'], devices: false, variant: true, icon: 'mouse' },
  pixel: { slug: 'dead-pixel-test/', tools: ['px'], devices: false, variant: true, icon: 'screen' },
  gamepad: { slug: 'gamepad-test/', tools: ['gp'], devices: false, variant: true, icon: 'pad' },
  typing: { slug: 'typing-test/', tools: ['ty'], devices: false, variant: true, icon: 'type' },
  cps: { slug: 'cps-test/', tools: ['cps'], devices: false, variant: true, icon: 'click' },
  reaction: { slug: 'reaction-time-test/', tools: ['rt'], devices: false, variant: true, icon: 'bolt' },
  refresh: { slug: 'refresh-rate-test/', tools: ['hz'], devices: false, variant: true, icon: 'hz' },
  hearing: { slug: 'hearing-test/', tools: ['hr'], devices: false, variant: true, icon: 'ear' },
  water: { slug: 'water-eject/', tools: ['we'], devices: false, variant: true, icon: 'drop' }
});
const MEDIA_TOOLS = ['mic', 'cam', 'spk'];
const PAGE_ORDER = ['home', 'mic', 'webcam', 'speaker', 'decibel', 'keyboard', 'mouse', 'pixel', 'gamepad', 'typing', 'cps', 'reaction', 'refresh', 'hearing', 'water', 'recorder', 'discord', 'zoom', 'iphone', 'android', 'airpods', 'headphone'];
const VARIANTS = PAGE_ORDER.filter((p) => PAGES[p].variant);

/* ---------- load locales ---------- */
const en = JSON.parse(fs.readFileSync(path.join(SRC, 'locales/en.json'), 'utf8'));
const keysOf = (o, p = '') => Object.entries(o).flatMap(([k, v]) =>
  v && typeof v === 'object' && !Array.isArray(v) ? keysOf(v, p + k + '.') : [p + k]);
const enKeys = keysOf(en);
const locales = {};
const HAS_PAGE = {};
for (const lang of cfg.languages) {
  const f = path.join(SRC, `locales/${lang}.json`);
  if (!fs.existsSync(f)) { console.warn(`! skipping ${lang}: no locale file`); continue; }
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  const have = new Set(keysOf(data));
  const missing = enKeys.filter((k) => !have.has(k));
  if (missing.length) { console.warn(`! ${lang}: missing ${missing.length} keys (falling back to English): ${missing.slice(0, 5).join(', ')}…`); }
  // deep-merge with English as fallback
  const merge = (base, over) => {
    if (Array.isArray(base) || typeof base !== 'object' || base === null) return over ?? base;
    const o = {}; for (const k of Object.keys(base)) o[k] = merge(base[k], over ? over[k] : undefined); return o;
  };
  locales[lang] = merge(en, data);
  HAS_PAGE[lang] = new Set(Object.keys(data.pages || {}));
}
const LANGS = Object.keys(locales);
// a page exists in a language only if that language has its own translation of it
const pageLangs = (page) => LANGS.filter((l) => l === 'en' || HAS_PAGE[l].has(page));

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const prefix = (lang) => (lang === 'en' ? '/' : `/${lang}/`);
const urlFor = (lang, page) => prefix(lang) + PAGES[page].slug;
const abs = (u) => DOMAIN + u;
const stripTags = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const LM_FILE = path.join(ROOT, 'src/lastmod.json');
const LM = fs.existsSync(LM_FILE) ? JSON.parse(fs.readFileSync(LM_FILE, 'utf8')) : {};
const BUILD_DAY = new Date().toISOString().slice(0, 10);
const gitDay = (rel) => { try { return execSync(`git log -1 --format=%cs -- "docs/${rel}"`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null; } catch (e) { return null; } };
const write = (rel, content) => {
  if (/(^|\/)index\.html$/.test(rel) && !/^(admin|embed)\//.test(rel)) {
    const url = '/' + rel.replace(/index\.html$/, '');
    const norm = content.split(BUILD_DAY).join('').replace(/<time [^>]*>[^<]*<\/time>/g, '').replace(/<script>[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>/g, ''); // content only: code and styling changes don't count as an update
    const hash = crypto.createHash('md5').update(norm).digest('hex');
    const prev = LM[url];
    const day = prev && (prev.hash === hash || process.env.LM_REHASH) ? prev.date : prev ? BUILD_DAY : (gitDay(rel) || BUILD_DAY);
    LM[url] = { hash, date: day };
    if (day !== BUILD_DAY) {
      const lang = (content.match(/<html lang="([^"]+)"/) || [, 'en'])[1];
      const fmt = (d) => { try { return new Date(d).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { return d; } };
      content = content.split(fmt(BUILD_DAY)).join(fmt(day)).split(BUILD_DAY).join(day);
    }
  }
  const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content);
};
const lastmodOf = (u) => (LM[u] && LM[u].date) || BUILD_DAY;
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

/* ---------- copy static assets with cache-busting hashes ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const ver = {};
for (const f of fs.readdirSync(path.join(SRC, 'static'))) {
  const buf = fs.readFileSync(path.join(SRC, 'static', f));
  ver[f] = crypto.createHash('md5').update(buf).digest('hex').slice(0, 8);
  fs.writeFileSync(path.join(OUT, f), buf);
}
const asset = (f) => `/${f}?v=${ver[f]}`;

/* ---------- per-page social images (rendered by tools/og.cjs into src/og/) ---------- */
const OG_DIR = path.join(SRC, 'og'), OG_HAVE = new Set(), OG_HASH = {}, OG_JOBS = [];
if (fs.existsSync(OG_DIR)) for (const l of fs.readdirSync(OG_DIR)) {
  if (!fs.statSync(path.join(OG_DIR, l)).isDirectory()) continue;
  fs.mkdirSync(path.join(OUT, 'og', l), { recursive: true });
  for (const f of fs.readdirSync(path.join(OG_DIR, l))) {
    const buf = fs.readFileSync(path.join(OG_DIR, l, f));
    OG_HAVE.add(`${l}/${f}`); OG_HASH[`${l}/${f}`] = crypto.createHash('md5').update(buf).digest('hex').slice(0, 8);
    fs.writeFileSync(path.join(OUT, 'og', l, f), buf);
  }
}

/* ---------- inline CSS (one less render-blocking request) ---------- */
const minCss = (c) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/:\s+/g, ':').replace(/;}/g, '}').trim();
const CSS_INLINE = minCss(fs.readFileSync(path.join(SRC, 'static/styles.css'), 'utf8'));

/* ---------- inline + minified JS: each page gets only the sections its tools need ---------- */
const APP_SRC = fs.readFileSync(path.join(SRC, 'static/app.js'), 'utf8');
const SEC_GROUP = { 'MIC': 'media', 'CAMERA': 'media', 'SPEAKERS': 'media', 'DEVICES': 'media', 'results summary': 'media', 'DECIBEL METER': 'media', 'VOICE RECORDER': 'media', 'MEDIA INIT': 'media',
  'KEYBOARD TESTER': 'kb', 'MOUSE TESTER': 'ms', 'DEAD PIXEL TEST': 'px', 'shared': 'new', 'CONTROLLER TESTER': 'gp', 'TYPING TEST': 'ty', 'CLICK SPEED (CPS) TEST': 'cps',
  'REACTION TIME TEST': 'rt', 'REFRESH RATE TEST': 'hz', 'HEARING TEST': 'hr', 'WATER EJECT': 'we' };
const ALWAYS = /^(preamble|i18n|theme|helpers|hero button|language hint|tail)/;
const APP_SECS = APP_SRC.split(/(?=\n  \/\* -{16} )/).map((code) => {
  const m = code.match(/^\n  \/\* -{16} ([^\n]*)/);
  const name = m ? m[1].replace(/\s*-{4,}.*$/, '').replace(/:.*$/, '').trim() : 'preamble';
  return { name, code };
});
for (const sec of APP_SECS) if (!(sec.name in SEC_GROUP) && !ALWAYS.test(sec.name)) throw new Error('app.js section without a group: ' + sec.name);
const NEW_TOOLS = ['gp', 'ty', 'cps', 'rt', 'hz', 'hr', 'we'];
let esb = null; try { esb = await import('esbuild'); } catch (e) { console.warn('! esbuild not installed (npm i): app.js inlined without minification'); }
const JS_CACHE = {};
async function buildJs(tools) {
  const key = tools === 'all' ? 'all' : [...new Set(tools)].sort().join(',');
  if (JS_CACHE[key]) return JS_CACHE[key];
  const want = (g) => tools === 'all' || (g === 'media' ? tools.some((k) => MEDIA_TOOLS.includes(k) || k === 'rec' || k === 'db') : g === 'new' ? tools.some((k) => NEW_TOOLS.includes(k)) : tools.includes(g));
  let code = APP_SECS.filter((sec) => !(sec.name in SEC_GROUP) || want(SEC_GROUP[sec.name])).map((sec) => sec.code).join('');
  if (esb) code = (await esb.transform(code, { minify: true, target: 'es2019' })).code.trim();
  return (JS_CACHE[key] = code.replace(/<\/script/gi, '<\\/script'));
}
const JS_INLINE = await buildJs('all');
const JS_BASE = await buildJs([]);
const JS_FOR = {}; for (const [p, d] of Object.entries(PAGES)) JS_FOR[p] = await buildJs(d.tools);

const LOGO_SVG = fs.readFileSync(path.join(SRC, 'static/favicon.svg'), 'utf8').replace(/\s*\n\s*/g, '').replace('<svg ', '<svg aria-hidden="true" ');

/* ---------- guides (English) ---------- */
const GUIDES_BY_LANG = {};
for (const f of fs.readdirSync(path.join(SRC, 'guides'))) {
  if (!f.endsWith('.json')) continue;
  const gl = f.replace('.json', '');
  try {
    const g = JSON.parse(fs.readFileSync(path.join(SRC, 'guides', f), 'utf8'));
    const ref = gl === 'en' ? null : JSON.parse(fs.readFileSync(path.join(SRC, 'guides/en.json'), 'utf8'));
    if (ref && (g.guides.length !== ref.guides.length || g.guides.some((x, i) => x.slug !== ref.guides[i].slug) || !g.ui || !g.hub)) throw new Error('structure differs from en.json');
    GUIDES_BY_LANG[gl] = g;
  } catch (e) { console.warn(`! skipping guides/${f}: ${e.message}`); }
}
const GUIDES = GUIDES_BY_LANG.en;
const DX = {}; for (const f of fs.existsSync(path.join(SRC, 'dx')) ? fs.readdirSync(path.join(SRC, 'dx')) : []) if (f.endsWith('.json')) DX[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(SRC, 'dx', f), 'utf8'));
const DX_APP = { discord: 'discord', zoom: 'zoom', airpods: 'airpods' };
const dxBlock = (lang, page) => {
  const D = DX[lang]; if (!D) return '';
  const app = DX_APP[page] || 'other', U = D.ui;
  return `<div class="dx" id="dx" data-app="${app}">
      <h3 class="dx-title">${esc(U.title)}</h3>
      <p class="muted dx-lead">${esc(U.lead)}</p>
      <ol class="dx-steps" aria-hidden="true"><li class="on">${esc(U.step1)}</li><li>${esc(U.step2)}</li><li>${esc(U.step3)}</li></ol>
      <div class="dx-apps" role="radiogroup" aria-label="${esc(U.step1)}">${Object.entries(D.apps).map(([k, v]) => `<button type="button" class="dx-app${k === app ? ' on' : ''}" role="radio" aria-checked="${k === app}" data-app="${k}">${esc(v)}</button>`).join('')}</div>
      <button class="btn btn-primary btn-lg dx-go" id="dxGo" type="button">${ic('mic')}<span>${esc(U.go)}</span></button>
      <div class="dx-live" id="dxLive" hidden><p>${esc(U.listening)}</p><div class="dx-prog"><i id="dxProg"></i></div></div>
      <div class="dx-result" id="dxRes" hidden tabindex="-1" aria-live="polite">
        <h3 id="dxH">${esc(U.step3)}</h3><p id="dxWhy"></p>
        <dl class="dx-obs" id="dxObs" hidden>
          <div><dt>${esc(U.peak)}</dt><dd id="dxPeak" dir="ltr">–</dd></div><div><dt>${esc(U.speech)}</dt><dd id="dxSpeech" dir="ltr">–</dd></div>
          <div><dt>${esc(U.noise)}</dt><dd id="dxNoise" dir="ltr">–</dd></div><div><dt>${esc(U.clip)}</dt><dd id="dxClip" dir="ltr">–</dd></div>
        </dl>
        <p class="dx-units muted" id="dxUnits" hidden>${esc(U.units)}</p>
        <h4>${esc(U.next)}</h4><ol class="dx-next" id="dxNext"></ol>
        <p class="dx-limits muted" id="dxLimits"></p>
        <div class="row-actions"><button class="btn" id="dxPlay" type="button">${esc(U.play)}</button><button class="btn btn-primary" id="dxRetest" type="button">${esc(U.retest)}</button><button class="btn btn-ghost" id="dxOther" type="button">${esc(U.other)}</button></div>
        <p class="muted dx-verify">${esc(U.verify)}</p>
      </div>
    </div>`;
};
const TODAY = new Date().toISOString().slice(0, 10);

/* ---------- icons (inline SVG, no emoji) ---------- */
const ICONS = {
  rec: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.6" fill="currentColor" stroke="none"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7"/>',
  cam: '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3z"/>',
  spk: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 6.5a8 8 0 0 1 0 11"/>',
  devices: '<rect x="2.5" y="4" width="14" height="10" rx="2"/><path d="M6.5 20h6M9.5 14v6"/><rect x="18.5" y="8" width="3.5" height="12" rx="1"/>',
  snap: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  mirror: '<path d="M12 3v18"/><path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"/>',
  flip: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20.5V16h-4.5"/>',
  grid: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9M12 3C9.5 5.6 8.2 8.6 8.2 12s1.3 6.4 3.8 9"/>',
  moon: '<path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.5 6.5 0 0 0 9.7 9.7z"/>',
  gauge: '<path d="M4.2 17.5a9 9 0 1 1 15.6 0"/><path d="M12 13.5l4-5"/><circle cx="12" cy="14" r="1.6" fill="currentColor" stroke="none"/>',
  badge: '<path d="M12 2.8l2.4 1.7 2.9-.1.9 2.8 2.4 1.7-.9 2.8.9 2.8-2.4 1.7-.9 2.8-2.9-.1L12 21.2l-2.4-1.7-2.9.1-.9-2.8-2.4-1.7.9-2.8-.9-2.8 2.4-1.7.9-2.8 2.9.1z"/><path d="M8.6 12.2l2.3 2.3 4.6-4.8"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
  kbd: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 9.5h.01M9 9.5h.01M12 9.5h.01M15 9.5h.01M18 9.5h.01M6 12.2h.01M9 12.2h.01M12 12.2h.01M15 12.2h.01M18 12.2h.01M8 15h8" stroke-width="2.2"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 3v6.5M6.2 9.5h11.6"/><path d="M12 5.8v1.6" stroke-width="2.6"/>',
  screen: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8.5 20.5h7M12 17v3.5"/><rect x="13.5" y="7.5" width="3" height="3" fill="currentColor" stroke="none"/>',
  pad: '<path d="M7.5 7h9a5 5 0 0 1 4.8 6.4l-1.2 4.1a2.4 2.4 0 0 1-4 1L14 16.4h-4l-2.1 2.1a2.4 2.4 0 0 1-4-1l-1.2-4.1A5 5 0 0 1 7.5 7z"/><path d="M7.5 10.2v3M6 11.7h3"/><circle cx="15.6" cy="10.6" r=".9" fill="currentColor" stroke="none"/><circle cx="17.4" cy="12.6" r=".9" fill="currentColor" stroke="none"/>',
  type: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M6.5 9.5h4M6.5 13h6.5M15.5 8.5v7"/>',
  click: '<path d="M9 9l10.5 3.6-4.4 1.6-1.6 4.4z"/><path d="M5.2 5.2l2 2M9.5 3v2.6M3 9.5h2.6M5.4 13.6l1.8-1.8M13.6 5.4l-1.8 1.8"/>',
  bolt: '<path d="M13.5 2.5L5 13.5h6l-1 8 8.5-11h-6z"/>',
  hz: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8.5 20.5h7M12 17v3.5"/><path d="M5.5 12.5l2.2-4 2.2 4 2.2-4 2.2 4 2.2-4 2 3.6"/>',
  ear: '<path d="M6.5 9a5.5 5.5 0 0 1 11 0c0 3.2-2.7 4-3.4 6.2-.6 1.9-1.6 4.3-4.3 4.3A2.8 2.8 0 0 1 7 16.8"/><path d="M9.5 9.3a2.5 2.5 0 0 1 5 0c0 1.5-1.4 1.8-1.8 3"/>',
  drop: '<path d="M12 3c3.5 4.3 6.5 7.8 6.5 11.3a6.5 6.5 0 0 1-13 0C5.5 10.8 8.5 7.3 12 3z"/><path d="M9 14.5a3 3 0 0 0 3 3"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>'
};
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const wordmark = (size) => `<span class="logo" style="width:${size}px;height:${size}px">${LOGO_SVG}</span><span>MicTest<span class="plus">+</span></span>`;

/* ---------- headline typography: no dangling short words or lone punctuation ---------- */
function tidyHeadline(h) {
  return h
    .replace(/ (&amp;|[a-zа-яё]) (?=\S)/giu, ' $1\u00a0')       // "&", "y", "e", "и" stay with the next word
    .replace(/ ([?!:;»])/g, '\u00a0$1')                          // French "fonctionnent-ils ?"
    .replace(/ ([^\s<>]{1,4})$/u, '\u00a0$1');                   // short last word never alone ("है?", "mu?")
}

/* ---------- shared blocks ---------- */
function adSlot(name, label) {
  if (!adsOn) return '';
  const slot = (AD.slots || {})[name];
  if (!slot) return ''; // Auto ads (enabled in the AdSense dashboard) still work without manual slots
  return `<aside class="ad-slot wrap" aria-label="${esc(label)}"><span class="ad-label">${esc(label)}</span>` +
    `<ins class="adsbygoogle" style="display:block" data-ad-client="${esc(AD.client)}" data-ad-slot="${esc(slot)}" data-ad-format="auto" data-full-width-responsive="true"></ins></aside>`;
}

function head({ lang, title, description, canonical, alternates, ogType = 'website', extraLd = [], og = null }) {
  const L = locales[lang] || en;
  const ogImg = og && OG_HAVE.has(og.file) ? { url: `${DOMAIN}/og/${og.file}?v=${OG_HASH[og.file]}`, alt: og.alt } : { url: `${DOMAIN}/og.png`, alt: `${BRAND}: free mic, webcam and speaker test` };
  if (og) OG_JOBS.push({ ...og, lang, dir: L.meta.dir });
  const fullTitle = !title.includes(BRAND) && title.length + BRAND.length + 3 <= (lang === "ja" ? 40 : 70) ? `${title} | ${BRAND}` : title;
  return `<!doctype html>
<html lang="${lang}" dir="${L.meta.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${abs(canonical)}">
${(alternates || []).map(([hl, u]) => `<link rel="alternate" hreflang="${hl}" href="${abs(u)}">`).join('\n')}
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#0b0b0d">
<script>try{if(localStorage.getItem('mtp-theme')==='light'){document.documentElement.dataset.theme='light';document.querySelector('meta[name=theme-color]').content='#f4f4ef'}}catch(e){}</script>
<meta name="application-name" content="${BRAND}">
<meta name="apple-mobile-web-app-title" content="${BRAND}">
<meta name="color-scheme" content="dark light">
${cfg.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(cfg.googleSiteVerification)}">` : ''}
${cfg.bingSiteVerification ? `<meta name="msvalidate.01" content="${esc(cfg.bingSiteVerification)}">` : ''}
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:url" content="${abs(canonical)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${ogImg.url}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(ogImg.alt)}">
<meta property="og:locale" content="${L.meta.ogLocale}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${ogImg.url}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-96.png" type="image/png" sizes="96x96">
<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<style>${CSS_INLINE}</style>
${adsOn ? `<link rel="preconnect" href="https://pagead2.googlesyndication.com" crossorigin>\n<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(AD.client)}" crossorigin="anonymous"></script>` : ''}
${cfg.ga4Id ? `<script>
/* Google Analytics 4. Consent Mode: no analytics/ad cookies in the EEA, UK and Switzerland
   (cookieless pings only) until a consent banner grants them. The library loads on the first interaction
   (or 8 s after load) so it never competes with the page itself. */
window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',region:['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IS','IE','IT','LV','LI','LT','LU','MT','NL','NO','PL','PT','RO','SK','SI','ES','SE','GB','CH']});
gtag('consent','default',{ad_storage:'granted',ad_user_data:'granted',ad_personalization:'granted',analytics_storage:'granted'});
gtag('js',new Date());gtag('config','${esc(cfg.ga4Id)}');
(function(){var done=0,ev=['pointerdown','keydown','scroll','touchstart'];function go(){if(done)return;done=1;ev.forEach(function(e){removeEventListener(e,go,true)});var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id=${esc(cfg.ga4Id)}';document.head.appendChild(s)}ev.forEach(function(e){addEventListener(e,go,{capture:true,passive:true,once:true})});addEventListener('load',function(){setTimeout(go,8000)})})();
</script>` : ''}
${extraLd.map(jsonLd).join('\n')}
</head>`;
}

function header(lang, page, altMap) {
  const u = locales[lang].ui;
  const opts = LANGS.map((l) => `<option value="${altMap ? (altMap[l] || prefix(l)) : PAGES[page] && pageLangs(page).includes(l) ? urlFor(l, page) : prefix(l)}"${l === lang ? ' selected' : ''}>${esc(locales[l].meta.shortName || locales[l].meta.langName)}</option>`).join('');
  return `<a class="skip" href="#main">${esc(u.skip)}</a>
<header class="topbar">
  <div class="wrap topbar-inner">
    <a class="brand" href="${prefix(lang)}" aria-label="${BRAND}">
      ${wordmark(30)}
    </a>
    <nav class="nav" aria-label="Main">
      <a href="${urlFor(lang, 'mic')}"${page === 'mic' ? ' aria-current="page"' : ''}>${esc(u.navMic)}</a>
      <a href="${urlFor(lang, 'webcam')}"${page === 'webcam' ? ' aria-current="page"' : ''}>${esc(u.navCam)}</a>
      <a href="${urlFor(lang, 'speaker')}"${page === 'speaker' ? ' aria-current="page"' : ''}>${esc(u.navSpk)}</a>
      <a href="${guidesHref(lang)}"${page === 'guides' ? ' aria-current="page"' : ''}>${esc(u.guides)}</a>
    </nav>
    <div class="top-actions">
      <label class="lang-pick"><span class="sr">${esc(u.language)}</span>
        ${ic('globe')}
        <select id="langSelect" aria-label="${esc(u.language)}">${opts}</select>
      </label>
      <button class="icon-btn" id="themeBtn" type="button" aria-label="Theme">${ic('moon')}</button>
    </div>
  </div>
</header>`;
}

function footer(lang) {
  const u = locales[lang].ui;
  const langLinks = LANGS.map((l) => `<li><a href="${prefix(l)}" hreflang="${l}" lang="${l}" dir="${locales[l].meta.dir}"${l === lang ? ' aria-current="true"' : ''}>${esc(locales[l].meta.langName)}</a></li>`).join('');
  return `<footer class="footer">
  <div class="wrap footer-inner">
    <div class="brand small">${wordmark(24)}</div>
    <p class="muted">${esc(u.footer)}</p>
    <nav class="foot-links" aria-label="Tests">
      <a href="${urlFor(lang, 'mic')}">${esc(u.navMic)}</a> · <a href="${urlFor(lang, 'webcam')}">${esc(u.navCam)}</a> · <a href="${urlFor(lang, 'speaker')}">${esc(u.navSpk)}</a> · <a href="${guidesHref(lang)}">${esc(u.guides)}</a> · <a href="/widget/">${esc(u.widget)}</a>
    </nav>
    ${VARIANTS.some((v) => pageLangs(v).includes(lang)) ? `<nav class="foot-links foot-more" aria-label="${esc(u.moreTests)}">
      ${VARIANTS.filter((v) => pageLangs(v).includes(lang)).map((v) => `<a href="${urlFor(lang, v)}">${esc(locales[lang].pages[v].card.name)}</a>`).join(' · ')}
    </nav>` : ''}
    <ul class="foot-langs">${langLinks}</ul>
    <p class="muted"><a href="/privacy/">${esc(u.privacy)}</a> · <a href="/about/">${esc(u.about)}</a> · <a href="mailto:${esc(cfg.contactEmail)}">${esc(u.contact)}</a> · © <span id="year">${new Date().getFullYear()}</span> ${DOMAIN.replace(/^https?:\/\//, '')}</p>
  </div>
</footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>`;
}

/* ---------- tool sections ---------- */
const micTool = (u, headTag) => `
<section class="wrap tool" id="mic" aria-labelledby="micTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="micTitle" class="tool-title"><span class="ico">${ic('mic')}</span> ${esc(u.micTest)}</${headTag}>
        <p class="muted">${esc(u.micHint)}</p>
      </div>
      <div class="controls">
        <select id="micSelect" aria-label="${esc(u.mic)}"><option value="">${esc(u.defaultMic)}</option></select>
        <button class="btn btn-primary" id="micBtn" type="button">${esc(u.start)}</button>
      </div>
    </div>
    <!--DX-->
    <div class="mic-grid">
      <div class="meter-box">
        <div class="meter" aria-hidden="true"><div class="meter-fill"></div><div class="meter-peak"></div></div>
        <div class="meter-read"><span class="big" id="dbRead">-∞</span><span class="unit">dB</span></div>
        <div class="verdict" id="micVerdict">${esc(u.waiting)}</div>
      </div>
      <div class="viz">
        <div class="viz-cell viz-wave"><canvas id="waveCanvas" role="img" aria-label="${esc(u.waveform)}"></canvas><span class="viz-tag">${esc(u.waveform)}</span></div>
        <div class="viz-cell viz-spec"><canvas id="specCanvas" role="img" aria-label="${esc(u.spectrum)}"></canvas><span class="viz-tag">${esc(u.spectrum)}</span></div>
        <button class="viz-go" id="micGo" type="button"><span class="go-ico">${ic('mic')}</span><span>${esc(u.startMic)}</span></button>
      </div>
    </div>
    <div class="score" id="micScore" hidden>
      <div class="score-ring" id="scoreRing"><b id="scoreNum">–</b><small>/100</small></div>
      <div class="score-body">
        <div class="score-title">${esc(u.micScore)} <b id="scoreGrade"></b></div>
        <p class="score-tip" id="scoreTip">${esc(u.scoreWait)}</p>
        <div class="score-prog" aria-hidden="true"><i id="scoreProg"></i></div>
        <div class="score-stats"><span>${esc(u.noiseFloor)} <b id="sNoise" dir="ltr">–</b></span><span>${esc(u.voiceLevel)} <b id="sVoice" dir="ltr">–</b></span></div>
      </div>
    </div>
    <div class="row-actions">
      <button class="btn" id="recBtn" type="button" disabled><span class="rec-dot"></span> <span>${esc(u.record)}</span></button>
      <button class="btn" id="echoBtn" type="button" disabled>${esc(u.echoOn)}</button>
      <audio id="recAudio" controls hidden></audio>
      <a class="btn btn-ghost" id="recDl" hidden href="#mic">${esc(u.download)}</a>
    </div>
    <dl class="specs">
      <div><dt>${esc(u.device)}</dt><dd id="mDev">–</dd></div>
      <div><dt>${esc(u.sampleRate)}</dt><dd id="mRate">–</dd></div>
      <div><dt>${esc(u.channels)}</dt><dd id="mCh">–</dd></div>
      <div><dt>${esc(u.peakFreq)}</dt><dd id="mFreq">–</dd></div>
      <div><dt>${esc(u.echoCancel)}</dt><dd id="mEc">–</dd></div>
      <div><dt>${esc(u.noiseSup)}</dt><dd id="mNs">–</dd></div>
    </dl>
  </div>
</section>`;

const camTool = (u, headTag) => `
<section class="wrap tool" id="cam" aria-labelledby="camTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="camTitle" class="tool-title"><span class="ico">${ic('cam')}</span> ${esc(u.camTest)}</${headTag}>
        <p class="muted">${esc(u.camHint)}</p>
      </div>
      <div class="controls">
        <select id="camSelect" aria-label="${esc(u.cam)}"><option value="">${esc(u.defaultCam)}</option></select>
        <select id="resSelect" aria-label="${esc(u.resolution)}">
          <option value="auto">${esc(u.autoRes)}</option>
          <option value="640x480">480p</option>
          <option value="1280x720">720p HD</option>
          <option value="1920x1080">1080p FHD</option>
          <option value="3840x2160">4K</option>
        </select>
        <button class="btn btn-primary" id="camBtn" type="button">${esc(u.start)}</button>
      </div>
    </div>
    <div class="video-wrap" id="videoWrap">
      <video id="video" playsinline muted></video>
      <canvas id="gridOverlay" class="grid-overlay" hidden></canvas>
      <button class="video-empty" id="videoEmpty" type="button"><span class="go-ico">${ic('cam')}</span><b>${esc(u.startCam)}</b><small>${esc(u.camOff)}</small></button>
      <div class="video-badges" id="videoBadges" hidden><span class="badge" id="bRes">–</span><span class="badge" id="bFps">– fps</span></div>
      <div class="flash" id="flash"></div>
    </div>
    <div class="row-actions">
      <button class="btn" id="snapBtn" type="button" disabled>${ic('snap')}<span>${esc(u.snap)}</span></button>
      <button class="btn" id="mirrorBtn" type="button" disabled>${ic('mirror')}<span>${esc(u.mirror)}</span></button>
      <button class="btn" id="flipBtn" type="button" disabled>${ic('flip')}<span>${esc(u.flip)}</span></button>
      <button class="btn" id="gridBtn" type="button" disabled>${ic('grid')}<span>${esc(u.grid)}</span></button>
      <button class="btn" id="fsBtn" type="button" disabled>${ic('fullscreen')}<span>${esc(u.fullscreen)}</span></button>
      <button class="btn" id="vrecBtn" type="button" disabled><span class="rec-dot"></span> <span>${esc(u.recVideo)}</span></button>
    </div>
    <div class="shots" id="shots"></div>
    <video id="clipVideo" class="clip" controls playsinline hidden></video>
    <dl class="specs">
      <div><dt>${esc(u.device)}</dt><dd id="cDev">–</dd></div>
      <div><dt>${esc(u.resolution)}</dt><dd id="cRes">–</dd></div>
      <div><dt>${esc(u.fps)}</dt><dd id="cFps">–</dd></div>
      <div><dt>${esc(u.aspect)}</dt><dd id="cAsp">–</dd></div>
      <div><dt>${esc(u.megapixels)}</dt><dd id="cMp">–</dd></div>
      <div><dt>${esc(u.brightness)}</dt><dd id="cBri">–</dd></div>
      <div id="cMaxWrap" hidden><dt>${esc(u.maxRes)}</dt><dd id="cMax">–</dd></div>
    </dl>
  </div>
</section>`;

const spkTool = (u, headTag) => `
<section class="wrap tool" id="speaker" aria-labelledby="spkTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="spkTitle" class="tool-title"><span class="ico">${ic('spk')}</span> ${esc(u.spkTest)}</${headTag}>
        <p class="muted">${esc(u.spkHint)}</p>
      </div>
    </div>
    <div class="spk-grid">
      <button class="spk-btn" data-pan="-1" type="button"><span class="spk-ico">L</span><span>${esc(u.left)}</span></button>
      <button class="spk-btn" data-pan="0" type="button"><span class="spk-ico">L R</span><span>${esc(u.both)}</span></button>
      <button class="spk-btn" data-pan="1" type="button"><span class="spk-ico">R</span><span>${esc(u.right)}</span></button>
    </div>
    <div class="freq-row">
      <label for="freqRange">${esc(u.toneFreq)}: <b id="freqVal">440 Hz</b></label>
      <input type="range" id="freqRange" min="50" max="15000" step="10" value="440">
      <button class="btn" id="sweepBtn" type="button">${esc(u.sweep)}</button>
    </div>
    <div class="row-actions">
      <span class="muted spk-ask">${esc(u.spkAsk)}</span>
      <button class="btn btn-ok" id="spkYes" type="button">${esc(u.yes)}</button>
      <button class="btn btn-bad" id="spkNo" type="button">${esc(u.no)}</button>
    </div>
  </div>
</section>`;

const recTool = (u, headTag) => `
<section class="wrap tool" id="recorder" aria-labelledby="recTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="recTitle" class="tool-title"><span class="ico">${ic('rec')}</span> ${esc(u.recTool)}</${headTag}>
        <p class="muted">${esc(u.recHint)}</p>
      </div>
      <div class="controls">
        <select id="recMic" aria-label="${esc(u.mic)}"><option value="">${esc(u.defaultMic)}</option></select>
      </div>
    </div>
    <div class="rec-panel">
      <button class="rec-big" id="recToggle" type="button"><span class="rec-dot"></span><span>${esc(u.recStart)}</span></button>
      <div class="rec-time" id="recTime">00:00</div>
      <div class="rec-meter" aria-hidden="true"><div class="rec-fill" id="recFill"></div></div>
    </div>
    <ul class="rec-list" id="recList"><li class="rec-empty muted">${esc(u.recEmpty)}</li></ul>
  </div>
</section>`;

const dbRefs = [[30, 'refWhisper'], [60, 'refTalk'], [80, 'refTraffic'], [105, 'refConcert']];
const dbTool = (u, headTag) => `
<section class="wrap tool" id="dbm" aria-labelledby="dbTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="dbTitle" class="tool-title"><span class="ico">${ic('gauge')}</span> ${esc(u.dbTool)}</${headTag}>
        <p class="muted">${esc(u.dbHint)}</p>
      </div>
      <div class="controls">
        <select id="dbMic" aria-label="${esc(u.mic)}"><option value="">${esc(u.defaultMic)}</option></select>
        <button class="btn btn-primary" id="dbBtn" type="button">${esc(u.start)}</button>
      </div>
    </div>
    <div class="db-top">
      <div class="db-read" aria-live="off">
        <div class="db-num"><span id="dbBig">--</span><small>dB</small></div>
        <div class="db-level" id="dbLevel">${esc(u.waiting)}</div>
      </div>
      <dl class="db-stats">
        <div><dt>${esc(u.dbMin)}</dt><dd id="dbMin">–</dd></div>
        <div><dt>${esc(u.dbAvg)}</dt><dd id="dbAvg">–</dd></div>
        <div><dt>${esc(u.dbMax)}</dt><dd id="dbMax">–</dd></div>
      </dl>
    </div>
    <div class="db-scale" aria-hidden="true">
      <div class="db-bar"><i id="dbMark"></i></div>
      <div class="db-refs">${dbRefs.map(([v, k]) => `<span style="left:${v - 20}%"><b>${v}</b>${esc(u[k])}</span>`).join('')}</div>
    </div>
    <div class="viz db-viz">
      <div class="viz-cell"><canvas id="dbChart" role="img" aria-label="${esc(u.dbHistory)}"></canvas><span class="viz-tag">${esc(u.dbHistory)}</span></div>
      <button class="viz-go" id="dbGo" type="button"><span class="go-ico">${ic('gauge')}</span><span>${esc(u.startDb)}</span></button>
    </div>
    <div class="row-actions db-actions">
      <button class="btn" id="dbReset" type="button">${esc(u.dbReset)}</button>
      <label class="db-cal" for="dbCal">${esc(u.dbCal)} <b id="dbCalVal" dir="ltr">0 dB</b></label>
      <input type="range" id="dbCal" min="-20" max="20" step="1" value="0">
    </div>
    <p class="muted db-note">${esc(u.dbNote)}</p>
  </div>
</section>`;


/* ---------- keyboard tester ---------- */
// [code, label, x, y, w, h] in key units (1u = one letter key); main block 15u, nav at 15.5u, numpad at 19u
const KB = (() => {
  const k = []; const row = (y, x0, list) => { let x = x0; for (const it of list) { if (typeof it === 'number') { x += it; continue; } const [c, l, w = 1, h = 1] = it; k.push([c, l, x, y, w, h]); x += w; } };
  const ch = (s) => [...s];
  row(0, 0, [['Escape', 'Esc'], 1, ...['F1', 'F2', 'F3', 'F4'].map((f) => [f, f]), 0.5, ...['F5', 'F6', 'F7', 'F8'].map((f) => [f, f]), 0.5, ...['F9', 'F10', 'F11', 'F12'].map((f) => [f, f])]);
  row(0, 15.5, [['PrintScreen', 'PrtSc'], ['ScrollLock', 'ScrLk'], ['Pause', 'Pause']]);
  row(1.25, 0, [['Backquote', '`'], ...ch('1234567890').map((d) => ['Digit' + d, d]), ['Minus', '-'], ['Equal', '='], ['Backspace', 'Backspace', 2]]);
  row(1.25, 15.5, [['Insert', 'Ins'], ['Home', 'Home'], ['PageUp', 'PgUp']]);
  row(1.25, 19, [['NumLock', 'Num'], ['NumpadDivide', '/'], ['NumpadMultiply', '*'], ['NumpadSubtract', '-']]);
  row(2.25, 0, [['Tab', 'Tab', 1.5], ...ch('QWERTYUIOP').map((c) => ['Key' + c, c]), ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\', 1.5]]);
  row(2.25, 15.5, [['Delete', 'Del'], ['End', 'End'], ['PageDown', 'PgDn']]);
  row(2.25, 19, [['Numpad7', '7'], ['Numpad8', '8'], ['Numpad9', '9'], ['NumpadAdd', '+', 1, 2]]);
  row(3.25, 0, [['CapsLock', 'Caps Lock', 1.75], ...ch('ASDFGHJKL').map((c) => ['Key' + c, c]), ['Semicolon', ';'], ['Quote', "'"], ['Enter', 'Enter', 2.25]]);
  row(3.25, 19, [['Numpad4', '4'], ['Numpad5', '5'], ['Numpad6', '6']]);
  row(4.25, 0, [['ShiftLeft', 'Shift', 2.25], ...ch('ZXCVBNM').map((c) => ['Key' + c, c]), ['Comma', ','], ['Period', '.'], ['Slash', '/'], ['ShiftRight', 'Shift', 2.75]]);
  row(4.25, 16.5, [['ArrowUp', '↑']]);
  row(4.25, 19, [['Numpad1', '1'], ['Numpad2', '2'], ['Numpad3', '3'], ['NumpadEnter', 'Enter', 1, 2]]);
  row(5.25, 0, [['ControlLeft', 'Ctrl', 1.25], ['MetaLeft', 'Win', 1.25], ['AltLeft', 'Alt', 1.25], ['Space', '', 6.25], ['AltRight', 'Alt', 1.25], ['MetaRight', 'Win', 1.25], ['ContextMenu', 'Menu', 1.25], ['ControlRight', 'Ctrl', 1.25]]);
  row(5.25, 15.5, [['ArrowLeft', '←'], ['ArrowDown', '↓'], ['ArrowRight', '→']]);
  row(5.25, 19, [['Numpad0', '0', 2], ['NumpadDecimal', '.']]);
  return k;
})();
const kbBoard = () => KB.map(([c, l, x, y, w, h]) => {
  const q = (n) => Math.round(n * 4); const r = Math.round(y * 4);
  const cls = 'k' + (l.length > 1 && !/^F\d+$/.test(l) && !/^[←↑↓→]$/.test(l) ? ' k-mod' : '') + (c.startsWith('Numpad') || c === 'NumLock' ? ' k-num' : '');
  return `<span class="${cls}" data-code="${c}" style="grid-area:${r + 1}/${q(x) + 1}/span ${q(h)}/span ${q(w)}">${esc(l)}</span>`;
}).join('');
const kbTool = (u, headTag) => `
<section class="wrap tool" id="kbd" aria-labelledby="kbTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="kbTitle" class="tool-title"><span class="ico">${ic('kbd')}</span> ${esc(u.kbTool)}</${headTag}>
        <p class="muted">${esc(u.kbHint)}</p>
      </div>
      <div class="controls"><button class="btn" id="kbReset" type="button">${esc(u.dbReset)}</button></div>
    </div>
    <p class="alert kb-mobile" id="kbMobile" hidden>${esc(u.kbMobile)}</p>
    <dl class="stat-row">
      <div><dt>${esc(u.kbTested)}</dt><dd id="kbCount">0</dd></div>
      <div class="stat-wide"><dt>${esc(u.kbLast)}</dt><dd><span id="kbLast">–</span><small id="kbCode" dir="ltr"></small></dd></div>
      <div><dt>${esc(u.kbHeld)}</dt><dd id="kbHeld">0</dd></div>
      <div><dt>${esc(u.kbMaxHeld)}</dt><dd id="kbMax">0</dd></div>
      <div><dt>${esc(u.kbChatter)}</dt><dd id="kbChat">0</dd></div>
    </dl>
    <div class="kb-scroll" id="kbFocus" tabindex="0" aria-label="${esc(u.kbTool)}">
      <div class="kb-sizer"><div class="kb-board" id="kbBoard" dir="ltr">${kbBoard()}</div></div>
      <div class="kb-ready" id="kbReady"><span>${esc(u.kbReady)}</span></div>
    </div>
    <div class="kb-trail" id="kbTrail" dir="ltr" aria-hidden="true"></div>
    <p class="tip-line" id="kbTip" hidden>${esc(u.kbChatterTip)}</p>
    <p class="muted tool-note">${esc(u.kbNote)}</p>
  </div>
</section>`;

/* ---------- mouse tester ---------- */
const mouseSvg = `<svg class="ms-svg" viewBox="0 0 160 240" aria-hidden="true">
  <path class="ms-part" id="msP0" d="M78 8C40 10 18 36 16 78v20h62z"/>
  <path class="ms-part" id="msP2" d="M82 8c38 2 60 28 62 70v20H82z"/>
  <path class="ms-body" d="M16 102h128v50c0 48-28 80-64 80s-64-32-64-80z"/>
  <rect class="ms-part" id="msP1" x="72" y="34" width="16" height="40" rx="8"/>
  <path class="ms-part ms-arrow" id="msWU" d="M80 14l9 11H71z"/>
  <path class="ms-part ms-arrow" id="msWD" d="M80 94l9-11H71z"/>
  <rect class="ms-part" id="msP4" x="6" y="112" width="10" height="26" rx="4"/>
  <rect class="ms-part" id="msP3" x="6" y="142" width="10" height="26" rx="4"/>
</svg>`;
const msTool = (u, headTag) => `
<section class="wrap tool" id="mouse" aria-labelledby="msTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="msTitle" class="tool-title"><span class="ico">${ic('mouse')}</span> ${esc(u.msTool)}</${headTag}>
        <p class="muted">${esc(u.msHint)}</p>
      </div>
      <div class="controls"><button class="btn" id="msReset" type="button">${esc(u.dbReset)}</button></div>
    </div>
    <div class="ms-wrap">
      <div class="ms-area" id="msArea" role="application" aria-label="${esc(u.msArea)}">
        ${mouseSvg}
        <span class="ms-cta">${esc(u.msArea)}</span>
        <span class="ms-ripple-host" id="msRip"></span>
      </div>
      <dl class="ms-stats">
        ${[['0', u.msLeft], ['1', u.msMiddle], ['2', u.msRight], ['3', u.msBack], ['4', u.msForward]].map(([b, n]) => `<div id="msS${b}"><dt>${esc(n)}</dt><dd id="msC${b}">0</dd></div>`).join('')}
        <div id="msSU"><dt>${esc(u.msWheelUp)}</dt><dd id="msCU">0</dd></div>
        <div id="msSD"><dt>${esc(u.msWheelDown)}</dt><dd id="msCD">0</dd></div>
        <div id="msSG" class="ms-ghost"><dt>${esc(u.msGhost)}</dt><dd id="msCG">0</dd></div>
        <div class="stat-wide"><dt>${esc(u.msCps)}</dt><dd><span id="msCps">0</span><small>${esc(u.dbMax)} <b id="msCpsMax">0</b></small></dd></div>
        <div class="stat-wide"><dt>${esc(u.msPoll)}</dt><dd><span id="msHz">–</span><small><bdi>Hz</bdi> · ${esc(u.dbMax)} <b id="msHzMax">–</b></small></dd></div>
      </dl>
    </div>
    <p class="tip-line" id="msTip" hidden>${esc(u.msGhostTip)}</p>
    <p class="muted tool-note">${esc(u.msPollHint)}</p>
  </div>
</section>`;

/* ---------- dead pixel test ---------- */
const PX_COLORS = [['#000000', 'colBlack'], ['#ffffff', 'colWhite'], ['#ff0000', 'colRed'], ['#00ff00', 'colGreen'], ['#0000ff', 'colBlue'], ['#808080', 'colGray']];
const pxTool = (u, headTag) => `
<section class="wrap tool" id="pixel" aria-labelledby="pxTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="pxTitle" class="tool-title"><span class="ico">${ic('screen')}</span> ${esc(u.pxTool)}</${headTag}>
        <p class="muted">${esc(u.pxHint)}</p>
      </div>
      <div class="controls"><button class="btn btn-primary" id="pxStart" type="button">${ic('fullscreen')}<span>${esc(u.startPx)}</span></button></div>
    </div>
    <div class="px-swatches">
      ${PX_COLORS.map(([c, k], i) => `<button class="px-sw" type="button" data-i="${i}" style="--c:${c}"><i></i><span>${esc(u[k])}</span></button>`).join('')}
    </div>
    <dl class="specs px-specs">
      <div><dt>${esc(u.scrRes)}</dt><dd id="pxRes" dir="ltr">–</dd></div>
      <div><dt>${esc(u.scrView)}</dt><dd id="pxView" dir="ltr">–</dd></div>
      <div><dt>${esc(u.scrDpr)}</dt><dd id="pxDpr" dir="ltr">–</dd></div>
      <div><dt>${esc(u.scrHz)}</dt><dd id="pxHz" dir="ltr">–</dd></div>
      <div><dt>${esc(u.scrDepth)}</dt><dd id="pxDepth" dir="ltr">–</dd></div>
    </dl>
    <div class="px-fix">
      <div>
        <h3>${esc(u.pxFixer)}</h3>
        <p class="muted">${esc(u.pxFixerHint)}</p>
        <p class="px-warn">${esc(u.pxWarn)}</p>
      </div>
      <button class="btn" id="pxFixBtn" type="button">${esc(u.startFixer)}</button>
    </div>
  </div>
  <div class="px-screen" id="pxScreen" hidden><p class="px-help" id="pxHelp">${esc(u.pxHelp)}</p></div>
  <div class="px-fixer" id="pxFixer" hidden><canvas id="pxFixCv" width="64" height="64"></canvas><button type="button" id="pxFixClose" aria-label="${esc(u.stop)}">×</button></div>
</section>`;

/* ---------- controller (gamepad) tester ---------- */
const GP_BTNS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'];
const gpTool = (u, headTag) => `
<section class="wrap tool" id="gpad" aria-labelledby="gpTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="gpTitle" class="tool-title"><span class="ico">${ic('pad')}</span> ${esc(u.gpTool)}</${headTag}>
        <p class="muted">${esc(u.gpHint)}</p>
      </div>
      <div class="controls"><button class="btn" id="gpVib" type="button" disabled>${esc(u.gpVibrate)}</button><button class="btn" id="gpReset" type="button">${esc(u.dbReset)}</button></div>
    </div>
    <div class="gp-wait" id="gpWait"><span class="gp-wait-ico">${ic('pad')}</span><b>${esc(u.gpWaiting)}</b></div>
    <div class="gp-live" id="gpLive" hidden>
      <p class="gp-name"><span>${esc(u.gpName)}:</span> <b id="gpName" dir="ltr"></b></p>
      <dl class="stat-row gp-stats">
        <div><dt>${esc(u.gpButtons)}</dt><dd><span id="gpCount">0</span><small>/ <b>${GP_BTNS.length}</b></small></dd></div>
        <div><dt>${esc(u.gpLeft)}</dt><dd><span id="gpLv" dir="ltr">0%</span></dd></div>
        <div><dt>${esc(u.gpRight)}</dt><dd><span id="gpRv" dir="ltr">0%</span></dd></div>
        <div class="stat-wide" id="gpDriftBox"><dt>${esc(u.gpDrift)}</dt><dd><span id="gpDrift">${esc(u.gpDriftNone)}</span></dd></div>
      </dl>
      <div class="gp-board" dir="ltr">
        <div class="gp-sticks">
          <div class="gp-stick" id="gpS0"><i></i><b></b></div>
          <div class="gp-stick" id="gpS1"><i></i><b></b></div>
        </div>
        <div class="gp-trig"><span>LT</span><div class="gp-bar"><i id="gpT6"></i></div><span>RT</span><div class="gp-bar"><i id="gpT7"></i></div></div>
        <div class="gp-btns">${GP_BTNS.map((b, i) => `<span class="gp-b" id="gpB${i}">${b}</span>`).join('')}</div>
      </div>
    </div>
    <p class="tip-line" id="gpTip" hidden>${esc(u.gpDriftTip)}</p>
    <p class="muted tool-note">${esc(u.gpNote)}</p>
  </div>
</section>`;

/* ---------- typing speed test ---------- */
const tyTool = (u, headTag) => `
<section class="wrap tool" id="typing" aria-labelledby="tyTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="tyTitle" class="tool-title"><span class="ico">${ic('type')}</span> ${esc(u.tyTool)}</${headTag}>
        <p class="muted">${esc(u.tyHint)}</p>
      </div>
      <div class="controls"><div class="seg" role="group" aria-label="${esc(u.tyTime)}">${[15, 30, 60].map((s) => `<button class="seg-b${s === 60 ? ' on' : ''}" type="button" data-s="${s}" aria-pressed="${s === 60}">${s} ${esc(u.unitSec)}</button>`).join('')}</div><button class="btn" id="tyRestart" type="button">${esc(u.tyRestart)}</button></div>
    </div>
    <dl class="stat-row ty-stats">
      <div><dt>${esc(u.tyTime)}</dt><dd><span id="tyTime">60</span></dd></div>
      <div><dt>${esc(u.tyWpm)}</dt><dd><span id="tyWpm">0</span></dd></div>
      <div><dt>${esc(u.tyAcc)}</dt><dd><span id="tyAcc" dir="ltr">–</span></dd></div>
      <div><dt>${esc(u.tyWrong)}</dt><dd><span id="tyWrong">0</span></dd></div>
      <div><dt>${esc(u.tyBest)}</dt><dd><span id="tyBest">–</span><small>${esc(u.tyWpm)}</small></dd></div>
    </dl>
    <div class="ty-box" id="tyBox"><div class="ty-words" id="tyWords"></div></div>
    <input class="ty-input" id="tyIn" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next" aria-label="${esc(u.tyInput)}" placeholder="${esc(u.tyInput)}">
    <p class="ty-result" id="tyResult" aria-live="polite" hidden></p>
    <p class="muted tool-note">${esc(u.tyNote)}</p>
  </div>
</section>`;

/* ---------- click speed (CPS) test ---------- */
const cpsTool = (u, headTag) => `
<section class="wrap tool" id="cpst" aria-labelledby="cpsTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="cpsTitle" class="tool-title"><span class="ico">${ic('click')}</span> ${esc(u.cpsTool)}</${headTag}>
        <p class="muted">${esc(u.cpsHint)}</p>
      </div>
      <div class="controls"><div class="seg" role="group" aria-label="${esc(u.tyTime)}">${[1, 5, 10, 30, 60].map((s) => `<button class="seg-b${s === 5 ? ' on' : ''}" type="button" data-s="${s}" aria-pressed="${s === 5}">${s} ${esc(u.unitSec)}</button>`).join('')}</div></div>
    </div>
    <dl class="stat-row cps-stats">
      <div><dt>${esc(u.tyTime)}</dt><dd><span id="cpsTime" dir="ltr">5.0</span></dd></div>
      <div><dt>${esc(u.cpsClicks)}</dt><dd><span id="cpsN">0</span></dd></div>
      <div><dt>${esc(u.cpsCps)}</dt><dd><span id="cpsV">0</span></dd></div>
      <div class="stat-wide"><dt>${esc(u.tyBest)}</dt><dd><span id="cpsBest">–</span><small>${esc(u.cpsCps)}</small></dd></div>
    </dl>
    <button class="cps-area" id="cpsArea" type="button"><span id="cpsMsg">${esc(u.cpsArea)}</span><span class="ms-ripple-host" id="cpsRip"></span></button>
    <p class="ty-result" id="cpsResult" aria-live="polite" hidden></p>
    <p class="muted tool-note">${esc(u.cpsNote)}</p>
  </div>
</section>`;

/* ---------- reaction time test ---------- */
const rtTool = (u, headTag) => `
<section class="wrap tool" id="react" aria-labelledby="rtTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="rtTitle" class="tool-title"><span class="ico">${ic('bolt')}</span> ${esc(u.rtTool)}</${headTag}>
        <p class="muted">${esc(u.rtHint)}</p>
      </div>
      <div class="controls"><button class="btn" id="rtReset" type="button">${esc(u.dbReset)}</button></div>
    </div>
    <dl class="stat-row rt-stats">
      <div><dt>${esc(u.rtTries)}</dt><dd><span id="rtN">0</span><small>/ <b>5</b></small></dd></div>
      <div><dt>${esc(u.rtAvg)}</dt><dd><span id="rtAvg">–</span><small>${esc(u.rtMs)}</small></dd></div>
      <div><dt>${esc(u.rtBest)}</dt><dd><span id="rtBest">–</span><small>${esc(u.rtMs)}</small></dd></div>
      <div class="stat-wide"><dt>${esc(u.tyBest)} (${esc(u.rtAvg)})</dt><dd><span id="rtRecord">–</span><small>${esc(u.rtMs)}</small></dd></div>
    </dl>
    <button class="rt-area" id="rtArea" type="button" data-state="idle"><b id="rtMsg">${esc(u.rtStart)}</b></button>
    <ol class="rt-list" id="rtList" dir="ltr"></ol>
    <p class="muted tool-note">${esc(u.rtNote)}</p>
  </div>
</section>`;

/* ---------- refresh rate test ---------- */
const hzTool = (u, headTag) => `
<section class="wrap tool" id="hzt" aria-labelledby="hzTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="hzTitle" class="tool-title"><span class="ico">${ic('hz')}</span> ${esc(u.hzTool)}</${headTag}>
        <p class="muted">${esc(u.hzHint)}</p>
      </div>
    </div>
    <div class="hz-top">
      <div class="hz-big"><span id="hzVal">–</span><small>Hz</small></div>
      <dl class="hz-specs">
        <div><dt>${esc(u.hzFrame)}</dt><dd id="hzFrame" dir="ltr">–</dd></div>
        <div><dt>${esc(u.hzDropped)}</dt><dd id="hzDrop">0</dd></div>
        <div><dt>${esc(u.scrRes)}</dt><dd id="hzRes" dir="ltr">–</dd></div>
      </dl>
    </div>
    <h3 class="hz-h">${esc(u.hzMotion)}</h3>
    <div class="hz-lanes" dir="ltr">
      <div class="hz-lane"><span class="hz-lab"><b id="hzLab0">${esc(u.hzYour)}</b></span><canvas id="hzC0"></canvas></div>
      <div class="hz-lane"><span class="hz-lab"><b>60 fps</b></span><canvas id="hzC1"></canvas></div>
      <div class="hz-lane"><span class="hz-lab"><b>30 fps</b></span><canvas id="hzC2"></canvas></div>
    </div>
    <p class="tip-line" id="hzTip" hidden></p>
    <p class="muted tool-note">${esc(u.hzNote)}</p>
  </div>
</section>`;

/* ---------- hearing test ---------- */
const HR_TONES = [8000, 10000, 12000, 14000, 15000, 16000, 17000, 17400, 18000, 19000, 20000];
const hrTool = (u, headTag) => `
<section class="wrap tool" id="hearing" aria-labelledby="hrTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="hrTitle" class="tool-title"><span class="ico">${ic('ear')}</span> ${esc(u.hrTool)}</${headTag}>
        <p class="muted">${esc(u.hrHint)}</p>
      </div>
      <div class="controls"><div class="seg" role="group" aria-label="${esc(u.hrEar)}">${[['-1', u.hrLeft], ['0', u.hrBoth], ['1', u.hrRight]].map(([p, n]) => `<button class="seg-b${p === '0' ? ' on' : ''}" type="button" data-pan="${p}" aria-pressed="${p === '0'}">${esc(n)}</button>`).join('')}</div></div>
    </div>
    <p class="tip-line hr-warn">${esc(u.hrWarn)}</p>
    <div class="hr-main">
      <div class="hr-read"><span class="hr-lab">${esc(u.hrFreq)}</span><span class="hr-f" dir="ltr"><b id="hrF">–</b> <small>Hz</small></span><div class="hr-bar"><i id="hrBar"></i></div></div>
      <div class="hr-ctl">
        <button class="btn btn-primary btn-lg" id="hrGo" type="button" data-on="${esc(u.hrStop)}" data-off="${esc(u.hrStart)}">${esc(u.hrStart)}</button>
        <label class="hr-vol"><span>${esc(u.hrVolume)}</span><input type="range" id="hrVol" min="0.01" max="0.6" step="0.01" value="0.12"></label>
      </div>
    </div>
    <div class="hr-res" id="hrRes" hidden><span>${esc(u.hrHighest)}</span><b id="hrMax" dir="ltr">–</b><p id="hrAge"></p></div>
    <h3 class="hz-h">${esc(u.hrTones)}</h3>
    <div class="hr-tones" dir="ltr">${HR_TONES.map((f) => `<button class="hr-t" type="button" data-f="${f}">${f >= 1000 ? (f / 1000) + ' kHz' : f + ' Hz'}</button>`).join('')}</div>
    <p class="muted tool-note">${esc(u.hrNote)}</p>
  </div>
</section>`;

/* ---------- water eject ---------- */
const weTool = (u, headTag) => `
<section class="wrap tool" id="water" aria-labelledby="weTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <${headTag} id="weTitle" class="tool-title"><span class="ico">${ic('drop')}</span> ${esc(u.weTool)}</${headTag}>
        <p class="muted">${esc(u.weHint)}</p>
      </div>
      <div class="controls"><div class="seg" role="group" aria-label="${esc(u.weMode)}"><button class="seg-b on" type="button" data-m="tone" aria-pressed="true">${esc(u.weTone)}</button><button class="seg-b" type="button" data-m="sweep" aria-pressed="false">${esc(u.weSweep)}</button></div></div>
    </div>
    <div class="we-main">
      <button class="we-btn" id="weGo" type="button" data-on="${esc(u.weStop)}" data-off="${esc(u.weStart)}" style="--p:0">
        <span class="we-ring"></span><span class="we-ico">${ic('drop')}</span><b id="weLab">${esc(u.weStart)}</b><small id="weLeft" dir="ltr"></small>
      </button>
      <ol class="we-steps"><li>${esc(u.we1)}</li><li>${esc(u.we2)}</li><li>${esc(u.we3)}</li></ol>
    </div>
    <p class="muted tool-note">${esc(u.weNote)}</p>
  </div>
</section>`;

const devicesTool = (u) => `
<section class="wrap tool" id="devices" aria-labelledby="devTitle">
  <div class="card">
    <div class="card-head">
      <div>
        <h2 id="devTitle" class="tool-title"><span class="ico">${ic('devices')}</span> ${esc(u.devTitle)}</h2>
        <p class="muted">${esc(u.devHint)}</p>
      </div>
      <div class="controls"><button class="btn" id="refreshDev" type="button">${esc(u.refresh)}</button></div>
    </div>
    <ul class="dev-list" id="devList"></ul>
    <dl class="specs">
      <div><dt>${esc(u.browser)}</dt><dd id="iBrowser">–</dd></div>
      <div><dt>${esc(u.os)}</dt><dd id="iOs">–</dd></div>
      <div><dt>${esc(u.secure)}</dt><dd id="iSecure">–</dd></div>
      <div><dt>${esc(u.permMic)}</dt><dd id="iPermMic">–</dd></div>
      <div><dt>${esc(u.permCam)}</dt><dd id="iPermCam">–</dd></div>
    </dl>
  </div>
</section>`;

const resultsCard = (u, home) => `
<section class="wrap tool" id="results" aria-labelledby="resTitle">
  <div class="card results">
    <div class="card-head">
      <div>
        <h2 id="resTitle" class="tool-title"><span class="ico">${ic('badge')}</span> ${esc(u.yourResults)}</h2>
        <p class="muted" id="resHint">${esc(u.resultsHint)}</p>
      </div>
      <div class="controls">
        <button class="btn" id="resImg" type="button" disabled>${ic('snap')}<span>${esc(u.saveImage)}</span></button>
        <button class="btn" id="resCopy" type="button" disabled>${ic('copy')}<span>${esc(u.copyResults)}</span></button>
        <button class="btn btn-primary" id="resShare" type="button" disabled>${ic('share')}<span>${esc(u.share)}</span></button>
      </div>
    </div>
    <div class="res-grid" id="resGrid"></div>
    ${home ? `<p class="muted tool-note">${esc(u.netNote)}</p>` : ''}
  </div>
</section>`;

function article(sections, u) {
  return sections.map((s, i) => {
    let h = `<section class="art-sec"><h2>${esc(s.h)}</h2>`;
    for (const p of s.p || []) h += `<p>${esc(p)}</p>`;
    if (s.ol) h += `<ol>${s.ol.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
    if (s.ul) h += `<ul>${s.ul.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    h += '</section>';
    if (i === 1) h += adSlot('inArticle', u.ad);
    return h;
  }).join('\n');
}

/* ---------- page renderer ---------- */
function renderPage(lang, page) {
  const L = locales[lang], u = L.ui, P = L.pages[page], def = PAGES[page];
  const url = urlFor(lang, page);
  const alternates = pageLangs(page).map((l) => [l, urlFor(l, page)]).concat([['x-default', urlFor('en', page)]]);
  const isHome = page === 'home';
  const toolHead = isHome ? 'h2' : 'h2';

  const ld = [{
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: isHome ? BRAND : `${stripTags(P.h1Html)} — ${BRAND}`,
    url: abs(url),
    inLanguage: lang,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Windows, macOS, Linux, ChromeOS, Android, iOS',
    browserRequirements: 'Requires a modern browser with WebRTC support',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    description: P.description
  }, {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: P.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }))
  }];
  if (isHome) {
    ld.push({ '@context': 'https://schema.org', '@type': 'WebSite', name: BRAND, alternateName: ['MicTest Plus', 'mictestplus'], url: abs(prefix(lang)), inLanguage: lang });
    ld.push({ '@context': 'https://schema.org', '@type': 'Organization', name: BRAND, url: DOMAIN + '/', logo: DOMAIN + '/icon-512.png', email: cfg.contactEmail });
  } else {
    ld.push({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: BRAND, item: abs(prefix(lang)) },
        { '@type': 'ListItem', position: 2, name: stripTags(P.h1Html), item: abs(url) }
      ]
    });
  }

  const statuses = def.tools.filter((k) => MEDIA_TOOLS.includes(k)).map((k) => {
    const id = { mic: 'stMic', cam: 'stCam', spk: 'stSpk' }[k];
    return `<div class="status" id="${id}"><span class="dot"></span><span>${esc(u[k])}<span class="colon">:</span></span> <b>${esc(u.notTested)}</b></div>`;
  }).join('');

  const cta = isHome && DX[lang]
    ? `<a class="btn btn-primary btn-lg" href="${urlFor(lang, 'mic')}#dx">${esc(DX[lang].ui.homeCta)}</a>
       <button class="btn btn-ghost btn-lg" id="heroStart" data-action="all" type="button">${esc(u.testAll)}</button>`
    : isHome
    ? `<button class="btn btn-primary btn-lg" id="heroStart" data-action="all" type="button">${esc(u.testAll)}</button>
       <a class="btn btn-ghost btn-lg" href="${urlFor(lang, 'mic')}">${esc(u.justMic)}</a>`
    : `<button class="btn btn-primary btn-lg" id="heroStart" data-action="${def.tools[0]}" type="button">${esc(u[{ mic: 'startMic', cam: 'startCam', spk: 'startSpk', rec: 'startRec', db: 'startDb', kb: 'startKb', ms: 'startMs', px: 'startPx', gp: 'startGp', ty: 'startTy', cps: 'startCps', rt: 'startRt', hz: 'startHz', hr: 'startHr', we: 'startWe' }[def.tools[0]]])}</button>`;

  const toolsRaw = def.tools.map((k) => ({ mic: micTool, cam: camTool, spk: spkTool, rec: recTool, db: dbTool, kb: kbTool, ms: msTool, px: pxTool, gp: gpTool, ty: tyTool, cps: cpsTool, rt: rtTool, hz: hzTool, hr: hrTool, we: weTool }[k](u, toolHead))).join('\n');
  const tools = toolsRaw.replace('<!--DX-->', DX[lang] && def.tools.includes('mic') && page !== 'home' ? dxBlock(lang, page) : '');

  const cardList = ['mic', 'webcam', 'speaker', ...VARIANTS].filter((p) => p !== page && pageLangs(p).includes(lang) && (!isHome || PAGES[p].variant));
  const others = !cardList.length ? '' : `
<section class="wrap others" aria-labelledby="othersTitle">
  <h2 id="othersTitle">${esc(isHome ? u.moreTests : u.otherTests)}</h2>
  <div class="other-grid">
    ${cardList.map((p) => {
      const main = { mic: [u.navMic, u.cardMicDesc, 'mic'], webcam: [u.navCam, u.cardCamDesc, 'cam'], speaker: [u.navSpk, u.cardSpkDesc, 'spk'] }[p];
      const [name, desc, icon] = main || [L.pages[p].card.name, L.pages[p].card.desc, PAGES[p].icon];
      return `<a class="other-card" href="${urlFor(lang, p)}"><span class="other-ico">${ic(icon)}</span><span><b>${esc(name)}</b><small>${esc(desc)}</small></span></a>`;
    }).join('')}
  </div>
</section>`;

  const toolKey = { mic: 'mic', webcam: 'webcam', speaker: 'speaker', home: 'any', headphone: 'speaker' }[page] ?? ({ mic: 'mic', rec: 'mic', db: 'mic', cam: 'webcam', spk: 'speaker', kb: 'keyboard', ms: 'mouse', px: 'pixel', ty: 'keyboard', cps: 'mouse', rt: 'mouse', hz: 'pixel', hr: 'speaker', we: 'speaker' }[PAGES[page].tools[0]] || null);
  const GL = GUIDES_BY_LANG[lang] ? lang : 'en'; const rel = toolKey === 'any' ? ['microphone-not-working-windows', 'webcam-not-working', 'no-sound-speakers-headphones'].map((s) => GUIDES_BY_LANG[GL].guides.find((g) => g.slug === s)).filter(Boolean) : GUIDES_BY_LANG[GL].guides.filter((g) => g.tool === toolKey).slice(0, 3);
  const related = rel.length ? `
<section class="wrap others" aria-labelledby="guidesTitle">
  <h2 id="guidesTitle">${esc(u.guides)}</h2>
  <div class="other-grid">${rel.map((g) => `<a class="other-card" href="${guideUrl(GL, g.slug)}" hreflang="${GL}"><span class="other-ico">${ic(GTOOL[g.tool].icon)}</span><span lang="${GL}" dir="${locales[GL].meta.dir}"><b>${esc(g.h1)}</b><small>${esc(g.description.split('. ')[0].replace(/\.+$/, ''))}.</small></span></a>`).join('')}</div>
</section>` : '';
  const FIXG = { win: 'microphone-not-working-windows', mac: 'mic-camera-not-working-mac', cam: 'webcam-not-working', sound: 'no-sound-speakers-headphones', phone: 'phone-mic-not-working' };
  const fix = def.tools.some((k) => MEDIA_TOOLS.includes(k)) ? Object.fromEntries(Object.entries(FIXG).map(([k, slug]) => { const g = GUIDES_BY_LANG[GL].guides.find((x) => x.slug === slug); return [k, g ? [guideUrl(GL, slug), g.h1] : null]; }).filter(([, v]) => v)) : undefined;
  const runtime = { lang, page, tools: def.tools, fix, alts: Object.fromEntries(pageLangs(page).map((l) => [l, urlFor(l, page)])), names: Object.fromEntries(LANGS.map((l) => [l, locales[l].meta.langName])) };

  const ogMain = { mic: [u.navMic, u.cardMicDesc, 'mic'], webcam: [u.navCam, u.cardCamDesc, 'cam'], speaker: [u.navSpk, u.cardSpkDesc, 'spk'] }[page];
  const og = isHome ? { file: `${lang}/home.png`, alt: `${BRAND}: ${u.navMic}, ${u.navCam}, ${u.navSpk}`, lines: [u.navMic, u.navCam, u.navSpk], icon: '', foot: u.heroPill }
    : (() => { const [name, desc, icon] = ogMain || [L.pages[page].card.name, L.pages[page].card.desc, PAGES[page].icon]; return { file: `${lang}/${page}.png`, alt: `${name}: ${desc}`, lines: [name], sub: desc, icon: ICONS[icon], foot: u.heroPill }; })();
  return `${head({ lang, title: P.title, description: P.description, canonical: url, alternates, extraLd: ld, og })}
<body class="page-${page}">
${header(lang, page)}
<main id="main">
  <section class="hero" id="top">
    <div class="hero-eq" aria-hidden="true">${'<i></i>'.repeat(28)}</div>
    <div class="wrap">
      <span class="pill">${esc(u.heroPill)}</span>
      <h1>${tidyHeadline(P.h1Html)}</h1>
      <p class="lead">${esc(P.lead)}</p>
      <div class="hero-cta">${cta}</div>
      <div class="status-row" aria-live="polite">${statuses}</div>
    </div>
  </section>
  <div class="alert wrap" id="secureAlert" hidden></div>
  ${tools}
  ${def.devices ? devicesTool(u) : ''}
  ${def.tools.some((k) => MEDIA_TOOLS.includes(k)) ? resultsCard(u, isHome) : ''}
  ${adSlot('afterTool', u.ad)}
  ${others}
  <article class="wrap article">
    ${article(P.article, u)}
  </article>
  ${related}
  <section class="wrap faq" id="faq">
    <h2>${esc(u.faqTitle)}</h2>
    ${P.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n    ')}
  </section>
  ${adSlot('beforeFooter', u.ad)}
</main>
${footer(lang)}
<script>window.I18N=${JSON.stringify(Object.fromEntries(Object.entries(u).filter(([k]) => { const m = k.match(/^(gp|ty|cps|rt|hz|hr|we|kb|ms|px)[A-Z0-9]/); return !m || def.tools.includes(m[1]); }))).replace(/</g, '\\u003c')};window.PAGE=${JSON.stringify(runtime)};</script>
${DX[lang] && def.tools.includes('mic') && page !== 'home' ? `<script>window.DX=${JSON.stringify(DX[lang]).replace(/</g, '\\u003c')}</script>` : ''}
<script>${JS_FOR[page]}</script>
</body>
</html>
`;
}

/* ---------- guide pages (all languages that have a translation in src/guides/) ---------- */
const GUIDE_LANGS = LANGS.filter((l) => GUIDES_BY_LANG[l]);
const GTOOL = { mic: { page: 'mic', icon: 'mic', t: 'titleMic', r: 'runMic' }, webcam: { page: 'webcam', icon: 'cam', t: 'titleWebcam', r: 'runWebcam' }, speaker: { page: 'speaker', icon: 'spk', t: 'titleSpeaker', r: 'runSpeaker' },
  keyboard: { page: 'keyboard', icon: 'kbd', t: 'titleKeyboard', r: 'runKeyboard' }, mouse: { page: 'mouse', icon: 'mouse', t: 'titleMouse', r: 'runMouse' }, pixel: { page: 'pixel', icon: 'screen', t: 'titlePixel', r: 'runPixel' } };
const guideUrl = (lang, slug) => prefix(lang) + 'guides/' + (slug ? slug + '/' : '');
const guidesHref = (lang) => guideUrl(GUIDES_BY_LANG[lang] ? lang : 'en');
function crumbs(items) {
  return `<nav class="crumbs" aria-label="Breadcrumb">${items.map(([name, u], i) => i < items.length - 1 ? `<a href="${u}"><bdi>${esc(name)}</bdi></a><span aria-hidden="true">/</span>` : `<span aria-current="page"><bdi>${esc(name)}</bdi></span>`).join('')}</nav>`;
}
const guideAlts = (slug) => GUIDE_LANGS.map((l) => [l, guideUrl(l, slug)]).concat([['x-default', guideUrl('en', slug)]]);
const guideAltMap = (slug) => Object.fromEntries(GUIDE_LANGS.map((l) => [l, guideUrl(l, slug)]));
const fmtDate = (lang, d) => { try { return new Date(d).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { return d; } };
const baseUi = (ui) => Object.fromEntries(Object.entries(ui).filter(([k]) => !/^(gp|ty|cps|rt|hz|hr|we|kb|ms|px|db|rec|scr|col)[A-Z0-9]/.test(k)));
const guideRuntime = (lang, page, slug) => `<script>window.I18N=${JSON.stringify(baseUi(locales[lang].ui)).replace(/</g, '\\u003c')};window.PAGE=${JSON.stringify({ lang, page, tools: [], alts: guideAltMap(slug), names: Object.fromEntries(GUIDE_LANGS.map((l) => [l, locales[l].meta.langName])) })};</script>`;

function guidePage(lang, g) {
  const G = GUIDES_BY_LANG[lang], u = locales[lang].ui, gu = G.ui;
  const url = guideUrl(lang, g.slug), hub = guideUrl(lang);
  const gOg = { file: `${lang}/guide-${g.slug}.png`, alt: g.h1, kicker: gu.guides, lines: [g.h1], icon: ICONS[GTOOL[g.tool].icon], foot: u.heroPill };
  const text = [g.lead, ...g.sections.flatMap((x) => [x.h, ...(x.p || []), ...(x.ol || []), ...(x.ul || [])]), ...g.faq.flatMap((f) => [f.q, f.a])].join(' ');
  const words = /^(ja)$/.test(lang) ? text.length / 2.5 : text.split(/\s+/).length;
  const mins = Math.max(2, Math.round(words / 220));
  const ld = [{
    '@context': 'https://schema.org', '@type': 'Article', headline: g.h1, description: g.description, inLanguage: lang,
    mainEntityOfPage: abs(url), datePublished: g.published || '2026-11-05', dateModified: TODAY, image: OG_HAVE.has(gOg.file) ? `${DOMAIN}/og/${gOg.file}` : DOMAIN + '/og.png',
    author: { '@type': 'Organization', name: BRAND, url: DOMAIN + '/' },
    publisher: { '@type': 'Organization', name: BRAND, logo: { '@type': 'ImageObject', url: DOMAIN + '/icon-512.png' } }
  }, {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: BRAND, item: abs(prefix(lang)) },
      { '@type': 'ListItem', position: 2, name: gu.guides, item: abs(hub) },
      { '@type': 'ListItem', position: 3, name: g.h1, item: abs(url) }]
  }, {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: g.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }))
  }];
  const T = GTOOL[g.tool];
  const toolHref = urlFor(lang, T.page);
  const cta = `<div class="cta-box"><div><b>${esc(gu[T.t])}</b><span>${esc(gu.ctaSub)}</span></div><a class="btn btn-primary" href="${toolHref}">${ic(T.icon)}<span>${esc(gu[T.r])}</span></a></div>`;
  const others = G.guides.filter((x) => x.slug !== g.slug);
  const yr = TODAY.slice(0, 4); const limit = lang === 'ja' ? 40 : 65; const gTitle = (g.title + ' (' + yr + ')').length <= limit ? g.title + ' (' + yr + ')' : g.title;
  return `${head({ lang, title: gTitle, description: g.description, canonical: url, alternates: guideAlts(g.slug), ogType: 'article', extraLd: ld, og: gOg })}
<body class="page-guide">
${header(lang, 'guides', guideAltMap(g.slug))}
<main id="main">
  <article class="wrap article guide">
    ${crumbs([[BRAND, prefix(lang)], [gu.guides, hub], [g.h1, url]])}
    <h1>${esc(g.h1)}</h1>
    <p class="guide-meta">${esc(gu.updated)} <time datetime="${TODAY}">${esc(fmtDate(lang, TODAY))}</time> · ${mins} ${esc(gu.minRead)}</p>
    <p class="lead">${esc(g.lead)}</p>
    ${cta}
    ${article(g.sections, u)}
    <section class="faq guide-faq">
      <h2>${esc(u.faqTitle)}</h2>
      ${g.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n      ')}
    </section>
    ${cta}
  </article>
  <section class="wrap others" aria-labelledby="moreGuides">
    <h2 id="moreGuides">${esc(gu.moreGuides)}</h2>
    <div class="other-grid">${others.map((x) => `<a class="other-card" href="${guideUrl(lang, x.slug)}"><span class="other-ico">${ic(GTOOL[x.tool].icon)}</span><span><b>${esc(x.h1)}</b></span></a>`).join('')}</div>
  </section>
</main>
${footer(lang)}
${guideRuntime(lang, 'guide', g.slug)}
<script>${JS_BASE}</script>
</body>
</html>
`;
}
function guidesHub(lang) {
  const G = GUIDES_BY_LANG[lang], u = locales[lang].ui, H = G.hub, gu = G.ui, hub = guideUrl(lang);
  const ld = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: H.title, description: H.description, url: abs(hub), inLanguage: lang,
    hasPart: G.guides.map((g) => ({ '@type': 'Article', headline: g.title, url: abs(guideUrl(lang, g.slug)) })) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: BRAND, item: abs(prefix(lang)) }, { '@type': 'ListItem', position: 2, name: gu.guides, item: abs(hub) }] }];
  return `${head({ lang, title: H.title, description: H.description, canonical: hub, alternates: guideAlts(''), extraLd: ld, og: { file: `${lang}/guides.png`, alt: H.title, kicker: gu.guides, lines: [H.h1], sub: H.lead.split(/(?<=[.。!?])\s*/)[0], icon: ICONS.badge, foot: u.heroPill } })}
<body class="page-guides">
${header(lang, 'guides', guideAltMap(''))}
<main id="main" class="wrap">
  <div class="guides-head">
    ${crumbs([[BRAND, prefix(lang)], [gu.guides, hub]])}
    <h1>${esc(H.h1)}</h1>
    <p class="lead">${esc(H.lead)}</p>
  </div>
  <div class="guide-list">${G.guides.map((g) => `<a class="guide-card" href="${guideUrl(lang, g.slug)}"><span class="other-ico">${ic(GTOOL[g.tool].icon)}</span><span><b>${esc(g.h1)}</b><small>${esc(g.description)}</small></span></a>`).join('')}</div>
  <section class="others"><h2>${esc(u.otherTests)}</h2><div class="other-grid">
    <a class="other-card" href="${urlFor(lang, 'mic')}"><span class="other-ico">${ic('mic')}</span><span><b>${esc(u.navMic)}</b><small>${esc(u.cardMicDesc)}</small></span></a>
    <a class="other-card" href="${urlFor(lang, 'webcam')}"><span class="other-ico">${ic('cam')}</span><span><b>${esc(u.navCam)}</b><small>${esc(u.cardCamDesc)}</small></span></a>
    <a class="other-card" href="${urlFor(lang, 'speaker')}"><span class="other-ico">${ic('spk')}</span><span><b>${esc(u.navSpk)}</b><small>${esc(u.cardSpkDesc)}</small></span></a>
    ${['keyboard', 'mouse', 'pixel'].filter((p) => pageLangs(p).includes(lang)).map((p) => `<a class="other-card" href="${urlFor(lang, p)}"><span class="other-ico">${ic(PAGES[p].icon)}</span><span><b>${esc(locales[lang].pages[p].card.name)}</b><small>${esc(locales[lang].pages[p].card.desc)}</small></span></a>`).join('')}
  </div></section>
</main>
${footer(lang)}
${guideRuntime(lang, 'guides', '')}
<script>${JS_BASE}</script>
</body>
</html>
`;
}

/* ---------- simple English info pages ---------- */
function infoPage(slug, title, description, bodyHtml) {
  return `${head({ lang: 'en', title, description, canonical: `/${slug}/` })}
<body>
${header('en', null)}
<main id="main" class="wrap info">
  <h1>${esc(title)}</h1>
  <div class="card prose">${bodyHtml}</div>
</main>
${footer('en')}
<script>window.I18N=${JSON.stringify(baseUi(en.ui))};window.PAGE={"lang":"en","page":"${slug}","tools":[]};</script>
<script>${JS_BASE}</script>
</body>
</html>
`;
}

const email = esc(cfg.contactEmail);
const privacyHtml = `
<p><em>Last updated: ${new Date().toISOString().slice(0, 10)}</em></p>
<h2>Your camera and microphone data</h2>
<p><b>We never see, hear, store or upload your camera or microphone data.</b> All tests on ${BRAND} run entirely inside your web browser using standard Web APIs (getUserMedia, Web Audio, MediaRecorder). Recordings and snapshots you create stay in your browser's memory and are discarded when you close the tab, unless you choose to download them to your own device.</p>
<h2>Information stored on your device</h2>
<p>We save your theme preference in your browser's local storage. We do not use accounts and do not ask for your name or email address.</p>
<h2>Advertising</h2>
<p>This site may show ads served by Google and its partners. Third-party vendors, including Google, use cookies to serve ads based on a user's prior visits to this website or other websites. Google's use of advertising cookies enables it and its partners to serve ads to users based on their visits to this site and/or other sites on the Internet.</p>
<p>You can opt out of personalized advertising by visiting <a href="https://www.google.com/settings/ads" rel="nofollow noopener" target="_blank">Google Ads Settings</a>, or opt out of some third-party vendors' use of cookies at <a href="https://www.aboutads.info/choices/" rel="nofollow noopener" target="_blank">aboutads.info</a>. Learn more about <a href="https://policies.google.com/technologies/partner-sites" rel="nofollow noopener" target="_blank">how Google uses information from sites that use its services</a>.</p>
<p>Visitors in the European Economic Area, the UK and Switzerland are asked for consent before personalized ads or non-essential cookies are used.</p>
<h2>Analytics</h2>
<p>We may use privacy-respecting analytics (such as Google Analytics) to count visits and understand which pages are useful. This data is aggregated and never includes your camera or microphone content.</p>
<h2>Your rights</h2>
<p>Depending on where you live (for example under the GDPR or CCPA) you may have the right to access, correct or delete personal data and to object to its processing. Because we don't collect personal data ourselves, most requests concern our advertising and analytics partners. Contact us and we'll help.</p>
<h2>Children</h2>
<p>This site is not directed at children under 13 and we do not knowingly collect their personal information.</p>
<h2>Contact</h2>
<p>Questions about this policy: <a href="mailto:${email}">${email}</a></p>
<hr>
<p dir="rtl" lang="he"><b>בעברית:</b> כל הבדיקות רצות בדפדפן שלך בלבד. אנחנו לא רואים, לא שומעים, לא שומרים ולא מעלים אודיו או וידאו. האתר עשוי להציג פרסומות של Google, שמשתמשת בעוגיות לפי מדיניותה.</p>`;

const aboutHtml = `
<p>${BRAND} is a free, fast and private toolkit for checking your microphone, webcam and speakers before calls, classes, interviews, streams and recordings.</p>
<h2>Why we built it</h2>
<p>Most "is my mic working?" moments happen seconds before an important call. We wanted a single page that answers that instantly, on any device, without installing anything and without sending your voice or video anywhere.</p>
<h2>How it works</h2>
<p>Everything runs in your browser with standard web technology: WebRTC for camera and mic access, the Web Audio API for the level meter, waveform, spectrum and test tones, and MediaRecorder for local recordings. Nothing is uploaded.</p>
<h2>Available in ${LANGS.length} languages</h2>
<ul class="foot-langs about-langs">${LANGS.map((l) => `<li><a href="${prefix(l)}" hreflang="${l}" lang="${l}" dir="${locales[l].meta.dir}">${esc(locales[l].meta.langName)}</a></li>`).join('')}</ul>
<h2>Contact</h2>
<p>Feedback, bug reports and partnership requests: <a href="mailto:${email}">${email}</a></p>`;

/* ---------- private admin dashboard (/admin/, noindex, not linked, not in sitemap) ---------- */
function adminPage() {
  const he = locales.he || en;
  const nameOf = (lang, page) => {
    if (page === 'home') return he.ui.navMic ? 'דף הבית' : 'Home';
    const main = { mic: he.ui.navMic, webcam: he.ui.navCam, speaker: he.ui.navSpk }[page];
    return main || (he.pages[page] && he.pages[page].card ? he.pages[page].card.name : page);
  };
  const pages = {};
  for (const l of LANGS) for (const p of PAGE_ORDER) if (pageLangs(p).includes(l)) pages[urlFor(l, p)] = `${nameOf(l, p)} · ${locales[l].meta.langName}`;
  for (const l of GUIDE_LANGS) {
    pages[guideUrl(l)] = `${(GUIDES_BY_LANG.he || GUIDES).ui.guides} · ${locales[l].meta.langName}`;
    GUIDES_BY_LANG[l].guides.forEach((g, i) => { pages[guideUrl(l, g.slug)] = `${((GUIDES_BY_LANG.he || GUIDES).guides[i] || g).h1} · ${locales[l].meta.langName}`; });
  }
  pages['/privacy/'] = 'פרטיות'; pages['/about/'] = 'אודות';
  const A = cfg.admin || {};
  const data = { clientId: A.clientId || '', propertyId: A.propertyId || '', login: A.login || null, pages, langs: Object.fromEntries(LANGS.map((l) => [l, locales[l].meta.langName])) };
  const css = CSS_INLINE + minCss(fs.readFileSync(path.join(SRC, 'admin/admin.css'), 'utf8'));
  let js = fs.readFileSync(path.join(SRC, 'admin/admin.js'), 'utf8');
  return { css, js, data };
}
async function writeAdmin() {
  const { css, data } = adminPage(); let { js } = adminPage();
  try { const esb = await import('esbuild'); js = (await esb.transform(js, { minify: true, target: 'es2019' })).code.trim(); } catch (e) {}
  js = js.replace(/<\/script/gi, '<\\/script');
  write('admin/index.html', `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#0b0b0d">
<title>ניהול | ${BRAND}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${css}</style>
</head>
<body class="admin">
<div id="app"></div>
<script>window.ADMIN=${JSON.stringify(data).replace(/</g, '\\u003c')};</script>
<script>${js}</script>
</body>
</html>
`);
}

/* ---------- embeddable widget (iframe page) + its promotion page ---------- */
const LOGO_INLINE = fs.readFileSync(path.join(SRC, 'static/favicon.svg'), 'utf8').replace(/\s*\n\s*/g, '');
function embedPage() {
  const i18n = Object.fromEntries(LANGS.map((l) => { const u = locales[l].ui; return [l, { dir: locales[l].meta.dir, micTest: u.micTest, startMic: u.startMic, stop: u.stop, hint: u.waiting, fullTest: u.fullTest, fullUrl: DOMAIN + urlFor(l, 'mic'), vSilent: u.vSilent, vLow: u.vLow, vGood: u.vGood, vLoud: u.vLoud, vDetected: u.vDetected, errDenied: u.errDenied, errNotFound: u.errNotFound, errBusy: u.errBusy, errGeneric: u.errGeneric, errInsecure: u.errInsecure }]; }));
  const css = minCss(fs.readFileSync(path.join(SRC, 'embed/embed.css'), 'utf8'));
  const js = fs.readFileSync(path.join(SRC, 'embed/embed.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, follow">
<title>Mic test | ${BRAND}</title>
<link rel="canonical" href="${DOMAIN}/mic-test/">
<style>${css}</style>
</head>
<body>
<div class="w">
  <div class="top">${LOGO_INLINE.replace('<svg ', '<svg aria-hidden="true" ')}<span id="title">Mic test</span></div>
  <div class="mid"><button id="go" type="button"><span>Start</span></button><div class="meter" aria-hidden="true"><div id="fill"></div></div><div class="dbv"><span id="db">-∞</span><small>dB</small></div></div>
  <div class="bot"><span id="verdict" class="v" role="status" aria-live="polite"></span><a id="full" href="${DOMAIN}/mic-test/" target="_blank" rel="noopener"><span>Full test</span> ↗ <b dir="ltr">MicTest+</b></a></div>
</div>
<script>window.EMBED_I18N=${JSON.stringify(i18n).replace(/</g, '\\u003c')};</script>
<script>${js}</script>
</body>
</html>
`;
}

function widgetPage() {
  const u = en.ui;
  const title = 'Free Mic Test Widget for Your Website';
  const description = 'Add a free, private mic test to your website or blog in 30 seconds. Copy one line of code. 13 languages, light and dark themes, works on phones.';
  const faq = [
    ['Is the widget free?', 'Yes. Free for any website, personal or commercial, with no account and no limits.'],
    ['Does it upload my visitors\' audio?', 'No. The test runs entirely in the visitor\'s browser. Nothing is recorded or sent anywhere.'],
    ['Does it work on WordPress, Wix and Squarespace?', 'Yes. Paste the code into a Custom HTML block (WordPress), an Embed / HTML element (Wix, Squarespace) or any page that accepts HTML.'],
    ['Why does the iframe need allow="microphone"?', 'Browsers only let an embedded page use the microphone when the host page allows it. The attribute is already in the code.'],
    ['Can I remove the "by MicTest+" line?', 'Please keep it. That small credit link is what keeps the widget free.']
  ];
  const ld = [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  const langOpts = LANGS.map((l) => `<option value="${l}"${l === 'en' ? ' selected' : ''}>${esc(locales[l].meta.langName)}</option>`).join('');
  const meta = Object.fromEntries(LANGS.map((l) => [l, { url: DOMAIN + urlFor(l, 'mic'), name: locales[l].ui.micTest }]));
  return `${head({ lang: 'en', title, description, canonical: '/widget/', extraLd: ld })}
<body class="page-widget">
${header('en', null)}
<main id="main">
  <section class="hero"><div class="wrap">
    <span class="pill">Free for any website</span>
    <h1>Add a <span class="grad">mic test</span> to your site</h1>
    <p class="lead">One line of code gives your visitors a private, working microphone test. Perfect for support pages, online classes, podcasts and gaming communities.</p>
  </div></section>
  <section class="wrap tool"><div class="card">
    <div class="card-head"><div><h2 class="tool-title"><span class="ico">${ic('mic')}</span> Live preview</h2><p class="muted">Pick a theme and language. The code below updates automatically.</p></div>
      <div class="controls">
        <select id="wTheme" aria-label="Theme"><option value="dark">Dark</option><option value="light">Light</option></select>
        <select id="wLang" aria-label="Language">${langOpts}</select>
      </div></div>
    <div class="w-preview"><iframe id="wFrame" src="/embed/mic/?lang=en&amp;theme=dark" title="Mic test widget preview" allow="microphone" loading="lazy"></iframe></div>
    <label class="w-code-label" for="wCode">Your embed code</label>
    <textarea id="wCode" class="w-code" readonly rows="5" dir="ltr" spellcheck="false"></textarea>
    <div class="row-actions"><button class="btn btn-primary" id="wCopy" type="button">Copy code</button><span class="muted" id="wCopied" role="status" aria-live="polite"></span></div>
  </div></section>
  <article class="wrap article">
    <section class="art-sec"><h2>How to add it</h2><ol>
      <li><b>WordPress:</b> edit the page, add a <b>Custom HTML</b> block, paste the code, update.</li>
      <li><b>Wix:</b> Add → Embed Code → <b>Embed HTML</b>, paste the code, then make the box at least 180 px tall.</li>
      <li><b>Squarespace:</b> add a <b>Code</b> block and paste the code.</li>
      <li><b>Any other site:</b> paste it into the page's HTML where you want the test to appear.</li>
    </ol></section>
    <section class="art-sec"><h2>What your visitors get</h2><ul>
      <li>A live level meter in dB with a plain-language verdict: too quiet, sounds great, or too loud.</li>
      <li>Works on phones and computers in all modern browsers.</li>
      <li>13 languages and a light or dark theme to match your site.</li>
      <li>Nothing is recorded or uploaded, so there's nothing to add to your privacy policy.</li>
    </ul></section>
    <section class="art-sec" id="docs"><h2>Integration reference</h2>
      <p>The widget is a plain <code>&lt;iframe&gt;</code>. There is no script to load, no API key and no cookie.</p>
      <div class="table-wrap"><table class="w-table">
        <thead><tr><th>Option</th><th>Values</th><th>Default</th></tr></thead>
        <tbody>
          <tr><td><code>lang</code></td><td dir="ltr">${LANGS.map((l) => `<code>${l}</code>`).join(' ')}</td><td><code>en</code></td></tr>
          <tr><td><code>theme</code></td><td><code>dark</code>, <code>light</code></td><td><code>dark</code></td></tr>
          <tr><td>Height</td><td>180 px fits the meter and verdict on every screen width</td><td>180</td></tr>
          <tr><td>Width</td><td>Fluid; up to 560 px looks best</td><td>100%</td></tr>
        </tbody></table></div>
      <h3>Requirements</h3>
      <ul>
        <li>Your page must be served over <b>HTTPS</b>. Browsers block the microphone on plain HTTP.</li>
        <li>Keep <code>allow="microphone"</code> on the iframe. Without it the browser never shows the permission prompt.</li>
        <li>If your site sends a Content-Security-Policy header, add <code>frame-src https://mictestplus.com</code>.</li>
        <li>Don't add a <code>sandbox</code> attribute: it blocks the microphone.</li>
      </ul>
      <h3>If the widget doesn't ask for the microphone</h3>
      <ul>
        <li>Check that the code was pasted as HTML, not as text (look for a Custom HTML or Embed block).</li>
        <li>Some page builders wrap embeds in their own iframe without microphone access. Test the page in a normal browser tab, not inside the editor preview.</li>
        <li>Safari on iPhone may ask again on each visit. That is normal.</li>
      </ul>
    </section>
    <section class="art-sec" id="link"><h2>Prefer a simple link?</h2>
      <p>If you'd rather not embed anything, a plain link helps your readers just as much:</p>
      <pre class="w-snippet" dir="ltr"><code>&lt;a href="https://mictestplus.com/"&gt;Free online mic and webcam test&lt;/a&gt;</code></pre>
      <p>Writing a troubleshooting article? You can link straight to the matching guide, for example <a href="/guides/microphone-not-working-windows/">microphone not working on Windows</a> or <a href="/guides/webcam-not-working/">webcam not working</a>, all available in 13 languages.</p>
    </section>
  </article>
  <section class="wrap faq"><h2>${esc(u.faqTitle)}</h2>
    ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n    ')}
  </section>
</main>
${footer('en')}
<script>window.I18N=${JSON.stringify(u).replace(/</g, '\\u003c')};window.PAGE={"lang":"en","page":"widget","tools":[]};window.WIDGET=${JSON.stringify({ domain: DOMAIN, meta })};</script>
<script>${JS_BASE}</script>
<script>
(function(){var W=window.WIDGET,t=document.getElementById('wTheme'),l=document.getElementById('wLang'),f=document.getElementById('wFrame'),c=document.getElementById('wCode'),b=document.getElementById('wCopy'),ok=document.getElementById('wCopied');
function code(){var lang=l.value,th=t.value,src=W.domain+'/embed/mic/?lang='+lang+'&theme='+th,m=W.meta[lang];
f.src='/embed/mic/?lang='+lang+'&theme='+th;
c.value='<iframe src="'+src.replace(/&/g,'&amp;')+'" title="'+m.name+'" width="100%" height="180" style="max-width:560px;border:0" allow="microphone" loading="lazy"></iframe>\\n<p style="margin:6px 0 0;font:13px/1.4 system-ui,sans-serif"><a href="'+m.url+'">'+m.name+'</a> by MicTest+</p>';}
t.addEventListener('change',code);l.addEventListener('change',code);code();
b.addEventListener('click',function(){c.select();var done=function(){ok.textContent='Copied!';setTimeout(function(){ok.textContent='';},2500);};if(navigator.clipboard){navigator.clipboard.writeText(c.value).then(done,function(){document.execCommand('copy');done();});}else{document.execCommand('copy');done();}});})();
</script>
</body>
</html>
`;
}

/* ---------- write everything ---------- */
let count = 0;
for (const lang of LANGS) {
  for (const page of PAGE_ORDER) {
    if (!pageLangs(page).includes(lang)) continue;
    write(path.join(urlFor(lang, page).slice(1), 'index.html'), renderPage(lang, page));
    count++;
  }
}
write('privacy/index.html', infoPage('privacy', 'Privacy Policy', `${BRAND} privacy policy: your audio and video never leave your device.`, privacyHtml));
let guideCount = 0;
for (const l of GUIDE_LANGS) {
  write(guideUrl(l).slice(1) + 'index.html', guidesHub(l)); guideCount++;
  for (const g of GUIDES_BY_LANG[l].guides) { write(guideUrl(l, g.slug).slice(1) + 'index.html', guidePage(l, g)); guideCount++; }
}
write('about/index.html', infoPage('about', `About ${BRAND}`, `About ${BRAND}: the free, private online mic test, webcam test and speaker test. No sign-up.`, aboutHtml));

// sitemap with hreflang alternates
const today = new Date().toISOString().slice(0, 10);
const smUrls = [];
for (const page of PAGE_ORDER) {
  for (const lang of pageLangs(page)) {
    const alts = pageLangs(page).map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${abs(urlFor(l, page))}"/>`).join('\n') +
      `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(urlFor('en', page))}"/>`;
    smUrls.push(`  <url>\n    <loc>${abs(urlFor(lang, page))}</loc>\n    <lastmod>${lastmodOf(urlFor(lang, page))}</lastmod>\n    <priority>${page === 'home' ? '1.0' : PAGES[page].variant ? '0.8' : '0.9'}</priority>\n${alts}\n  </url>`);
  }
}
for (const slug of ['', ...GUIDES.guides.map((g) => g.slug)]) {
  const alts = guideAlts(slug).map(([hl, u]) => `    <xhtml:link rel="alternate" hreflang="${hl}" href="${abs(u)}"/>`).join('\n');
  for (const l of GUIDE_LANGS) smUrls.push(`  <url>\n    <loc>${abs(guideUrl(l, slug))}</loc>\n    <lastmod>${lastmodOf(guideUrl(l, slug))}</lastmod>\n    <priority>${slug ? '0.7' : '0.6'}</priority>\n${alts}\n  </url>`);
}
smUrls.push(`  <url>\n    <loc>${abs('/widget/')}</loc>\n    <lastmod>${lastmodOf('/widget/')}</lastmod>\n    <priority>0.5</priority>\n  </url>`);
for (const s of ['privacy', 'about']) smUrls.push(`  <url>\n    <loc>${abs(`/${s}/`)}</loc>\n    <lastmod>${lastmodOf(`/${s}/`)}</lastmod>\n    <priority>0.3</priority>\n  </url>`);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${smUrls.join('\n')}\n</urlset>\n`);
write('embed/mic/index.html', embedPage());
write('widget/index.html', widgetPage());
write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${DOMAIN}/sitemap.xml\n`);
await writeAdmin();
if (adsOn) write('ads.txt', `google.com, ${AD.client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
write('CNAME', DOMAIN.replace(/^https?:\/\//, '') + '\n');
write('.nojekyll', '');
if (/^[a-f0-9]{32}$/.test(cfg.indexNowKey || '')) write(`${cfg.indexNowKey}.txt`, cfg.indexNowKey);

fs.writeFileSync(path.join(SRC, '..', '.og-jobs.json'), JSON.stringify(OG_JOBS.map((j) => ({ ...j, icon: j.icon || '' }))));
const ogMissing = OG_JOBS.filter((j) => !OG_HAVE.has(j.file)).length;
if (ogMissing) console.warn(`! ${ogMissing} pages have no social image yet: run node tools/og.cjs, then build again`);
fs.writeFileSync(LM_FILE, JSON.stringify(Object.fromEntries(Object.entries(LM).sort()), null, 1) + '\n');
console.log(`✓ built ${count} tool pages + ${guideCount} guide pages (${GUIDE_LANGS.length} languages), in ${LANGS.length} languages (${LANGS.join(', ')}) → docs/  ads: ${adsOn ? 'ON' : 'off'}`);
