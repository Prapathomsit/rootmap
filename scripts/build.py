"""Build normalized per-language data for the site.
Usage: python3 -I scripts/build.py raw cache site/data

Output per language (site/data/<id>/data.json):
  words: [{w, r, rn?, lv, lv2?, en, th, pos?, u: [unit keys], d?: [parentIdx, affixKey]}]
  units: {key: {k: 'char'|'comp'|'base'|'affix', t: label, r, en, th, p: [unit keys], lv, et?, eh?, ph?, se?}}
"""
import json, sys, os, csv, unicodedata

raw, cache, out = sys.argv[1], sys.argv[2], sys.argv[3]

def load(p, default=None):
    p = os.path.join(cache, p)
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else (default if default is not None else {})

def clean(t):
    return (t or '').strip().strip('.').strip()

dic = {}
for line in open(os.path.join(raw, 'dictionary.txt'), encoding='utf-8'):
    j = json.loads(line)
    dic[j['character']] = j
IDC = set('⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻？')

def char_units(chars_used, th, level_of, reading=True):
    units = {}
    queue = list(chars_used)
    while queue:
        c = queue.pop()
        if c in units:
            continue
        d = dic.get(c)
        if not d:
            units[c] = {'k': 'char' if c in chars_used else 'comp', 't': c, 'r': '', 'en': '', 'th': clean(th.get(c, '')), 'p': []}
            continue
        parts = [x for x in d.get('decomposition', '') if x not in IDC and x != c]
        ety = d.get('etymology') or {}
        u = {'k': 'char' if c in chars_used else 'comp', 't': c, 'r': ', '.join(d.get('pinyin', [])[:2]) if reading else '',
             'en': d.get('definition', ''), 'th': clean(th.get(c, '')), 'p': parts}
        if c in level_of:
            u['lv'] = level_of[c]
        for a, b in (('et', 'type'), ('eh', 'hint'), ('ph', 'phonetic'), ('se', 'semantic')):
            if ety.get(b):
                u[a] = ety[b]
        units[c] = u
        queue.extend(p for p in parts if p not in units)
    return units

def save(lang, words, units):
    d = os.path.join(out, lang)
    os.makedirs(d, exist_ok=True)
    json.dump({'words': words, 'units': units}, open(os.path.join(d, 'data.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(lang, 'words', len(words), 'units', len(units), 'missing th', sum(1 for w in words if not w['th']))

# ---------------- Chinese ----------------
th = load('th_zh.json')
# how often each character is read each way in the example sentences, to show the everyday reading first
reading_count = {}
for t in load('zh_sent_pre.json', {'sent': {}}).get('sent', {}).values():
    for ch, py in zip(t['t'], t['p']):
        if py:
            reading_count[(ch, py.rstrip('012345').lower())] = reading_count.get((ch, py.rstrip('012345').lower()), 0) + 1
READING = {'长': 'cháng'}  # where sentence counts pick the less useful headword reading
def form_order(w):
    fs = list(enumerate(w['f']))
    fs.sort(key=lambda p: (READING.get(w['s'], p[1]['i']['y']) != p[1]['i']['y'], p[1]['i']['y'][:1].isupper(),
                           -reading_count.get((w['s'], p[1]['i']['y'].lower()), 0) if len(w['s']) == 1 else 0, p[0]))
    return [f for _, f in fs]
src = json.load(open(os.path.join(raw, 'complete.min.json'), encoding='utf-8'))
words = []
for w in src:
    lv = {}
    for l in w['l']:
        if l[0] in 'no':
            lv.setdefault(l[0], int(l[1:]))
    if not lv:
        continue
    w['f'] = form_order(w)
    f = w['f'][0]
    e = {'w': w['s'], 'r': f['i']['y'], 'rn': f['i']['n'], 'lv': lv.get('n'), 'lv2': lv.get('o'),
         'en': '; '.join(f['m'][:3]), 'th': clean(th.get(w['s'], '')), 'q': w.get('q') or 10**9,
         'u': [c for c in w['s'] if '\u3400' <= c <= '\u9fff']}
    if f.get('t') and f['t'] != w['s']:
        e['tr'] = f['t']
    if f.get('c'):
        e['cl'] = f['c'][:2]
    if len(w['f']) > 1:
        alt = [y for y in dict.fromkeys(x['i']['y'].lower() for x in w['f'][1:]) if y.lower() != f['i']['y'].lower()][:2]
        if alt:
            e['alt'] = alt
    words.append(e)
words.sort(key=lambda x: (x['lv'] or 99, x['lv2'] or 99, x['q']))
for x in words:
    del x['q']
level_of = {}
for x in words:
    for c in x['u']:
        l = x['lv'] or 10
        if c not in level_of or l < level_of[c]:
            level_of[c] = l
save('zh', words, char_units({c for x in words for c in x['u']}, th, level_of))

# ---------------- Japanese ----------------
th = load('th_ja.json')
ja = load('ja_pre.json', [])
words = []
for x in sorted(ja, key=lambda x: -x['n']):
    lv = 6 - x['n']  # N5 -> 1 ... N1 -> 5
    words.append({'w': x['w'], 'r': x['r'] if x['r'] != x['w'] else '', 'lv': lv, 'en': x['en'],
                  'th': clean(th.get(x['w'], '')), 'u': [c for c in x['w'] if '\u3400' <= c <= '\u9fff']})
level_of = {}
for x in words:
    for c in x['u']:
        if c not in level_of or x['lv'] < level_of[c]:
            level_of[c] = x['lv']
save('ja', words, char_units({c for x in words for c in x['u']}, th, level_of, reading=False))

# ---------------- English ----------------
th = load('th_en.json')
pre = load('en_pre.json')
aff_th = json.load(open(os.path.join(os.path.dirname(__file__), 'en_affixes.json'), encoding='utf-8'))
rank = pre['rank']
def band(r):
    for i, lim in enumerate((1000, 2000, 3500, 5500, 8000), 1):
        if r < lim:
            return i
    return 6
parent = {}
for src_w, tgt, aff, kind, _ in pre['edges']:
    # keep the most frequent parent for each derived word; skip noisy affixes
    if ((aff + '-') if kind == 'prefix' else ('-' + aff)) not in aff_th:
        continue
    if tgt not in parent or rank[src_w] < rank[parent[tgt][0]]:
        parent[tgt] = (src_w, aff, kind)
def root_of(w, seen=()):
    if w in parent and parent[w][0] not in seen and len(seen) < 6:
        return root_of(parent[w][0], seen + (w,))
    return w
vocab = sorted(pre['vocab'], key=lambda w: rank[w])
idx = {w: i for i, w in enumerate(vocab)}
units = {}
words = []
for w in vocab:
    root = root_of(w)
    u = ['b:' + root]
    chain, cur = [], w
    while cur in parent and len(chain) < 6:
        p, aff, kind = parent[cur]
        ak = ('a:' + aff + '-') if kind == 'prefix' else ('a:-' + aff)
        chain.append(ak)
        cur = p
    u += list(dict.fromkeys(reversed(chain)))
    e = {'w': w, 'r': '', 'lv': band(rank[w]), 'en': '', 'th': clean(th.get(w, '')), 'u': u}
    if w in parent:
        p, aff, kind = parent[w]
        e['d'] = [idx[p], ('a:' + aff + '-') if kind == 'prefix' else ('a:-' + aff)]
    words.append(e)
    for k in u:
        if k in units:
            continue
        if k.startswith('b:'):
            b = k[2:]
            units[k] = {'k': 'base', 't': b, 'r': '', 'en': '', 'th': clean(th.get(b, '')), 'p': [], 'lv': band(rank.get(b, 99999))}
        else:
            a = k[2:]
            info = aff_th.get(a, {})
            units[k] = {'k': 'affix', 't': a, 'r': '', 'en': info.get('en', ''), 'th': info.get('th', ''), 'p': []}
# drop singleton families with no affix from the root layer (keeps graph meaningful)
save('en', words, units)
