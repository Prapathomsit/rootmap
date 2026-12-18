"""Add per-sense Thai meanings and example sentences to the built site data.
Run after build.py:  python3 -I scripts/build_senses.py cache docs/data

Thai sources, best first:
  w = Thai Wiktionary, or the Thai rows of English Wiktionary translation tables (written by people)
  c = written by Claude per sense for HSK 1-3 words that Thai Wiktionary lacks (cache/claude_zh/*.tsv)
  g = Google Translate of the English gloss (machine, last resort)

Writes docs/data/<lang>/s/<n>.json, one file per CHUNK words in data.json order:
  {"<word index>": {"s": [{p, th, en?, c?, src, ex?}], "x": [{t, p?, th?, m?}]}}
and rewrites data.json so each word's "th" is its best short meaning, with "ts" = source.
"""
import json, os, sys, glob, re

cache, out = sys.argv[1], sys.argv[2]
CHUNK = 400

def load(name, default=None):
    p = os.path.join(cache, name)
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else ({} if default is None else default)

POS = {'noun': 'n', 'verb': 'v', 'adj': 'adj', 'adv': 'adv', 'num': 'num', 'pron': 'pron', 'det': 'pron',
       'phrase': 'phrase', 'proverb': 'phrase', 'conj': 'conj', 'intj': 'intj', 'classifier': 'cl',
       'particle': 'part', 'suffix': 'part', 'prefix': 'part', 'prep': 'prep', 'postp': 'prep'}
CTX = {'figuratively': 'ความหมายเปรียบเทียบ', 'literary': 'ภาษาเขียน', 'colloquial': 'ภาษาพูด', 'slang': 'สแลง',
       'formal': 'ทางการ', 'Internet': 'ภาษาเน็ต', 'neologism': 'คำใหม่', 'derogatory': 'เชิงดูถูก',
       'informal': 'ไม่เป็นทางการ', 'euphemistic': 'คำเลี่ยง', 'polite': 'สุภาพ', 'honorific': 'ยกย่อง',
       'humble': 'ถ่อมตัว', 'transitive': 'มีกรรม', 'intransitive': 'ไม่มีกรรม', 'countable': 'นับได้',
       'uncountable': 'นับไม่ได้', 'British': 'อังกฤษแบบบริติช', 'US': 'อังกฤษแบบอเมริกัน', 'archaic': 'โบราณ',
       'dated': 'ค่อนข้างเก่า', 'vulgar': 'หยาบ', 'Classical': 'จีนโบราณ'}

def ctx(tags):
    seen = []
    for t in tags or []:
        if t in CTX and CTX[t] not in seen:
            seen.append(CTX[t])
    return seen[:3]

def short(th, n=3):
    """First gloss, at most n comma pieces: a flashcard-sized meaning."""
    th = re.sub(r'\s+', ' ', th or '').strip()
    parts = [x.strip() for x in re.split(r'[,;，]', th) if x.strip()]
    return ', '.join(parts[:n])

def wikt_th_senses(entries):
    """Thai Wiktionary entries -> senses. Skips proper-name senses unless nothing else exists."""
    res = []
    for e in entries:
        if e['pos'] in ('name', 'punct'):
            continue
        for g in e['g'][:4]:
            g = g.strip()
            if g and not g.startswith('อักษรแบบ') and 'รูปแบบอื่นของ' not in g:
                res.append({'p': POS.get(e['pos'], ''), 'th': g, 'src': 'w'})
    return res[:6]

thw = load('thwikt.json')

def write(lang, words, info):
    d = os.path.join(out, lang, 's')
    os.makedirs(d, exist_ok=True)
    for f in glob.glob(os.path.join(d, '*.json')):
        os.remove(f)
    chunks = {}
    for i, v in info.items():
        chunks.setdefault(i // CHUNK, {})[str(i)] = v
    for n, c in chunks.items():
        json.dump(c, open(os.path.join(d, f'{n}.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    stats = {}
    for i, w in enumerate(words):
        s = (info.get(i) or {}).get('s') or []
        best = next((x for x in s if x['src'] != 'g'), None)
        if best:
            w['th'] = short(best['th'])
            w['ts'] = best['src']
        else:
            w.pop('ts', None)
        stats[w.get('ts', 'g')] = stats.get(w.get('ts', 'g'), 0) + 1
    return stats

def save_data(lang, data):
    json.dump(data, open(os.path.join(out, lang, 'data.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

# ---------------- Chinese ----------------
data = json.load(open(os.path.join(out, 'zh', 'data.json'), encoding='utf-8'))
words = data['words']
pre = load('zh_senses_pre.json')
g_gloss = load('th_zh_gloss.json')
g_exen = load('th_zh_exen.json')
claude = {}
for f in sorted(glob.glob(os.path.join(cache, 'claude_zh', '*.tsv'))):
    for line in open(f, encoding='utf-8'):
        p = line.rstrip('\n').split('\t')
        if len(p) == 4:
            claude.setdefault(p[0], []).append(p[1:])
sent = load('zh_sent_pre.json', {'sent': {}, 'words': {}})
g_sent = load('th_zh_sent.json')
tz = thw.get('zh', {})
hsk_forms = {}
for e in json.load(open(os.path.join(os.path.dirname(cache.rstrip('/')) or '.', 'raw', 'complete.min.json'), encoding='utf-8')):
    hsk_forms.setdefault(e['s'], [(f['i']['y'].lower(), f['m']) for f in e['f']])
# how often each character is read each way in the example sentences: picks the everyday reading
reading_count = {}
for t in sent['sent'].values():
    for ch, py in zip(t['t'], t['p']):
        if py:
            k = (ch, py.rstrip('012345').lower())
            reading_count[k] = reading_count.get(k, 0) + 1
STOP = set('to a an the of be is in on for and or with by as at one oneself someone something sb sth etc used form bound'.split())
def toks(t):
    return {x for x in re.findall(r"[a-z]+", (t or '').lower()) if x not in STOP and len(x) > 1}
PRIMARY = {'是': 'เป็น คือ', '一': 'หนึ่ง', '去': 'ไป', '那': 'นั่น', '里': 'ข้างใน', '太': 'เกินไป', '开': 'เปิด', '热': 'ร้อน', '茶': 'ชา (เครื่องดื่ม)', '要': 'ต้องการ', '吧': 'คำลงท้าย', '出': 'ออก ออกไป', '次': 'ครั้ง', '比': 'กว่า', '别': 'อย่า', '高': 'สูง', '进': 'เข้า', '元': 'หน่วย / cl หยวน', '跟': 'ตาม ติดตาม', '老': 'แก่ เก่า', '难': 'ยาก', '教': 'สอน', '等': 'รอ', '中': 'กลาง', '跑': 'วิ่ง', '电': 'ไฟฟ้า', '常': 'บ่อย', '饭': 'ข้าวสวย', '考': 'สอบ', '喂': 'ฮัลโหล', '让': 'ให้ ยอมให้', '长': 'ยาว', '件': 'ลักษณนามของเสื้อ', '红': 'สีแดง', '才': 'เพิ่ง', '带': 'พา นำ', '条': 'ลักษณนามของสิ่งยาวๆ', '越': 'ข้าม ผ่าน / adv ยิ่ง', '河': 'แม่น้ำ', '座': 'ลักษณนามของอาคาร', '满': 'เต็ม', '嘴': 'ปาก', '推': 'ผลัก', '装': 'บรรจุ', '节': 'ตอน ช่วง / เทศกาล', '背': 'แบก', '闻': 'ดม', '组': 'กลุ่ม ทีม', '成': 'กลายเป็น', '或': 'หรือ', '刚': 'เพิ่ง', '店': 'ร้าน', '眼': 'ตา', '气': 'อากาศ', '度': 'องศา', '市': 'เมือง', '称': 'เรียก', '网': 'เครือข่าย', '蛋': 'ไข่', '爬': 'ปีน', '张': 'แผ่น ใบ ตัว', '被': 'ถูก โดน', '赢': 'ชนะ', '刀': 'มีด', '修': 'ซ่อม', '困': 'ลำบาก / ง่วง', '香': 'หอม', '派': 'ส่ง', '支': 'สาขา / cl', '朝': 'ไปทาง', '布': 'ผ้า', '存': 'ฝาก', '图': 'แผนภาพ แผนที่', '痛': 'เจ็บ ปวด', '整': 'ทั้ง ครบ', '调': 'ปรับ', '演': 'แสดง', '合': 'รวม', '建': 'สร้าง', '领': 'นำ พา', '静': 'เงียบ', '水': 'น้ำ'}
def rank_senses(word, s):
    forms = hsk_forms.get(word, [])
    if len(word) == 1 and len(forms) > 1:
        forms = sorted(forms, key=lambda f: -reading_count.get((word, f[0]), 0))
    dom = forms[0][0] if forms else ''
    def score(x):
        if word in PRIMARY and x['th'].startswith(PRIMARY[word]):
            return 10 if x['th'] == PRIMARY[word] else 9
        said = re.findall(r'อ่าน ([^\s)/]+)', x['th'])
        if said and len(word) == 1 and dom:
            return 2 if dom in said else -1
        mine = toks(x.get('en'))
        best = 0.0
        for fi, (_, ms) in enumerate(forms):
            for j, m in enumerate(ms):
                if mine & toks(m):
                    best = max(best, (1.0 if fi == 0 else 0.2) / (1 + j))
        return best
    order = sorted(range(len(s)), key=lambda k: (-score(s[k]), k))
    return [s[k] for k in order]
def fix_pinyin(text, p):
    p = list(p)
    for k, ch in enumerate(text):
        if k >= len(p):
            break
        prev, nxt = text[k - 1] if k else '', text[k + 1] if k + 1 < len(text) else ''
        if ch == '的' and nxt != '确' and prev != '目' and p[k] != 'de5':
            p[k] = 'de5'
        elif ch == '得' and p[k].startswith('dé') and nxt not in '到出分以知' and prev not in '获取赢难记懂':
            p[k] = 'de5'
    return p

def zh_example(ex):
    if not ex:
        return None
    r = {'t': ex['t'], 'r': ex.get('r', '')}
    if ex.get('en') and g_exen.get(ex['en']):
        r['th'] = g_exen[ex['en']]
        r['m'] = 1
    elif ex.get('en'):
        r['en'] = ex['en']
    return r

info = {}
for i, w in enumerate(words):
    s, word = [], w['w']
    senses = pre.get(word, [])
    if word in claude:
        for idx, p, th in claude[word]:
            if p == '-':
                continue
            x = {'p': p, 'th': th, 'src': 'c'}
            if idx != '-' and int(idx) < len(senses):
                src = senses[int(idx)]
                x['en'] = src['q']
                if ctx(src['tags']):
                    x['c'] = ctx(src['tags'])
                ex = zh_example(src.get('ex'))
                if ex:
                    x['ex'] = ex
            s.append(x)
    elif word in tz or w.get('tr') in tz:
        s = wikt_th_senses(tz.get(word) or tz.get(w.get('tr')))
        # keep the English-side examples: they show the word in use even when the Thai came from elsewhere
        exs = [zh_example(x['ex']) for x in senses if x.get('ex')][:2]
        if s and exs:
            s[0]['ex'] = exs[0]
            if len(s) > 1 and len(exs) > 1:
                s[1]['ex'] = exs[1]
    if s and s[0]['src'] == 'c':
        s = rank_senses(word, s)
    if not s:
        for src in senses:
            th = g_gloss.get(src['q'])
            if not th:
                continue
            x = {'p': POS.get(src['pos'], ''), 'th': th, 'en': src['q'], 'src': 'g'}
            if ctx(src['tags']):
                x['c'] = ctx(src['tags'])
            ex = zh_example(src.get('ex'))
            if ex:
                x['ex'] = ex
            s.append(x)
        s = rank_senses(word, s)
    xs = []
    for sid in sent['words'].get(word, [])[:2]:
        t = sent['sent'].get(sid)
        if not t:
            continue
        x = {'t': t['t'], 'p': fix_pinyin(t['t'], t['p'])}
        if t.get('th'):
            x['th'] = t['th']
        elif g_sent.get(t['t']):
            x['th'] = g_sent[t['t']]
            x['m'] = 1
        xs.append(x)
    if s or xs:
        info[i] = {k: v for k, v in (('s', s), ('x', xs)) if v}
print('zh', write('zh', words, info), 'with senses', sum(1 for v in info.values() if v.get('s')),
      'with sentences', sum(1 for v in info.values() if v.get('x')))
save_data('zh', data)

# ---------------- Japanese ----------------
data = json.load(open(os.path.join(out, 'ja', 'data.json'), encoding='utf-8'))
words = data['words']
tj = thw.get('ja', {})
claude_ja = {}
for f in sorted(glob.glob(os.path.join(cache, 'claude_ja', '*.tsv'))):
    for line in open(f, encoding='utf-8'):
        p = line.rstrip('\n').split('\t')
        if len(p) == 3 and p[1] != '-':
            claude_ja.setdefault(p[0], []).append({'p': p[1], 'th': p[2], 'src': 'c'})
info = {}
for i, w in enumerate(words):
    s = wikt_th_senses(tj.get(w['w'], [])) or claude_ja.get(w['w'], [])
    if s:
        info[i] = {'s': s}
print('ja', write('ja', words, info))
save_data('ja', data)

# ---------------- English ----------------
data = json.load(open(os.path.join(out, 'en', 'data.json'), encoding='utf-8'))
words = data['words']
te = thw.get('en', {})
we = load('wikt_en.json')
info = {}
for i, w in enumerate(words):
    entries = we.get(w['w'], [])
    s = wikt_th_senses(te.get(w['w'], []))
    if not s:
        # English Wiktionary translation tables: group the Thai words by the sense they translate
        for e in entries:
            groups = {}
            for t in e.get('th', []):
                groups.setdefault(t['s'], []).append(t['w'])
            for gl, ws in list(groups.items())[:3]:
                s.append({'p': POS.get(e['pos'], ''), 'th': ', '.join(dict.fromkeys(ws)), 'en': gl, 'src': 'w'})
    # attach one English example to the first sense of each part of speech
    done = set()
    for x in s:
        if x['p'] in done:
            continue
        done.add(x['p'])
        for e in entries:
            if POS.get(e['pos'], '') != x['p']:
                continue
            for sense in e['senses']:
                ex = next((y['t'] for y in sense.get('ex', []) if 12 <= len(y['t']) <= 110), None)
                if ex:
                    x.setdefault('en', sense['g'][:140])
                    x['ex'] = {'t': ex}
                    if ctx(sense.get('tags')):
                        x['c'] = ctx(sense['tags'])
                    break
            break
    if s:
        info[i] = {'s': s[:6]}
print('en', write('en', words, info))
save_data('en', data)
