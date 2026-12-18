// Rootmap, a static single-page app. No build step, no backend.
import { renderGraph } from './graph.js';
import { startPresence } from './presence.js';

const REPO = 'https://github.com/Prapathomsit/rootmap';

/* ------------------------------------------------------------------ */
/* language config                                                     */
/* ------------------------------------------------------------------ */
const EN_BANDS = ['1,000 คำแรก', '2,000 คำแรก', '3,500 คำแรก', '5,500 คำแรก', '8,000 คำแรก', '14,000 คำแรก'];
const LANGS = {
  zh: {
    name: 'จีน', native: '中文', tts: 'zh-CN', han: true, unitName: 'ตัวอักษร',
    systems: {
      n: { label: 'HSK 3.0', levels: [1, 2, 3, 4, 5, 6, 7], lab: (l) => (l === 7 ? 'HSK 7–9' : 'HSK ' + l) },
      o: { label: 'HSK 2.0', levels: [1, 2, 3, 4, 5, 6], lab: (l) => 'HSK ' + l },
    },
    hint: 'ลองพิมพ์ 学, xuesheng, xue2, นักเรียน หรือส่วนประกอบอย่าง 氵',
    readingName: 'พินอิน',
  },
  ja: {
    name: 'ญี่ปุ่น', native: '日本語', tts: 'ja-JP', han: true, unitName: 'คันจิ',
    systems: { n: { label: 'JLPT', levels: [1, 2, 3, 4, 5], lab: (l) => 'N' + (6 - l) } },
    hint: 'ลองพิมพ์ 学生, がくせい, นักเรียน หรือคันจิตัวเดียวอย่าง 語',
    readingName: 'คำอ่าน',
  },
  en: {
    name: 'อังกฤษ', native: 'English', tts: 'en-US', han: false, unitName: 'รากคำ',
    systems: { n: { label: 'ความถี่', levels: [1, 2, 3, 4, 5, 6], lab: (l) => 'Lv ' + l, long: (l) => EN_BANDS[l - 1] } },
    hint: 'ลองพิมพ์ believe, happy, -ness, un- หรือ ความสุข',
    readingName: '',
  },
};

/* ------------------------------------------------------------------ */
/* persistent state                                                    */
/* ------------------------------------------------------------------ */
const store = {
  get(k, d) { try { const v = localStorage.getItem('rm:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('rm:' + k, JSON.stringify(v)); } catch {} },
};
const state = Object.assign({ lang: 'zh', sys: { zh: 'n', ja: 'n', en: 'n' }, level: {}, cumulative: false, mode: 'front' }, store.get('state', {}));
const settings = Object.assign({ theme: null, tones: true, newPerDay: 20 }, store.get('settings', {}));
let srs = store.get('srs', {});
let log = store.get('log', { days: [], newByDay: {} });
const saveState = () => store.set('state', state);
const saveSettings = () => store.set('settings', settings);
const saveSrs = () => { store.set('srs', srs); store.set('log', log); updateDuePill(); };

const sysOf = (lang) => (LANGS[lang].systems[state.sys[lang]] ? state.sys[lang] : 'n');
const levelKey = (lang) => lang + '_' + sysOf(lang);
const curLevel = (lang) => state.level[levelKey(lang)] || 1;
const sysCfg = (lang) => LANGS[lang].systems[sysOf(lang)];
const levelLabel = (lang, l) => (l ? sysCfg(lang).lab(l) : 'ไม่มีระดับ');

/* ------------------------------------------------------------------ */
/* data                                                                */
/* ------------------------------------------------------------------ */
const cache = {};
// per-sense meanings and example sentences live in chunks of 400 words, fetched when a word needs them
const senseCache = {};
function loadSenses(lang, i) {
  const n = Math.floor(i / 400);
  const key = lang + ':' + n;
  if (!senseCache[key]) senseCache[key] = fetch(`data/${lang}/s/${n}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return senseCache[key].then((c) => c[i] || null);
}
const POS_TH = { n: 'คำนาม', v: 'คำกริยา', adj: 'คุณศัพท์', adv: 'คำวิเศษณ์', cl: 'ลักษณนาม', prep: 'บุพบท', conj: 'คำเชื่อม', pron: 'สรรพนาม', num: 'ตัวเลข', part: 'คำช่วย', intj: 'คำอุทาน', phrase: 'วลี' };
const SRC = {
  w: ['Wiktionary', 'คำแปลไทยจาก Wiktionary ซึ่งมีคนเขียนและแก้ไข'],
  c: ['Claude', 'Claude เขียนคำแปลนี้ทีละความหมายตามบริบท ยังไม่มีคนตรวจ'],
  g: ['เครื่องแปล', 'แปลด้วย Google Translate จากคำอธิบายภาษาอังกฤษ ยังไม่มีคนตรวจ'],
};
const srcBadge = (k) => `<span class="src src-${k}" title="${esc(SRC[k][1])}">${SRC[k][0]}</span>`;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// wraps each occurrence of the word in <mark>; text is escaped piece by piece
function markWord(text, word, lang) {
  const re = lang === 'en' ? new RegExp(`\\b${escRe(word)}[a-z]*`, 'gi') : new RegExp(escRe(word), 'g');
  let out = '', last = 0, m;
  while ((m = re.exec(text))) { out += esc(text.slice(last, m.index)) + `<mark>${esc(m[0])}</mark>`; last = m.index + m[0].length; if (!m[0]) break; }
  return out + esc(text.slice(last));
}
// Chinese sentence as ruby: each character over its pinyin, tone-coloured; the studied word highlighted
function rubySentence(x, word) {
  const hit = new Set();
  for (let i = x.t.indexOf(word); i >= 0 && word; i = x.t.indexOf(word, i + 1)) for (let k = 0; k < word.length; k++) hit.add(i + k);
  return [...x.t].map((ch, i) => {
    const p = (x.p || [])[i] || '';
    const tone = p ? +p.slice(-1) || 5 : 0;
    const body = p ? `<ruby class="tone-${tone}">${esc(ch)}<rt>${esc(p.replace(/\d$/, ''))}</rt></ruby>` : esc(ch);
    return hit.has(i) ? `<mark>${body}</mark>` : body;
  }).join('').replace(/<\/mark><mark>/g, '');
}
const machineTag = '<span class="mt" title="แปลด้วย Google Translate ยังไม่มีคนตรวจ">แปลด้วยเครื่อง</span>';
function sensesHTML(lang, w, info) {
  const list = (info && info.s) || [];
  if (!list.length) return '';
  return `<ol class="senses">${list.map((s) => `<li class="sense">
    <div class="sense-head">${s.p ? `<span class="pos">${POS_TH[s.p] || esc(s.p)}</span>` : ''}${(s.c || []).map((c) => `<span class="ctx">${esc(c)}</span>`).join('')}${srcBadge(s.src)}</div>
    <p class="sense-th">${esc(s.th)}</p>
    ${s.en ? `<p class="sense-en lat">${esc(s.en)}</p>` : ''}
    ${s.ex ? `<div class="ex">
      <p class="ex-t ${lang === 'en' ? 'lat' : 'han'}">${markWord(s.ex.t, w.w, lang)}</p>
      ${s.ex.r ? `<p class="ex-r lat">${esc(s.ex.r)}</p>` : ''}
      ${s.ex.th ? `<p class="ex-th">${esc(s.ex.th)} ${s.ex.m ? machineTag : ''}</p>` : s.ex.en ? `<p class="ex-th lat">${esc(s.ex.en)}</p>` : ''}
    </div>` : ''}
  </li>`).join('')}</ol>`;
}
function sentencesHTML(lang, w, info) {
  const list = (info && info.x) || [];
  if (!list.length) return '';
  return `<section class="panel card"><h2>ประโยคตัวอย่าง</h2>
    <div class="sents">${list.map((x) => `<div class="sent">
      <div class="sent-row"><p class="sent-t han">${rubySentence(x, w.w)}</p>${speakBtn(x.t, lang)}</div>
      ${x.th ? `<p class="ex-th">${esc(x.th)} ${x.m ? machineTag : ''}</p>` : ''}
    </div>`).join('')}</div>
    <p class="faint" style="font-size:12.5px;margin:12px 0 0">ประโยคภาษาจีนจาก Tatoeba (CC BY 2.0 FR) ซึ่งคนเขียนจริง</p></section>`;
}
async function loadLang(lang) {
  if (cache[lang]) return cache[lang];
  const res = await fetch(`data/${lang}/data.json`);
  if (!res.ok) throw new Error('โหลดข้อมูลไม่สำเร็จ');
  const d = await res.json();
  const byW = new Map();
  const unitWords = new Map();
  const unitParents = new Map();
  d.words.forEach((w, i) => {
    w.i = i;
    byW.set(w.w, i);
    for (const k of new Set(w.u)) {
      if (!unitWords.has(k)) unitWords.set(k, []);
      unitWords.get(k).push(i);
    }
    w.k2 = stripTones(w.r || '').replace(/[\s'·-]/g, '');
    w.k3 = (w.rn || '').toLowerCase().replace(/\s/g, '');
    w.ke = (w.en || '').toLowerCase();
  });
  for (const [k, u] of Object.entries(d.units)) {
    u.key = k;
    for (const p of u.p || []) {
      if (!unitParents.has(p)) unitParents.set(p, []);
      unitParents.get(p).push(k);
    }
  }
  cache[lang] = { ...d, byW, unitWords, unitParents, charLv: {} };
  return cache[lang];
}
const wordLevel = (lang, w) => (sysOf(lang) === 'o' ? w.lv2 : w.lv) || null;
function inFilter(lang, w) {
  const l = wordLevel(lang, w);
  if (!l) return false;
  return state.cumulative ? l <= curLevel(lang) : l === curLevel(lang);
}
function unitLevel(lang, D, key) {
  const k = sysOf(lang);
  if (!D.charLv[k]) {
    const m = {};
    for (const w of D.words) {
      const l = wordLevel(lang, w);
      if (!l) continue;
      for (const u of w.u) if (!m[u] || l < m[u]) m[u] = l;
    }
    D.charLv[k] = m;
  }
  return D.charLv[k][key] || 0;
}

/* ------------------------------------------------------------------ */
/* text helpers                                                        */
/* ------------------------------------------------------------------ */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function stripTones(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ü/g, 'v').toLowerCase(); }
const isHan = (c) => /[\u3400-\u9fff]/.test(c);
const isHira = (c) => /[\u3041-\u309f]/.test(c);
const isKata = (c) => /[\u30a1-\u30ff]/.test(c);
function jaScript(w) {
  const cs = [...w].filter((c) => isHan(c) || isHira(c) || isKata(c));
  if (cs.some(isHan)) return 'kanji';
  if (cs.some(isKata)) return 'kata';
  return 'hira';
}
const KANA = 'あa い i う u え e お o か ka き ki く ku け ke こ ko さ sa し shi す su せ se そ so た ta ち chi つ tsu て te と to な na に ni ぬ nu ね ne の no は ha ひ hi ふ fu へ he ほ ho ま ma み mi む mu め me も mo や ya ゆ yu よ yo ら ra り ri る ru れ re ろ ro わ wa を wo ん n が ga ぎ gi ぐ gu げ ge ご go ざ za じ ji ず zu ぜ ze ぞ zo だ da ぢ ji づ zu で de ど do ば ba び bi ぶ bu べ be ぼ bo ぱ pa ぴ pi ぷ pu ぺ pe ぽ po ぁ a ぃ i ぅ u ぇ e ぉ o ゔ vu'.replace('あa', 'あ a').split(' ');
const KMAP = {};
for (let i = 0; i < KANA.length; i += 2) KMAP[KANA[i]] = KANA[i + 1];
const toHira = (c) => (isKata(c) && c !== 'ー' && c !== '・' ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c);
function romaji(str) {
  const cs = [...str].map(toHira);
  let out = '';
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], n = cs[i + 1];
    if (c === 'っ') { const nx = KMAP[n] || ''; out += nx[0] || ''; continue; }
    if (c === 'ー') { out += out.slice(-1); continue; }
    if ('ゃゅょ'.includes(n || '_') && KMAP[c]) {
      const base = KMAP[c];
      const y = { 'ゃ': 'a', 'ゅ': 'u', 'ょ': 'o' }[n];
      out += /^(shi|chi|ji)$/.test(base) ? base.slice(0, -1) + y : base.slice(0, -1) + 'y' + y;
      i++; continue;
    }
    out += KMAP[c] ?? (/[a-zA-Z0-9]/.test(c) ? c : '');
  }
  return out;
}
const HIRA_CHART = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもや ゆ よらりるれろわ   をん    ';
function jaWordHTML(w) {
  // kanji in full ink, kana runs marked so they read as the lighter, grammatical part
  if (![...w].some(isHan)) return esc(w);
  return [...w].map((c) => (isHan(c) ? esc(c) : `<span class="kana-part">${esc(c)}</span>`)).join('');
}
const short = (s, n = 18) => { s = (s || '').split(/[;,/]/)[0].trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const lvClass = (l) => 'lvc-' + (l ? Math.min(l, 7) : 0);
const wordHref = (lang, w) => `#/w/${lang}/${encodeURIComponent(w)}`;
const unitHref = (lang, k) => `#/u/${lang}/${encodeURIComponent(k)}`;
const fmt = (n) => Number(n).toLocaleString('th-TH');

function toneSyllables(w) {
  if (!w.rn) return null;
  const nums = w.rn.split(/\s+/);
  const marks = (w.r || '').split(/\s+/);
  if (nums.length !== marks.length) return null;
  return marks.map((m, i) => ({ m, t: (nums[i].match(/[1-5]$/) || ['5'])[0] }));
}
function readingHTML(w) {
  const syl = toneSyllables(w);
  if (!syl) return esc(w.r || '');
  return syl.map((s) => `<span class="tone-${s.t}">${esc(s.m)}</span>`).join(' ');
}
function wordHTML(w) {
  const syl = toneSyllables(w);
  const chars = [...w.w];
  if (!syl || syl.length !== chars.length) return esc(w.w);
  return chars.map((c, i) => `<span class="tone-${syl[i].t}">${esc(c)}</span>`).join('');
}
function unitLabel(u) {
  if (u.k === 'affix') return u.t;
  return u.t;
}

/* ------------------------------------------------------------------ */
/* UI helpers                                                          */
/* ------------------------------------------------------------------ */
const $ = (s, r = document) => r.querySelector(s);
const main = $('#main');
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
function speak(text, lang) {
  if (!('speechSynthesis' in window)) { toast('เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANGS[lang].tts;
  u.rate = lang === 'en' ? 0.9 : 0.8;
  const v = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(u.lang));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
const speakBtn = (text, lang) => `<button class="icon-btn speak" data-speak="${esc(text)}" data-lang="${lang}" aria-label="ฟังเสียง ${esc(text)}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg></button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-speak]');
  if (b) speak(b.dataset.speak, b.dataset.lang);
});
function reportHref(lang, w, th) {
  const title = `คำแปลผิด: ${w}`;
  const body = `ภาษา: ${LANGS[lang].name}\nคำ: ${w}\nคำแปลบนเว็บ: ${th}\nคำแปลที่ถูกต้อง: \n\nหน้า: ${location.href}`;
  return `${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
function loading() {
  main.innerHTML = `<div style="display:grid;gap:12px;max-width:520px"><div class="skeleton" style="width:60%"></div><div class="skeleton"></div><div class="skeleton" style="width:80%"></div></div>`;
}
function errorView(msg) {
  main.innerHTML = `<div class="empty"><p>${esc(msg)}</p><p><a class="btn" href="#/">กลับหน้าแรก</a></p></div>`;
}

/* ------------------------------------------------------------------ */
/* header: language select, theme, nav                                 */
/* ------------------------------------------------------------------ */
const langSelect = $('#langSelect');
langSelect.innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v.native} · ${v.name}</option>`).join('');
langSelect.value = state.lang;
langSelect.addEventListener('change', () => {
  state.lang = langSelect.value;
  saveState();
  updateDuePill();
  const r = parseRoute();
  if (r.name === 'word' || r.name === 'unit') location.hash = '#/';
  else render();
});
$('#themeBtn').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  settings.theme = dark ? 'dark' : 'light';
  saveSettings();
});
function applyTones() { document.body.classList.toggle('no-tones', !settings.tones); }
applyTones();

/* ------------------------------------------------------------------ */
/* spaced repetition                                                   */
/* ------------------------------------------------------------------ */
const DAY = 86400000;
const today = () => new Date().toLocaleDateString('en-CA');
const cardId = (lang, w) => lang + ':' + w;
function schedule(s, g, now = Date.now()) {
  s = s ? { ...s } : { i: 0, e: 2.5, r: 0, l: 0 };
  if (g === 1) { s.i = 0; s.e = Math.max(1.3, s.e - 0.2); s.l++; s.d = now + 60e3; }
  else if (s.i === 0) {
    if (g === 2) { s.d = now + 10 * 60e3; }
    else if (g === 3) { s.i = 1; }
    else { s.i = 4; s.e += 0.15; }
  } else {
    if (g === 2) { s.i = Math.max(1, Math.round(s.i * 1.2)); s.e = Math.max(1.3, s.e - 0.15); }
    else if (g === 3) { s.i = Math.max(s.i + 1, Math.round(s.i * s.e)); }
    else { s.i = Math.max(s.i + 2, Math.round(s.i * s.e * 1.3)); s.e += 0.15; }
  }
  if (s.i > 0) s.d = now + s.i * DAY - 3600e3;
  s.r++;
  return s;
}
function ivlText(s, g) {
  const n = schedule(s, g);
  const ms = n.d - Date.now();
  if (ms < 3600e3) return Math.max(1, Math.round(ms / 60e3)) + ' นาที';
  const d = Math.round((ms + 3600e3) / DAY);
  return d < 31 ? d + ' วัน' : Math.round(d / 30) + ' เดือน';
}
function dueCount(lang) {
  const now = Date.now();
  let n = 0;
  for (const [k, s] of Object.entries(srs)) if (k.startsWith(lang + ':') && s.d <= now) n++;
  return n;
}
function updateDuePill() {
  const n = dueCount(state.lang);
  const p = $('#duePill');
  p.hidden = !n;
  p.textContent = n > 99 ? '99+' : n;
}
function markStudyDay() {
  const t = today();
  if (log.days[log.days.length - 1] !== t) log.days.push(t);
  if (log.days.length > 800) log.days = log.days.slice(-800);
}
function streak() {
  const set = new Set(log.days);
  let n = 0;
  const d = new Date();
  if (!set.has(d.toLocaleDateString('en-CA'))) d.setDate(d.getDate() - 1);
  while (set.has(d.toLocaleDateString('en-CA'))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const newToday = (lang) => (log.newByDay[today()] || {})[lang] || 0;

/* ------------------------------------------------------------------ */
/* router                                                              */
/* ------------------------------------------------------------------ */
function parseRoute() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const q = new URLSearchParams(qs || '');
  const p = path.split('/').filter(Boolean).map(decodeURIComponent);
  if (p[0] === 'w' && p[1] in LANGS) return { name: 'word', lang: p[1], id: p.slice(2).join('/'), q };
  if (p[0] === 'u' && p[1] in LANGS) return { name: 'unit', lang: p[1], id: p.slice(2).join('/'), q };
  if (p[0] === 'learn') return { name: 'learn', q };
  if (p[0] === 'progress') return { name: 'progress', q };
  if (p[0] === 'about') return { name: 'about', q };
  return { name: 'home', q };
}
let renderToken = 0;
async function render() {
  const r = parseRoute();
  const token = ++renderToken;
  if ((r.name === 'word' || r.name === 'unit') && r.lang !== state.lang) {
    state.lang = r.lang; langSelect.value = r.lang; saveState(); updateDuePill();
  }
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === r.name || (a.dataset.nav === 'home' && (r.name === 'word' || r.name === 'unit'));
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (session && r.name !== 'learn') endSession(false);
  loading();
  let D;
  try { D = await loadLang(state.lang); } catch (e) { errorView(e.message); return; }
  if (token !== renderToken) return;
  const views = { home: viewHome, word: viewWord, unit: viewUnit, learn: viewLearn, progress: viewProgress, about: viewAbout };
  views[r.name](D, r);
  if (r.name !== 'home' || !r.q.get('q')) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);

/* ------------------------------------------------------------------ */
/* home                                                                */
/* ------------------------------------------------------------------ */
function levelBarHTML(lang) {
  const sys = LANGS[lang].systems;
  const cfg = sysCfg(lang);
  const cur = curLevel(lang);
  const sysSeg = Object.keys(sys).length > 1
    ? `<div class="seg" role="group" aria-label="ระบบระดับ">${Object.entries(sys).map(([k, v]) => `<button data-sys="${k}" aria-pressed="${sysOf(lang) === k}">${v.label}</button>`).join('')}</div>`
    : `<span class="faint" style="font-size:13.5px">${cfg.label}</span>`;
  const chips = cfg.levels.map((l) => {
    const pressed = l === cur;
    const inRange = state.cumulative && l < cur;
    return `<button class="chip ${lvClass(l)} ${inRange ? 'in-range' : ''}" data-level="${l}" aria-pressed="${pressed}" ${cfg.long ? `title="${cfg.long(l)}"` : ''}><span class="sw"></span>${cfg.lab(l)}</button>`;
  }).join('');
  return `<div class="filters">
    ${sysSeg}
    <div class="levelbar" role="group" aria-label="เลือกระดับ">${chips}</div>
    <label class="toggle"><input type="checkbox" id="cumToggle" ${state.cumulative ? 'checked' : ''}> รวมระดับก่อนหน้า</label>
  </div>`;
}
function bindLevelBar(onChange) {
  main.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => {
    state.sys[state.lang] = b.dataset.sys; saveState(); onChange();
  }));
  main.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => {
    state.level[levelKey(state.lang)] = +b.dataset.level; saveState(); onChange();
  }));
  const t = $('#cumToggle', main);
  if (t) t.addEventListener('change', () => { state.cumulative = t.checked; saveState(); onChange(); });
}

function search(D, lang, raw) {
  const q = raw.trim().toLowerCase();
  if (!q) return { words: [], units: [] };
  const qs = stripTones(q).replace(/[\s'·]/g, '');
  const qd = q.replace(/\s/g, '');
  const res = [];
  for (const w of D.words) {
    let s = -1;
    const ww = w.w.toLowerCase();
    if (ww === q || (qs && w.k2 === qs) || (w.k3 && w.k3 === qd)) s = 0;
    else if (ww.startsWith(q) || (qs.length > 1 && w.k2.startsWith(qs)) || (w.k3 && qd.length > 1 && w.k3.startsWith(qd))) s = 1;
    else if ((w.th && w.th.includes(q)) || (q.length > 2 && w.ke.includes(q))) s = w.th && w.th.startsWith(q) ? 2 : 3;
    else if (isHan(q[0]) && ww.includes(q)) s = 2;
    if (s >= 0) res.push([s, wordLevel(lang, w) || 9, w.i]);
  }
  res.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const units = [];
  if (lang === 'en') {
    for (const k of [q, 'a:' + q, 'a:' + q.replace(/^-?/, '-'), 'a:' + q.replace(/-?$/, '-'), 'b:' + q]) if (D.units[k] && !units.includes(k)) units.push(k);
  } else {
    for (const c of [...raw.trim()]) if (isHan(c) || D.units[c]) { if (D.units[c] && !units.includes(c)) units.push(c); }
  }
  return { words: res.slice(0, 60).map((r) => D.words[r[2]]), units: units.slice(0, 6) };
}
function resultHTML(lang, w) {
  const l = wordLevel(lang, w);
  return `<a class="result ${lvClass(l)}" data-lang="${lang}" href="${wordHref(lang, w.w)}">
    <span class="w">${lang === 'en' ? esc(w.w) : wordHTML(w)}</span>
    <span class="r">${lang === 'en' ? `<span class="badge ${lvClass(l)}">${levelLabel(lang, l)}</span>` : readingHTML(w) || '&nbsp;'}</span>
    <span class="m">${esc(w.th || short(w.en, 40))}</span></a>`;
}
function unitChipHTML(lang, D, k) {
  const u = D.units[k];
  const l = unitLevel(lang, D, k);
  const kindName = u.k === 'affix' ? (u.t.endsWith('-') ? 'prefix' : 'suffix') : u.k === 'base' ? 'คำราก' : u.k === 'comp' ? 'ส่วนประกอบ' : LANGS[lang].unitName;
  return `<a class="part ${u.k} ${lvClass(l)}" href="${unitHref(lang, k)}"><span class="g">${esc(unitLabel(u))}</span><span class="pr">${esc(kindName)}${u.r ? ' · ' + esc(u.r) : ''}</span><span class="pm">${esc(u.th || short(u.en, 30) || 'ยังไม่มีคำแปล')}</span></a>`;
}

function viewHome(D, r) {
  const lang = state.lang;
  const L = LANGS[lang];
  const q0 = r.q.get('q') || '';
  const dueN = dueCount(lang);
  main.innerHTML = `
    <section class="hero">
      <div>
        <p class="eyebrow">${L.native} · ${L.name}</p>
        <h1>${lang === 'en' ? 'แยกคำอังกฤษเป็นรากและ prefix/suffix แล้วดูว่าคำไหนเป็นครอบครัวเดียวกัน' : 'ดูว่าคำศัพท์แต่ละคำประกอบจากตัวอักษรอะไร และเชื่อมไปคำไหนได้อีก'}</h1>
      </div>
      <form class="search" role="search" id="searchForm">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="1.8"/></svg>
        <label class="sr" for="q">ค้นหาคำศัพท์</label>
        <input id="q" type="search" autocomplete="off" spellcheck="false" placeholder="ค้นหาคำ ${L.readingName ? L.readingName + ' ' : ''}หรือคำแปลไทย" value="${esc(q0)}">
        <kbd>/</kbd>
      </form>
      <p class="search-hint">${esc(L.hint)}</p>
    </section>
    <div id="searchOut"></div>
    ${dueN ? `<div class="card due-banner"><span>ถึงเวลาทบทวน <b>${fmt(dueN)}</b> ใบ</span><a class="btn primary sm" href="#/learn">ทบทวนเลย</a></div>` : ''}
    <section class="section" id="browse"></section>`;
  const input = $('#q', main);
  const out = $('#searchOut', main);
  const doSearch = () => {
    const v = input.value;
    history.replaceState(null, '', v ? '#/?q=' + encodeURIComponent(v) : '#/');
    if (!v.trim()) { out.innerHTML = ''; return; }
    const { words, units } = search(D, lang, v);
    out.innerHTML = `<section class="section" style="margin-top:20px">
      ${units.length ? `<div class="parts" style="margin-bottom:14px">${units.map((k) => unitChipHTML(lang, D, k)).join('')}</div>` : ''}
      ${words.length ? `<p class="faint" style="font-size:13px;margin:0">${words.length >= 60 ? 'แสดง 60 ผลแรก' : 'พบ ' + words.length + ' คำ'}</p><div class="results">${words.map((w) => resultHTML(lang, w)).join('')}</div>`
        : units.length ? '' : `<div class="empty">ไม่พบคำนี้ใน${L.name} ลองพิมพ์${L.readingName || 'คำ'}หรือคำแปลไทยแบบอื่น</div>`}
    </section>`;
  };
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(doSearch, 120); });
  $('#searchForm', main).addEventListener('submit', (e) => { e.preventDefault(); doSearch(); });
  if (q0) doSearch();
  renderBrowse(D, lang);
}
function renderBrowse(D, lang) {
  const box = $('#browse', main);
  if (!box) return;
  const cfg = sysCfg(lang);
  const words = D.words.filter((w) => inFilter(lang, w));
  words.sort((a, b) => (wordLevel(lang, a) - wordLevel(lang, b)) || a.i - b.i);
  const curLab = state.cumulative ? `${cfg.lab(cfg.levels[0])}–${cfg.lab(curLevel(lang))}` : cfg.lab(curLevel(lang));
  let unitsHTML = '';
  if (lang === 'en') {
    const fam = new Map();
    for (const w of words) { const b = w.u[0]; fam.set(b, (fam.get(b) || 0) + 1); }
    const all = [...fam.keys()].filter((k) => (D.unitWords.get(k) || []).length > 1);
    const affixes = new Map();
    for (const w of words) for (const k of w.u.slice(1)) affixes.set(k, (affixes.get(k) || 0) + 1);
    const affList = [...affixes.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    unitsHTML = `
      <div class="section-head"><h2>prefix และ suffix ที่พบใน ${esc(curLab)}</h2><span class="faint">${affList.length} ตัว</span></div>
      <div class="card grid-wrap">${affList.length ? `<div class="cgrid lat">${affList.map((k) => `<a class="lvc-5" href="${unitHref(lang, k)}" title="${esc(D.units[k].th)}">${esc(D.units[k].t)}</a>`).join('')}</div>` : '<div class="empty">ไม่มีในระดับนี้</div>'}</div>
      <div class="section-head section"><h2>ครอบครัวคำ</h2><span class="faint">${all.length} ครอบครัว</span></div>
      <div class="card grid-wrap" id="unitGrid"></div>`;
    box.innerHTML = levelBarHTML(lang) + `<div class="section">${unitsHTML}</div>` + wordsSection(curLab, words.length);
    fillGrid($('#unitGrid', box), all, (k) => `<a class="${lvClass(unitLevel(lang, D, k))}" href="${unitHref(lang, k)}" title="${esc(D.units[k].th)}">${esc(D.units[k].t)}</a>`, 'cgrid lat');
  } else {
    const seen = new Set();
    const chars = [];
    for (const w of words) for (const c of w.u) if (!seen.has(c)) { seen.add(c); chars.push(c); }
    unitsHTML = `
      <div class="section-head"><h2>${LANGS[lang].unitName}ใน ${esc(curLab)}</h2><span class="faint">${fmt(chars.length)} ตัว · กดเพื่อดูส่วนประกอบ</span></div>
      <div class="card grid-wrap">
        <div class="grid-legend">${cfg.levels.map((l) => `<span class="${lvClass(l)}"><i></i>${cfg.lab(l)}</span>`).join('')}</div>
        <div id="unitGrid"></div>
      </div>`;
    box.innerHTML = levelBarHTML(lang) + `<div class="section">${unitsHTML}</div>` + wordsSection(curLab, words.length);
    fillGrid($('#unitGrid', box), chars, (c) => {
      const u = D.units[c] || {};
      return `<a class="${lvClass(unitLevel(lang, D, c))}" href="${unitHref(lang, c)}" title="${esc((u.r ? u.r + ' · ' : '') + (u.th || short(u.en, 30)))}">${esc(c)}</a>`;
    }, 'cgrid');
  }
  let gridWords = words;
  if (lang === 'ja') {
    const scr = state.jaScript || 'all';
    const counts = { all: words.length, kanji: 0, hira: 0, kata: 0 };
    for (const w of words) counts[jaScript(w.w)]++;
    if (scr !== 'all') gridWords = words.filter((w) => jaScript(w.w) === scr);
    const names = { all: 'ทั้งหมด', kanji: 'มีคันจิ', hira: 'ฮิรางานะล้วน', kata: 'คาตาคานะ (คำยืม)' };
    $('#wordGrid', box).insertAdjacentHTML('beforebegin', `<div class="seg" role="group" aria-label="กรองตามตัวเขียน" style="margin-bottom:12px">${Object.keys(names).map((k) => `<button data-script="${k}" aria-pressed="${scr === k}">${names[k]} <span class="faint">${fmt(counts[k])}</span></button>`).join('')}</div>`);
    box.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => { state.jaScript = b.dataset.script; saveState(); renderBrowse(D, lang); }));
    $('#browse', main).insertAdjacentHTML('beforeend', kanaChartHTML());
  }
  fillGrid($('#wordGrid', box), gridWords, (w) => `<a class="${lvClass(wordLevel(lang, w))}" href="${wordHref(lang, w.w)}" title="${esc((w.r ? w.r + ' · ' : '') + (w.th || ''))}"><span>${lang === 'ja' ? jaWordHTML(w.w) : esc(w.w)}</span></a>`, lang === 'en' ? 'cgrid lat' : 'cgrid words');
  bindLevelBar(() => renderBrowse(D, lang));
}
function kanaChartHTML() {
  const cell = (c) => (c.trim() ? `<a href="#/?q=${encodeURIComponent(c)}" title="ค้นหาคำที่มี ${c}"><span>${c}</span><small>${romaji(c)}</small></a>` : '<span class="kana-gap"></span>');
  const chart = (kata) => [...HIRA_CHART].map((c) => cell(kata && c.trim() ? String.fromCharCode(c.charCodeAt(0) + 0x60) : c)).join('');
  return `<div class="section"><div class="section-head"><h2>ฮิรางานะ และ คาตาคานะ</h2><span class="faint">ตัวอักษรแทนเสียง ไม่มีความหมายในตัว กดเพื่อค้นหาคำที่มีตัวนั้น</span></div>
    <div class="kana-wrap"><div class="card grid-wrap"><h3 style="margin-bottom:10px">ฮิรางานะ <span class="faint" style="font-weight:400;font-size:13px">ใช้กับคำญี่ปุ่นแท้ คำช่วย และท้ายคำกริยา</span></h3><div class="kana-grid">${chart(false)}</div></div>
    <div class="card grid-wrap"><h3 style="margin-bottom:10px">คาตาคานะ <span class="faint" style="font-weight:400;font-size:13px">ใช้กับคำยืมจากภาษาต่างประเทศ</span></h3><div class="kana-grid">${chart(true)}</div></div></div></div>`;
}
const wordsSection = (lab, n) => `<div class="section"><div class="section-head"><h2>คำศัพท์ใน ${esc(lab)}</h2><span class="faint">${fmt(n)} คำ</span></div><div class="card grid-wrap" id="wordGrid"></div></div>`;
function fillGrid(el, items, tpl, cls, step = 360) {
  if (!el) return;
  if (!items.length) { el.innerHTML = '<div class="empty">ไม่มีข้อมูลในระดับนี้</div>'; return; }
  let shown = 0;
  el.innerHTML = `<div class="${cls}"></div><div class="more-row"></div>`;
  const g = el.firstElementChild, more = el.lastElementChild;
  const add = () => {
    g.insertAdjacentHTML('beforeend', items.slice(shown, shown + step).map(tpl).join(''));
    shown = Math.min(items.length, shown + step);
    more.innerHTML = shown < items.length ? `<button class="btn sm">แสดงเพิ่ม (${fmt(items.length - shown)})</button>` : '';
    const b = more.querySelector('button');
    if (b) b.addEventListener('click', add);
  };
  add();
}

/* ------------------------------------------------------------------ */
/* word detail                                                         */
/* ------------------------------------------------------------------ */
function familyHTML(lang, D, key, selfIdx, limit = 40) {
  const ids = (D.unitWords.get(key) || []).filter((i) => i !== selfIdx);
  if (!ids.length) return '<p class="faint" style="margin:0;font-size:14px">ไม่มีคำอื่นในชุดข้อมูลที่ใช้ส่วนนี้</p>';
  const ws = ids.map((i) => D.words[i]);
  ws.sort((a, b) => (inFilter(lang, b) - inFilter(lang, a)) || ((wordLevel(lang, a) || 9) - (wordLevel(lang, b) || 9)) || a.i - b.i);
  const shown = ws.slice(0, limit);
  return `<div class="family">${shown.map((w) => {
    const l = wordLevel(lang, w);
    return `<a class="fw ${lvClass(l)} ${inFilter(lang, w) ? '' : 'out'}" href="${wordHref(lang, w.w)}" title="${esc(levelLabel(lang, l))}">
      <span class="lvdot"></span><span class="${lang === 'en' ? 'fl' : 'fh'}">${esc(w.w)}</span><span class="ft">${esc(w.th || short(w.en))}</span></a>`;
  }).join('')}</div>${ws.length > limit ? `<p style="margin:12px 0 0"><a class="btn sm" href="${unitHref(lang, key)}">ดูทั้งหมด ${fmt(ws.length)} คำ</a></p>` : ''}`;
}
function levelBadges(lang, w) {
  if (lang === 'zh') {
    return `${w.lv ? `<span class="badge ${lvClass(w.lv)}">${LANGS.zh.systems.n.lab(w.lv)}</span>` : ''}${w.lv2 ? ` <span class="tag">HSK 2.0 · ระดับ ${w.lv2}</span>` : ''}`;
  }
  const l = wordLevel(lang, w);
  return `<span class="badge ${lvClass(l)}">${levelLabel(lang, l)}</span>${lang === 'en' ? ` <span class="tag">${EN_BANDS[(l || 1) - 1]}</span>` : ''}`;
}
function viewWord(D, r) {
  const lang = r.lang;
  const idx = D.byW.get(r.id);
  if (idx === undefined) return errorView('ไม่พบคำนี้');
  const w = D.words[idx];
  const isEn = lang === 'en';
  const card = srs[cardId(lang, w.w)];
  const parts = isEn ? enChain(D, w) : lang === 'ja' ? jaParts(D, w) : w.u.map((k) => unitChipHTML(lang, D, k)).join('<span class="plus">+</span>');
  const families = (isEn ? [w.u[0]] : [...new Set(w.u)]).map((k) => {
    const u = D.units[k];
    if (!u) return '';
    return `<div class="family-group"><h3>${isEn ? `ครอบครัวของ <span class="lat" style="font-weight:600;color:var(--ink)">${esc(u.t)}</span>` : `คำที่มี <span class="han">${esc(u.t)}</span>`}
      <a class="btn ghost sm" href="#/learn?u=${encodeURIComponent(k)}">ฝึกกลุ่มนี้</a></h3>${familyHTML(lang, D, k, idx)}</div>`;
  }).join('');
  main.innerHTML = `
    <nav class="crumbs" aria-label="ตำแหน่ง"><a href="#/">${LANGS[lang].native}</a><span>›</span><span>${esc(w.w)}</span></nav>
    <div class="detail">
      <aside class="card word-card ${lvClass(wordLevel(lang, w))}">
        <div class="word-head">
          <div>
            <div class="meta-row" style="margin:0 0 10px">${levelBadges(lang, w)}</div>
            <div class="word-big ${isEn ? 'lat' : ''}">${isEn ? esc(w.w) : lang === 'ja' ? jaWordHTML(w.w) : wordHTML(w)}</div>
            ${w.r ? `<div class="reading ${lang === 'ja' ? 'kana' : ''}">${readingHTML(w)}${lang === 'ja' ? ` <span class="faint lat" style="font-size:15px">${esc(romaji(w.r))}</span>` : ''}</div>` : lang === 'ja' ? `<div class="reading lat faint" style="font-size:16px">${esc(romaji(w.w))}</div>` : ''}
            ${w.tr ? `<div class="trad">ตัวเต็ม ${esc(w.tr)}</div>` : ''}
            ${w.alt ? `<div class="trad">อ่านได้อีกแบบ: ${esc(w.alt.join(', '))}</div>` : ''}
          </div>
          ${speakBtn(w.w, lang)}
        </div>
        <p class="meaning-th">${esc(w.th || 'ยังไม่มีคำแปลไทย')}</p>
        ${w.en ? `<p class="meaning-en" style="margin:0">${esc(w.en)}</p>` : ''}
        ${w.cl ? `<div class="meta-row"><span class="tag">ลักษณนาม: ${esc(w.cl.join(', '))}</span></div>` : ''}
        <div class="actions">
          <button class="btn primary" id="addCard">${card ? 'อยู่ใน flashcard แล้ว' : 'เพิ่มเข้า flashcard'}</button>
          <a class="btn ghost sm" href="${reportHref(lang, w.w, w.th)}" target="_blank" rel="noopener">แจ้งคำแปลผิด</a>
        </div>
        <p class="ai-note" style="margin:14px 0 0">${srcBadge(w.ts || 'g')} ${esc(SRC[w.ts || 'g'][1])}</p>
      </aside>
      <div>
        <section class="panel card" id="sensePanel" hidden>
          <h2>ความหมายตามบริบท</h2>
          <p class="faint" style="font-size:13.5px;margin:-4px 0 12px">คำเดียวใช้ได้หลายความหมาย ดูชนิดคำและตัวอย่างเพื่อเลือกให้ตรงกับประโยค</p>
          <div id="senses"></div>
        </section>
        <div id="sentPanel"></div>
        <section class="panel card">
          <h2>${isEn ? 'แยกเป็นราก' : 'ประกอบจาก'}</h2>
          <div class="parts">${parts}</div>
        </section>
        <section class="panel card graph-panel">
          <div class="graph-head"><h2>แผนที่ความเชื่อมโยง</h2><span class="faint" style="font-size:13px">ลากเพื่อเลื่อน · scroll เพื่อซูม · กดโหนดเพื่อไปต่อ</span></div>
          <svg class="graph" id="graph" role="img" aria-label="กราฟความเชื่อมโยงของ ${esc(w.w)}"></svg>
          ${graphLegend(lang)}
        </section>
        <section class="panel card">
          <h2>${isEn ? 'คำในครอบครัวเดียวกัน' : 'คำในตระกูลเดียวกัน'}</h2>
          ${families || '<p class="faint">ไม่มีคำอื่นที่ใช้รากเดียวกัน</p>'}
        </section>
      </div>
    </div>`;
  main.dataset.word = lang + ':' + w.w;
  loadSenses(lang, idx).then((info) => {
    const box = $('#senses', main);
    if (!box || main.dataset.word !== lang + ':' + w.w) return; // user already moved to another page
    const html = sensesHTML(lang, w, info);
    if (html) { $('#senses', main).innerHTML = html; $('#sensePanel', main).hidden = false; }
    $('#sentPanel', main).outerHTML = sentencesHTML(lang, w, info) || '';
  });
  $('#addCard', main).addEventListener('click', (e) => {
    const id = cardId(lang, w.w);
    if (srs[id]) { toast('คำนี้อยู่ใน flashcard แล้ว'); return; }
    srs[id] = { i: 0, e: 2.5, r: 0, l: 0, d: Date.now() };
    saveSrs();
    e.currentTarget.textContent = 'อยู่ใน flashcard แล้ว';
    toast('เพิ่มแล้ว จะขึ้นในรอบทบทวนถัดไป');
  });
  renderGraph($('#graph', main), buildWordGraph(lang, D, w), (href) => { location.hash = href; });
}
function jaParts(D, w) {
  const runs = [];
  for (const c of w.w) {
    const t = isHan(c) ? 'han' : isHira(c) ? 'hira' : isKata(c) ? 'kata' : 'x';
    if (t === 'x') continue;
    const last = runs[runs.length - 1];
    if (t !== 'han' && last && last.t === t) last.s += c; else runs.push({ t, s: c });
  }
  const sawHan = runs.some((r) => r.t === 'han');
  return runs.map((r, i) => {
    if (r.t === 'han') return unitChipHTML('ja', D, r.s);
    const name = r.t === 'kata' ? 'คาตาคานะ' : sawHan && i > 0 && runs[i - 1].t === 'han' ? 'ฮิรางานะ · ท้ายคำ (โอคุริงานะ)' : 'ฮิรางานะ';
    return `<span class="part kana"><span class="g">${esc(r.s)}</span><span class="pr">${name}</span><span class="pm lat">${esc(romaji(r.s))}</span></span>`;
  }).join('<span class="plus">+</span>');
}
function enChain(D, w) {
  // walk parents: base → +affix → ... → word
  const steps = [];
  let cur = w, guard = 0;
  while (cur && cur.d && guard++ < 6) { steps.unshift({ from: D.words[cur.d[0]], aff: cur.d[1], to: cur }); cur = D.words[cur.d[0]]; }
  if (!steps.length) {
    const fam = (D.unitWords.get(w.u[0]) || []).length;
    return `<p class="muted" style="margin:0;font-size:14.5px">${fam > 1 ? `<b class="lat">${esc(w.w)}</b> เป็นคำราก มีคำที่แตกออกมา ${fam - 1} คำ ด้านล่าง` : 'ไม่มีข้อมูลการแยกรากของคำนี้'}</p>`;
  }
  const lang = 'en';
  let html = unitChipHTML(lang, D, w.u[0]);
  for (const s of steps) {
    html += `<span class="plus">+</span>${unitChipHTML(lang, D, s.aff)}<span class="plus">→</span><a class="part ${lvClass(wordLevel('en', s.to))}" href="${wordHref('en', s.to.w)}"><span class="g lat" style="width:auto;padding:0 10px;font:600 16px var(--font-lat)">${esc(s.to.w)}</span><span class="pr">คำ</span><span class="pm">${esc(s.to.th)}</span></a>`;
  }
  return html;
}
function graphLegend(lang) {
  const cfg = sysCfg(lang);
  return `<div class="graph-legend"><span><i class="gl-r"></i>คำ</span><span><i class="gl-c"></i>${lang === 'en' ? 'ราก / prefix / suffix' : LANGS[lang].unitName + ' / ส่วนประกอบ'}</span>
    <span>สีขอบ = ระดับ</span><span>จาง = อยู่นอกระดับที่เลือก (${esc(state.cumulative ? 'ถึง ' : '')}${esc(cfg.lab(curLevel(lang)))})</span></div>`;
}
function gWord(lang, w, extra = {}) {
  return { id: 'w:' + w.w, kind: 'word', label: w.w, sub: short(w.th || w.en, 12), lv: wordLevel(lang, w), out: !inFilter(lang, w), href: wordHref(lang, w.w), lat: lang === 'en', ...extra };
}
function gUnit(lang, D, k, extra = {}) {
  const u = D.units[k] || { t: k, th: '' };
  return { id: 'u:' + k, kind: 'unit', label: unitLabel(u), sub: short(u.th || u.en, 12), lv: unitLevel(lang, D, k), href: unitHref(lang, k), lat: lang === 'en', ...extra };
}
function pickWords(lang, D, key, exclude, n) {
  const ids = (D.unitWords.get(key) || []).filter((i) => !exclude.has(i));
  const ws = ids.map((i) => D.words[i]);
  ws.sort((a, b) => (inFilter(lang, b) - inFilter(lang, a)) || ((wordLevel(lang, a) || 9) - (wordLevel(lang, b) || 9)) || a.i - b.i);
  return ws.slice(0, n);
}
function buildWordGraph(lang, D, w) {
  const keys = [...new Set(w.u)].filter((k) => D.units[k]);
  const per = Math.max(3, Math.min(9, Math.floor(30 / Math.max(1, keys.length))));
  const used = new Set([w.i]);
  const groups = keys.map((k) => {
    const u = D.units[k];
    const children = [];
    if (lang !== 'en') for (const p of (u.p || []).slice(0, 3)) if (D.units[p]) children.push(gUnit(lang, D, p));
    for (const x of pickWords(lang, D, k, used, per)) { used.add(x.i); children.push(gWord(lang, x)); }
    return { node: gUnit(lang, D, k), children };
  });
  return { center: gWord(lang, w, { center: true, out: false }), groups };
}
function buildUnitGraph(lang, D, k) {
  const u = D.units[k];
  const groups = [];
  for (const p of (u.p || []).slice(0, 4)) {
    if (!D.units[p]) continue;
    groups.push({ node: gUnit(lang, D, p), children: (D.units[p].p || []).slice(0, 3).filter((x) => D.units[x]).map((x) => gUnit(lang, D, x)) });
  }
  const parents = (D.unitParents.get(k) || []).filter((x) => D.units[x] && D.units[x].k === 'char');
  parents.sort((a, b) => (unitLevel(lang, D, a) || 9) - (unitLevel(lang, D, b) || 9));
  for (const p of parents.slice(0, 5)) groups.push({ node: gUnit(lang, D, p), children: pickWords(lang, D, p, new Set(), 2).map((x) => gWord(lang, x)) });
  const direct = pickWords(lang, D, k, new Set(), groups.length ? 10 : 16);
  for (const x of direct) groups.push({ node: gWord(lang, x), children: [] });
  return { center: gUnit(lang, D, k, { center: true, out: false }), groups };
}

/* ------------------------------------------------------------------ */
/* unit detail                                                         */
/* ------------------------------------------------------------------ */
const ETY = {
  pictophonetic: 'ตัวอักษรผสมความหมายกับเสียง (形声)',
  ideographic: 'ตัวอักษรรวมความหมาย (会意)',
  pictographic: 'ตัวอักษรภาพ (象形)',
};
function treeHTML(lang, D, k, depth = 0, seen = new Set()) {
  const u = D.units[k];
  if (!u || seen.has(k) || depth > 4) return '';
  seen.add(k);
  const kids = (u.p || []).filter((p) => D.units[p]);
  return `<li><a href="${unitHref(lang, k)}"><span class="han">${esc(u.t)}</span><span class="faint" style="font-size:13.5px">${esc(u.r || '')} ${esc(u.th || short(u.en, 24))}</span></a>
    ${kids.length ? `<ul>${kids.map((p) => treeHTML(lang, D, p, depth + 1, seen)).join('')}</ul>` : ''}</li>`;
}
function viewUnit(D, r) {
  const lang = r.lang;
  const k = r.id;
  const u = D.units[k];
  if (!u) return errorView('ไม่พบรากนี้');
  const isEn = lang === 'en';
  const l = unitLevel(lang, D, k);
  const kindName = u.k === 'affix' ? (u.t.endsWith('-') ? 'prefix (ส่วนหน้า)' : 'suffix (ส่วนท้าย)') : u.k === 'base' ? 'คำราก' : u.k === 'comp' ? 'ส่วนประกอบ' : LANGS[lang].unitName;
  const nWords = (D.unitWords.get(k) || []).length;
  const parents = (D.unitParents.get(k) || []).filter((x) => D.units[x]);
  parents.sort((a, b) => (unitLevel(lang, D, a) || 9) - (unitLevel(lang, D, b) || 9));
  const ety = u.et ? `<section class="panel card"><h2>ที่มาของตัวอักษร</h2><p class="ety" style="margin:0"><b>${esc(ETY[u.et] || u.et)}</b>
      ${u.se ? `<br>ส่วนที่บอกความหมาย: <a href="${unitHref(lang, u.se)}" class="han" style="font-size:20px">${esc(u.se)}</a> ${esc(D.units[u.se]?.th || '')}` : ''}
      ${u.ph ? `<br>ส่วนที่บอกเสียง: <a href="${unitHref(lang, u.ph)}" class="han" style="font-size:20px">${esc(u.ph)}</a> ${esc(D.units[u.ph]?.r || '')}` : ''}
      ${u.eh ? `<br><span class="faint">${esc(u.eh)}</span>` : ''}</p></section>` : '';
  main.innerHTML = `
    <nav class="crumbs" aria-label="ตำแหน่ง"><a href="#/">${LANGS[lang].native}</a><span>›</span><span>${esc(kindName)}</span><span>›</span><span>${esc(u.t)}</span></nav>
    <div class="detail">
      <aside class="card word-card ${lvClass(l)}">
        <div class="word-head">
          <div>
            <div class="meta-row" style="margin:0 0 10px"><span class="tag">${esc(kindName)}</span>${l ? `<span class="badge ${lvClass(l)}">${levelLabel(lang, l)}</span>` : ''}</div>
            <div class="word-big ${isEn ? 'lat' : ''}">${esc(u.t)}</div>
            ${u.r ? `<div class="reading">${esc(u.r)}</div>` : ''}
          </div>
          ${u.k !== 'affix' && u.k !== 'comp' ? speakBtn(u.t, lang) : ''}
        </div>
        <p class="meaning-th">${esc(u.th || 'ยังไม่มีคำแปลไทย')}</p>
        ${u.en ? `<p class="meaning-en" style="margin:0">${esc(u.en)}</p>` : ''}
        <div class="meta-row"><span class="tag">ใช้ใน ${fmt(nWords)} คำ</span>${parents.length ? `<span class="tag">อยู่ใน ${fmt(parents.length)} ${LANGS[lang].unitName}</span>` : ''}</div>
        <div class="actions">${nWords ? `<a class="btn primary" href="#/learn?u=${encodeURIComponent(k)}">ฝึกกลุ่มนี้ (${fmt(nWords)} คำ)</a>` : ''}</div>
        ${!isEn && !LANGS[lang].unitFixed ? `<div class="stroke-box" id="strokes" style="margin-top:20px"></div><p class="faint" style="font-size:12.5px;margin:6px 0 0">กดที่ช่องเพื่อดูลำดับขีดอีกครั้ง</p>` : ''}
      </aside>
      <div>
        ${!isEn && (u.p || []).length ? `<section class="panel card"><h2>แยกส่วนประกอบ</h2><div class="tree"><ul>${treeHTML(lang, D, k)}</ul></div></section>` : ''}
        ${ety}
        <section class="panel card graph-panel">
          <div class="graph-head"><h2>แผนที่ความเชื่อมโยง</h2><span class="faint" style="font-size:13px">ลากเพื่อเลื่อน · scroll เพื่อซูม</span></div>
          <svg class="graph" id="graph" role="img" aria-label="กราฟของ ${esc(u.t)}"></svg>
          ${graphLegend(lang)}
        </section>
        ${parents.length ? `<section class="panel card"><h2>${LANGS[lang].unitName}ที่มี ${esc(u.t)} อยู่ข้างใน</h2><div class="family">${parents.slice(0, 80).map((p) => {
          const pu = D.units[p]; const pl = unitLevel(lang, D, p);
          return `<a class="fw ${lvClass(pl)} ${pl ? '' : 'out'}" href="${unitHref(lang, p)}"><span class="lvdot"></span><span class="fh">${esc(pu.t)}</span><span class="ft">${esc(pu.th || short(pu.en))}</span></a>`;
        }).join('')}</div></section>` : ''}
        <section class="panel card"><h2>คำที่ใช้ ${esc(u.t)}</h2>${familyHTML(lang, D, k, -1, 200)}</section>
      </div>
    </div>`;
  renderGraph($('#graph', main), buildUnitGraph(lang, D, k), (href) => { location.hash = href; });
  const sb = $('#strokes', main);
  if (sb && window.HanziWriter && [...u.t].length === 1 && isHan(u.t)) {
    const div = document.createElement('div');
    div.className = 'sb';
    sb.appendChild(div);
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim();
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    try {
      const hw = HanziWriter.create(div, u.t, {
        width: 120, height: 120, padding: 8, strokeColor: ink, radicalColor: acc, outlineColor: 'rgba(140,133,122,.25)',
        delayBetweenStrokes: 180, strokeAnimationSpeed: 1.2, showCharacter: false,
        onLoadCharDataError: () => { sb.innerHTML = '<p class="faint" style="font-size:13px;margin:0">ไม่มีข้อมูลลำดับขีดของตัวนี้</p>'; sb.nextElementSibling?.remove(); },
      });
      hw.animateCharacter();
      div.addEventListener('click', () => hw.animateCharacter());
    } catch { sb.remove(); }
  } else if (sb) { sb.nextElementSibling?.remove(); sb.remove(); }
}

/* ------------------------------------------------------------------ */
/* learn                                                               */
/* ------------------------------------------------------------------ */
let session = null;
function deckFor(D, lang, unitKey) {
  if (unitKey && D.units[unitKey]) return (D.unitWords.get(unitKey) || []).map((i) => D.words[i]);
  return D.words.filter((w) => inFilter(lang, w)).sort((a, b) => (wordLevel(lang, a) - wordLevel(lang, b)) || a.i - b.i);
}
function viewLearn(D, r) {
  const lang = state.lang;
  const unitKey = r.q.get('u');
  const deck = deckFor(D, lang, unitKey);
  const deckSet = new Set(deck.map((w) => w.w));
  const now = Date.now();
  const due = Object.entries(srs).filter(([k, s]) => k.startsWith(lang + ':') && s.d <= now).map(([k]) => k.slice(lang.length + 1));
  const dueInDeck = unitKey ? due.filter((w) => deckSet.has(w)) : due;
  const newLeft = Math.max(0, settings.newPerDay - newToday(lang));
  const fresh = deck.filter((w) => !srs[cardId(lang, w.w)]);
  const learned = Object.keys(srs).filter((k) => k.startsWith(lang + ':')).length;
  const u = unitKey ? D.units[unitKey] : null;
  const cfg = sysCfg(lang);
  const deckName = u ? `ตระกูล ${u.t}` : state.cumulative ? `${cfg.lab(cfg.levels[0])}–${cfg.lab(curLevel(lang))}` : cfg.lab(curLevel(lang));
  const modes = [['front', lang === 'en' ? 'อังกฤษ → ไทย' : `${LANGS[lang].native} → ไทย`], ['back', lang === 'en' ? 'ไทย → อังกฤษ' : `ไทย → ${LANGS[lang].native}`], ['type', lang === 'en' ? 'พิมพ์คำอังกฤษ' : `พิมพ์${LANGS[lang].readingName}`]];
  if (lang !== 'ja') modes.push(['cloze', 'เติมคำในประโยค']);
  main.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Flashcard · Active recall</p><h1 style="font-size:28px">ฝึก ${esc(deckName)}</h1></div>
      ${u ? `<a class="btn ghost sm" href="#/learn">กลับไปชุดตามระดับ</a>` : ''}</div>
    <div class="learn-setup">
      <section class="card">
        <h2>วันนี้</h2>
        <div class="stat-row">
          <div class="stat"><b>${fmt(dueInDeck.length)}</b><span>ต้องทบทวน</span></div>
          <div class="stat"><b>${fmt(Math.min(newLeft, fresh.length))}</b><span>คำใหม่ (เหลือโควตา ${newLeft}/${settings.newPerDay})</span></div>
          <div class="stat"><b>${fmt(streak())}</b><span>วันติดต่อกัน</span></div>
        </div>
        <p class="eyebrow">รูปแบบการ์ด</p>
        <div class="seg" role="group" aria-label="รูปแบบการ์ด" id="modeSeg">${modes.map(([k, v]) => `<button data-mode="${k}" aria-pressed="${state.mode === k}">${v}</button>`).join('')}</div>
        <div style="margin-top:20px;display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn primary" id="startBtn" ${dueInDeck.length + Math.min(newLeft, fresh.length) ? '' : 'disabled'}>เริ่มฝึก</button>
          ${!dueInDeck.length && !Math.min(newLeft, fresh.length) ? `<span class="muted" style="align-self:center;font-size:14px">${fresh.length ? 'ครบโควตาคำใหม่วันนี้แล้ว' : 'ชุดนี้เรียนครบแล้ว'} กลับมาใหม่พรุ่งนี้</span>` : ''}
        </div>
        ${!u ? `<div style="margin-top:22px">${levelBarHTML(lang)}</div>` : ''}
      </section>
      <section class="card">
        <h2>วิธีฝึก</h2>
        <p class="muted" style="font-size:14.5px">นึกคำตอบในหัวก่อน แล้วค่อยเปิดดู จากนั้นให้คะแนนตามความจริง ระบบจะเลื่อนวันทบทวนให้ คำที่จำได้ดีจะเว้นนานขึ้น คำที่ลืมจะวนกลับมาเร็ว</p>
        <div class="opt">
          <label class="row">คำใหม่ต่อวัน <input type="number" id="npd" min="0" max="200" value="${settings.newPerDay}"></label>
          <label class="row">สีวรรณยุกต์ <span class="toggle"><input type="checkbox" id="toneT" ${settings.tones ? 'checked' : ''}></span></label>
        </div>
        <p class="faint" style="font-size:13px;margin-top:16px">คีย์ลัด: Space = เปิดคำตอบ · 1–4 = ให้คะแนน · คำที่เรียนแล้วทั้งหมด ${fmt(learned)} คำ</p>
      </section>
    </div>`;
  main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { state.mode = b.dataset.mode; saveState(); viewLearn(D, r); }));
  $('#npd', main).addEventListener('change', (e) => { settings.newPerDay = Math.max(0, Math.min(200, +e.target.value || 0)); saveSettings(); viewLearn(D, r); });
  $('#toneT', main).addEventListener('change', (e) => { settings.tones = e.target.checked; saveSettings(); applyTones(); });
  if (!u) bindLevelBar(() => viewLearn(D, r));
  $('#startBtn', main).addEventListener('click', () => {
    const newOnes = fresh.slice(0, newLeft).map((w) => w.w);
    const dueOnes = dueInDeck.slice().sort(() => Math.random() - 0.5);
    const queue = [];
    while (dueOnes.length || newOnes.length) {
      for (let i = 0; i < 3 && dueOnes.length; i++) queue.push(dueOnes.shift());
      if (newOnes.length) queue.push(newOnes.shift());
    }
    session = { D, lang, queue, total: queue.length, done: 0, revealed: false, typed: null, r };
    renderCard();
  });
}
function renderCard() {
  const s = session;
  if (!s) return;
  if (!s.queue.length) return endSession(true);
  const w = s.D.words[s.D.byW.get(s.queue[0])];
  if (!w) { s.queue.shift(); return renderCard(); }
  const lang = s.lang;
  const st = srs[cardId(lang, w.w)];
  const isEn = lang === 'en';
  let mode = state.mode === 'cloze' && lang === 'ja' ? 'front' : state.mode;
  if (mode === 'cloze') {
    if (s.clozeFor !== w.w) {
      s.clozeFor = w.w;
      s.cloze = undefined;
      makeCloze(s.D, lang, w).then((c) => { if (session === s && s.clozeFor === w.w) { s.cloze = c; renderCard(); } });
    }
    if (s.cloze === undefined) { main.innerHTML = loading(); return; }
    if (!s.cloze) mode = 'front'; // no sentence for this word: fall back to a plain card
  }
  const l = wordLevel(lang, w);
  const frontWord = `<div class="front ${isEn ? 'lat' : 'han'}">${isEn ? esc(w.w) : wordHTML(w)}</div>`;
  const c = mode === 'cloze' ? s.cloze : null;
  const front = c
    ? `<div class="cloze ${isEn ? 'lat' : 'han'}">${clozeHTML(c, s.revealed, s.typed)}</div>${c.th ? `<p class="cloze-th">${esc(c.th)} ${c.m ? machineTag : ''}</p>` : ''}`
    : mode === 'back' ? `<div class="front th">${esc(w.th || w.en)}</div>` : frontWord;
  const parts = isEn ? '' : `<div class="faint" style="font-size:14px">${w.u.map((k) => `${esc(k)} ${esc(short(s.D.units[k]?.th || '', 10))}`).join(' · ')}</div>`;
  const back = `<div class="back">
    ${mode === 'back' || mode === 'cloze' ? frontWord : ''}
    ${w.r ? `<div class="reading ${lang === 'ja' ? 'kana' : ''}">${readingHTML(w)}</div>` : ''}
    ${mode !== 'back' ? `<div style="font-size:20px;font-weight:500">${esc(w.th || 'ยังไม่มีคำแปลไทย')}</div>` : ''}
    ${w.en && !isEn ? `<div class="meaning-en">${esc(short(w.en, 60))}</div>` : ''}
    ${parts}
    <div style="display:flex;gap:8px;margin-top:6px">${speakBtn(w.w, lang)}<a class="btn ghost sm" href="${wordHref(lang, w.w)}" target="_blank" rel="noopener">ดูรากศัพท์</a></div>
  </div>`;
  const grades = [[1, 'ลืม'], [2, 'ยาก'], [3, 'จำได้'], [4, 'ง่าย']];
  main.innerHTML = `
    <div class="session">
      <div class="session-top"><button class="btn ghost sm" id="quit">✕ จบ</button><div class="progress"><i style="width:${(s.done / Math.max(1, s.total)) * 100}%"></i></div><span class="lat">${s.done}/${s.total}</span></div>
      <article class="card flash">
        <span class="badge ${lvClass(l)} lvtag">${levelLabel(lang, l)}</span>
        <span class="kind">${st ? 'ทบทวน' : 'คำใหม่'}</span>
        ${front}
        ${s.revealed ? back : ''}
      </article>
      ${s.revealed
        ? `<div class="grades">${grades.map(([g, t]) => `<button class="g${g}" data-g="${g}" ${s.typed && ((s.typed.ok && g === 3) || (!s.typed.ok && g === 1)) ? 'style="outline:2px solid var(--focus)"' : ''}><b>${t}</b><span>${ivlText(st, g)}</span></button>`).join('')}</div>`
        : c
          ? `<div class="choices">${c.opts.map((o, i) => `<button class="btn choice ${isEn ? 'lat' : 'han'}" data-pick="${i}"><span class="lat faint">${i + 1}</span> ${esc(o.w)}</button>`).join('')}</div>`
          : mode === 'type'
          ? `<form class="typein" id="typeForm"><input id="typeIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${isEn ? 'พิมพ์คำนี้เป็นภาษาอังกฤษ' : lang === 'zh' ? 'พิมพ์พินอิน เช่น xuesheng หรือ xue2sheng1' : 'พิมพ์คำอ่านเป็นคานะ'}"><button class="btn primary">ตรวจ</button></form>`
          : `<button class="btn primary reveal" id="reveal">เปิดคำตอบ</button>`}
      ${state.mode === 'cloze' && !c && !s.revealed ? '<p class="kbd-hint">คำนี้ยังไม่มีประโยคตัวอย่าง จึงใช้การ์ดแบบปกติ</p>' : ''}
      ${s.typed ? `<p class="kbd-hint" style="color:${s.typed.ok ? 'var(--good)' : 'var(--bad)'}">${s.typed.ok ? 'ถูกต้อง' : 'ยังไม่ถูก คุณตอบ: ' + esc(s.typed.v)}</p>` : `<p class="kbd-hint">${c && !s.revealed ? 'กด 1–4 เพื่อเลือกคำที่หายไป' : 'Space เปิดคำตอบ · 1 ลืม · 2 ยาก · 3 จำได้ · 4 ง่าย'}</p>`}
    </div>`;
  if (mode === 'type' && isEn && !s.revealed) {
    // English typing mode shows the Thai meaning as the prompt
    main.querySelector('.flash .front').outerHTML = `<div class="front th">${esc(w.th)}</div>`;
  }
  $('#quit', main).addEventListener('click', () => endSession(true));
  const rv = $('#reveal', main);
  if (rv) rv.addEventListener('click', reveal);
  const tf = $('#typeForm', main);
  if (tf) {
    const inp = $('#typeIn', main);
    inp.focus();
    tf.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = inp.value.trim();
      if (!v) return;
      s.typed = { v, ok: checkTyped(lang, w, v) };
      reveal();
    });
  }
  main.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => grade(+b.dataset.g)));
  main.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => pick(+b.dataset.pick)));
}
function pick(i) {
  const s = session;
  if (!s || s.revealed || !s.cloze) return;
  const o = s.cloze.opts[i];
  if (!o) return;
  s.typed = { v: o.w, ok: o.ok };
  reveal();
}
// one sentence with the word blanked out, plus three wrong choices of the same level and length
async function makeCloze(D, lang, w) {
  const info = await loadSenses(lang, w.i);
  if (!info) return null;
  const re = lang === 'en' ? new RegExp(`\\b${escRe(w.w)}[a-z]*`, 'i') : null;
  const has = (t) => (re ? re.test(t) : t.includes(w.w) && [...t].length > [...w.w].length + 1);
  const cands = [];
  for (const x of info.x || []) if (has(x.t)) cands.push({ t: x.t, th: x.th || '', m: x.m });
  for (const se of info.s || []) if (se.ex && has(se.ex.t)) cands.push({ t: se.ex.t, th: se.ex.th || se.ex.en || '', m: se.ex.m });
  if (!cands.length) return null;
  const pickC = cands[Math.floor(Math.random() * cands.length)];
  const m = re ? pickC.t.match(re) : null;
  const hitText = m ? m[0] : w.w;
  const at = m ? m.index : pickC.t.indexOf(w.w);
  const lv = wordLevel(lang, w);
  const len = [...w.w].length;
  const near = (x) => x.w !== w.w && !pickC.t.includes(x.w) && (lang === 'en' ? Math.abs(x.w.length - w.w.length) <= 3 : [...x.w].length === len);
  let pool = D.words.filter((x) => wordLevel(lang, x) === lv && near(x));
  if (pool.length < 3) pool = D.words.filter(near);
  const wrong = [];
  while (wrong.length < 3 && pool.length) wrong.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
  const opts = [{ w: w.w, ok: true }, ...wrong.map((x) => ({ w: x.w, ok: false }))].sort(() => Math.random() - 0.5);
  return { before: pickC.t.slice(0, at), hit: hitText, after: pickC.t.slice(at + hitText.length), th: pickC.th, m: pickC.m, opts };
}
function clozeHTML(c, revealed, typed) {
  const gap = revealed
    ? `<mark class="${typed && !typed.ok ? 'miss' : ''}">${esc(c.hit)}</mark>`
    : `<span class="gap">${'＿'.repeat(Math.max(2, [...c.hit].length))}</span>`;
  return esc(c.before) + gap + esc(c.after);
}
function checkTyped(lang, w, v) {
  const n = (x) => stripTones(x).replace(/[\s'·\-]/g, '');
  if (lang === 'en') return v.toLowerCase() === w.w.toLowerCase();
  if (lang === 'zh') return n(v) === w.k2 || v.toLowerCase().replace(/\s/g, '') === w.k3 || n(v).replace(/\d/g, '') === w.k2;
  return v.replace(/\s/g, '') === (w.r || w.w) || v === w.w;
}
function reveal() { if (!session) return; session.revealed = true; renderCard(); }
function grade(g) {
  const s = session;
  if (!s || !s.revealed) return;
  const lang = s.lang;
  const wv = s.queue.shift();
  const id = cardId(lang, wv);
  const before = srs[id];
  if (!before || before.r === 0) {
    const t = today();
    log.newByDay = { [t]: log.newByDay[t] || {} };
    if (!before) log.newByDay[t][lang] = (log.newByDay[t][lang] || 0) + 1;
  }
  srs[id] = schedule(before, g);
  markStudyDay();
  saveSrs();
  if (g === 1 || (g === 2 && srs[id].i === 0)) s.queue.splice(Math.min(3, s.queue.length), 0, wv);
  else s.done++;
  s.total = s.done + s.queue.length;
  s.revealed = false;
  s.typed = null;
  s.clozeFor = null;
  renderCard();
}
function endSession(show) {
  const s = session;
  session = null;
  if (!show || !s) return;
  main.innerHTML = `<div class="card done session"><p class="eyebrow">จบรอบนี้แล้ว</p><div class="big">${s.done}</div><p class="muted">ใบที่ผ่านในรอบนี้ · เรียนต่อเนื่อง ${streak()} วัน</p>
    <div style="display:flex;gap:10px;justify-content:center;margin-top:18px"><a class="btn" href="#/progress">ดูความคืบหน้า</a><a class="btn primary" href="#/">สำรวจคำต่อ</a></div></div>`;
}
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
    const q = $('#q');
    if (q) { e.preventDefault(); q.focus(); }
  }
  if (!session) return;
  if (document.activeElement?.tagName === 'INPUT') return;
  if (!session.revealed && session.cloze && state.mode === 'cloze' && /^[1-4]$/.test(e.key)) { pick(+e.key - 1); return; }
  if ((e.key === ' ' || e.key === 'Enter') && !session.revealed && !(session.cloze && state.mode === 'cloze')) { e.preventDefault(); reveal(); }
  else if (session.revealed && /^[1-4]$/.test(e.key)) grade(+e.key);
});

/* ------------------------------------------------------------------ */
/* progress                                                            */
/* ------------------------------------------------------------------ */
function viewProgress(D) {
  const lang = state.lang;
  const cfg = sysCfg(lang);
  const now = Date.now();
  let learning = 0, mastered = 0;
  for (const [k, s] of Object.entries(srs)) if (k.startsWith(lang + ':')) { if (s.i >= 21) mastered++; else learning++; }
  main.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">${LANGS[lang].native} · ${cfg.label}</p><h1 style="font-size:28px">แผนที่ความคืบหน้า</h1></div>
      ${Object.keys(LANGS[lang].systems).length > 1 ? `<div class="seg" role="group">${Object.entries(LANGS[lang].systems).map(([k, v]) => `<button data-sys="${k}" aria-pressed="${sysOf(lang) === k}">${v.label}</button>`).join('')}</div>` : ''}</div>
    <div class="card" style="padding:20px 22px">
      <div class="stat-row" style="margin-top:0">
        <div class="stat"><b>${fmt(streak())}</b><span>วันติดต่อกัน</span></div>
        <div class="stat"><b>${fmt(learning)}</b><span>กำลังจำ</span></div>
        <div class="stat"><b>${fmt(mastered)}</b><span>จำได้แน่น (เว้น 21 วันขึ้นไป)</span></div>
        <div class="stat"><b>${fmt(dueCount(lang))}</b><span>ต้องทบทวนตอนนี้</span></div>
      </div>
      <div><span class="legend-sq"><i style="background:var(--surface-2);outline:1px solid var(--line)"></i>ยังไม่เรียน</span><span class="legend-sq"><i style="background:var(--lv2);opacity:.45"></i>กำลังจำ</span><span class="legend-sq"><i style="background:var(--lv2)"></i>จำได้แน่น</span><span class="faint" style="font-size:13px">แต่ละช่องคือหนึ่งคำ กดเพื่อเปิดคำนั้น</span></div>
      <div id="pmaps"></div>
    </div>`;
  main.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { state.sys[lang] = b.dataset.sys; saveState(); viewProgress(D); }));
  const box = $('#pmaps', main);
  const css = getComputedStyle(document.documentElement);
  const empty = css.getPropertyValue('--surface-2').trim();
  for (const l of cfg.levels) {
    const ws = D.words.filter((w) => wordLevel(lang, w) === l);
    if (!ws.length) continue;
    let nl = 0, nm = 0;
    for (const w of ws) { const s = srs[cardId(lang, w.w)]; if (s) { if (s.i >= 21) nm++; else nl++; } }
    const sec = document.createElement('div');
    sec.className = 'pmap-level';
    sec.innerHTML = `<h3><span class="badge ${lvClass(l)}">${cfg.lab(l)}</span><span class="faint">${fmt(nm)} แน่น · ${fmt(nl)} กำลังจำ · ทั้งหมด ${fmt(ws.length)}</span></h3><canvas class="pmap" aria-label="ความคืบหน้า ${cfg.lab(l)}"></canvas>`;
    box.appendChild(sec);
    const cv = sec.querySelector('canvas');
    const color = css.getPropertyValue('--lv' + Math.min(l, 7)).trim();
    const draw = () => {
      const W = box.clientWidth;
      const cell = 11, gap = 2, cols = Math.max(10, Math.floor((W + gap) / (cell + gap)));
      const rows = Math.ceil(ws.length / cols);
      const dpr = devicePixelRatio || 1;
      cv.width = W * dpr; cv.height = (rows * (cell + gap)) * dpr;
      cv.style.height = rows * (cell + gap) + 'px';
      const c = cv.getContext('2d');
      c.scale(dpr, dpr);
      ws.forEach((w, i) => {
        const s = srs[cardId(lang, w.w)];
        c.globalAlpha = 1;
        c.fillStyle = s ? color : empty;
        if (s && s.i < 21) c.globalAlpha = 0.45;
        const x = (i % cols) * (cell + gap), y = Math.floor(i / cols) * (cell + gap);
        c.beginPath();
        c.roundRect ? c.roundRect(x, y, cell, cell, 2.5) : c.rect(x, y, cell, cell);
        c.fill();
      });
      cv.onclick = (e) => {
        const rc = cv.getBoundingClientRect();
        const i = Math.floor((e.clientY - rc.top) / (cell + gap)) * cols + Math.floor((e.clientX - rc.left) / (cell + gap));
        if (ws[i]) location.hash = wordHref(lang, ws[i].w);
      };
      cv.onmousemove = (e) => {
        const rc = cv.getBoundingClientRect();
        const i = Math.floor((e.clientY - rc.top) / (cell + gap)) * cols + Math.floor((e.clientX - rc.left) / (cell + gap));
        cv.title = ws[i] ? `${ws[i].w} ${ws[i].th || ''}` : '';
      };
    };
    draw();
    new ResizeObserver(() => draw()).observe(box);
  }
}

/* ------------------------------------------------------------------ */
/* about + settings                                                    */
/* ------------------------------------------------------------------ */
function viewAbout() {
  const total = Object.keys(srs).length;
  main.innerHTML = `
    <div class="prose">
      <p class="eyebrow">เกี่ยวกับ Rootmap</p>
      <h1 style="font-size:30px">รู้จักรากของคำ แล้วคำใหม่จะเดาได้ง่ายขึ้น</h1>
      <p>คำศัพท์ส่วนใหญ่สร้างจากชิ้นส่วนที่ใช้ซ้ำ เช่น 学 อยู่ใน 学生, 学校, 大学 และ 氵 (น้ำ) อยู่ใน 河, 海, 洗 ส่วนในภาษาอังกฤษ -ness, un- และ -able ก็ใช้ซ้ำในหลายร้อยคำ ถ้ารู้จักชิ้นส่วนเหล่านี้ คำใหม่จะเดาและจำได้ง่ายขึ้น</p>
      <h2>ใช้อย่างไร</h2>
      <ul>
        <li><b>สำรวจ</b>: ค้นหาคำหรือเลือกระดับ แล้วกดคำเพื่อดูว่าประกอบจากอะไร และเชื่อมไปคำไหนได้อีก</li>
        <li><b>ฝึก</b>: flashcard แบบ spaced repetition เลือกชุดตามระดับหรือตามตระกูลคำ</li>
        <li><b>ความคืบหน้า</b>: ตารางคำทั้งหมด ช่องเข้มคือคำที่จำได้แล้ว</li>
      </ul>
      <h2>ข้อมูลและความเป็นส่วนตัว</h2>
      <p>ไม่ต้องสมัคร ไม่มี cookie ไม่มีระบบติดตาม ความคืบหน้าทั้งหมดเก็บในเบราว์เซอร์ของคุณเท่านั้น ตัวเลขผู้ออนไลน์นับแท็บที่ส่งสัญญาณมาใน 50 วินาทีล่าสุด สัญญาณมีแค่รหัสสุ่ม ไม่มีข้อมูลส่วนตัว</p>
      <p>คำแปลไทยมีสามแหล่ง และทุกคำบอกแหล่งไว้: Wiktionary ภาษาไทยซึ่งคนเขียน, Claude ที่เขียนแยกทีละความหมายสำหรับคำจีน HSK 1–3 ที่ Wiktionary ยังไม่มี และ Google Translate สำหรับคำที่เหลือ สองแหล่งหลังยังไม่มีคนตรวจ ถ้าเจอคำแปลผิด กด "แจ้งคำแปลผิด" ในหน้าคำนั้น ระบบจะเปิด GitHub issue ให้</p><p>ระดับคำภาษาอังกฤษแบ่งตามลำดับความถี่จากคำบรรยายภาพยนตร์ (OpenSubtitles) เช่น Lv 1 คือ 1,000 คำที่พบบ่อยที่สุด</p>
      <h2>ตั้งค่า</h2>
    </div>
    <div class="card settings">
      <label class="row">โหมดมืด <span class="toggle"><input type="checkbox" id="setDark" ${document.documentElement.dataset.theme === 'dark' ? 'checked' : ''}></span></label>
      <label class="row">สีวรรณยุกต์ (จีน) <span class="toggle"><input type="checkbox" id="setTone" ${settings.tones ? 'checked' : ''}></span></label>
      <label class="row">คำใหม่ต่อวัน <input type="number" id="setNpd" min="0" max="200" value="${settings.newPerDay}" style="width:72px;padding:6px 8px;border-radius:8px;border:1px solid var(--line-2);background:var(--surface);text-align:center"></label>
      <div class="row"><span>ข้อมูลการเรียน (${fmt(total)} การ์ด)</span><span style="display:flex;gap:8px"><button class="btn sm" id="exp">Export</button><label class="btn sm">Import<input type="file" id="imp" accept="application/json" hidden></label></span></div>
      <div class="row"><span class="muted">ล้างความคืบหน้าทั้งหมด</span><button class="btn sm" id="reset">ล้าง</button></div>
    </div>
    <div class="prose"><h2>แหล่งข้อมูล</h2>
      <ul>
        <li>คำศัพท์ HSK 2.0/3.0: <a href="https://github.com/drkameleon/complete-hsk-vocabulary" target="_blank" rel="noopener">complete-hsk-vocabulary</a> (MIT)</li>
        <li>ส่วนประกอบตัวอักษร: <a href="https://github.com/skishore/makemeahanzi" target="_blank" rel="noopener">Make Me a Hanzi</a> (LGPL-3.0, Arphic Public License) · ลำดับขีด: <a href="https://hanziwriter.org" target="_blank" rel="noopener">Hanzi Writer</a></li>
        <li>คำศัพท์ JLPT: <a href="https://github.com/jamsinclair/open-anki-jlpt-decks" target="_blank" rel="noopener">open-anki-jlpt-decks</a> (MIT, ข้อมูลจาก tanos.co.uk)</li>
        <li>การแยกรากคำอังกฤษ: <a href="https://github.com/kbatsuren/MorphyNet" target="_blank" rel="noopener">MorphyNet</a> (CC BY-SA 3.0) · ความถี่คำ: <a href="https://github.com/hermitdave/FrequencyWords" target="_blank" rel="noopener">FrequencyWords</a> (CC BY-SA 4.0)</li>
        <li>source code: <a href="${REPO}" target="_blank" rel="noopener">GitHub</a></li>
      </ul></div>`;
  $('#setDark', main).addEventListener('change', (e) => { document.documentElement.dataset.theme = e.target.checked ? 'dark' : 'light'; settings.theme = e.target.checked ? 'dark' : 'light'; saveSettings(); });
  $('#setTone', main).addEventListener('change', (e) => { settings.tones = e.target.checked; saveSettings(); applyTones(); });
  $('#setNpd', main).addEventListener('change', (e) => { settings.newPerDay = Math.max(0, Math.min(200, +e.target.value || 0)); saveSettings(); toast('บันทึกแล้ว'); });
  $('#exp', main).addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ v: 1, srs, log, settings }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rootmap-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#imp', main).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || typeof d.srs !== 'object') throw new Error();
      srs = d.srs; log = d.log || log; saveSrs();
      toast('นำเข้าแล้ว ' + Object.keys(srs).length + ' การ์ด');
      viewAbout();
    } catch { toast('ไฟล์ไม่ถูกต้อง'); }
  });
  $('#reset', main).addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (b.dataset.armed) { srs = {}; log = { days: [], newByDay: {} }; saveSrs(); toast('ล้างแล้ว'); viewAbout(); return; }
    b.dataset.armed = '1'; b.textContent = 'กดอีกครั้งเพื่อยืนยัน'; b.style.borderColor = 'var(--bad)';
    setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'ล้าง'; b.style.borderColor = ''; } }, 4000);
  });
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */
updateDuePill();
render();
startPresence($('#live'), $('#liveNow'), $('#liveTotal'));
