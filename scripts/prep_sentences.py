"""Pick short Tatoeba example sentences for each HSK word, add pinyin.
Usage: .venv/bin/python -I scripts/prep_sentences.py raw cache
Writes cache/zh_sent_pre.json and cache/zh_sent_terms.txt (sentences to translate).
"""
import json, sys, os
from pypinyin import pinyin, Style
import opencc

raw, cache = sys.argv[1], sys.argv[2]
t2s = opencc.OpenCC('t2s')
src = json.load(open(os.path.join(raw, 'complete.min.json'), encoding='utf-8'))
level = {}
for w in src:
    for l in w['l']:
        if l[0] == 'n':
            level[w['s']] = min(level.get(w['s'], 99), int(l[1:]))
words = set(level)
char_lv = {}
for w, l in level.items():
    for c in w:
        char_lv[c] = min(char_lv.get(c, 99), l)

def is_han(c):
    return '\u3400' <= c <= '\u9fff'

def segment(s):
    out, i = [], 0
    while i < len(s):
        for n in (4, 3, 2, 1):
            if s[i:i + n] in words:
                out.append((i, s[i:i + n])); i += n; break
        else:
            i += 1
    return out

# human Thai translations from Tatoeba where they exist
tha = {}
for line in open(os.path.join(raw, 'tatoeba/tha_sentences.tsv'), encoding='utf-8'):
    a = line.rstrip('\n').split('\t')
    if len(a) == 3:
        tha[a[0]] = a[2]
links = {}
for line in open(os.path.join(raw, 'tatoeba/cmn-tha_links.tsv'), encoding='utf-8'):
    a, b = line.split()
    if b in tha:
        links[a] = tha[b]

cands = {}
sents = {}
seen_text = set()
for line in open(os.path.join(raw, 'tatoeba/cmn_sentences.tsv'), encoding='utf-8'):
    a = line.rstrip('\n').split('\t')
    if len(a) != 3:
        continue
    sid, _, text = a
    s = t2s.convert(text.strip())
    han = [c for c in s if is_han(c)]
    if not (4 <= len(han) <= 20) or s in seen_text:
        continue
    seen_text.add(s)
    diff = max(char_lv.get(c, 9) for c in han)
    for _, w in segment(s):
        cands.setdefault(w, []).append((sid, diff, len(han)))
    sents[sid] = s

picked = {}
used = set()
for w, l in level.items():
    cs = cands.get(w, [])
    if not cs:
        continue
    # prefer sentences no harder than the word's level, length near 9 characters
    cs.sort(key=lambda x: (max(0, x[1] - l) * 3 + abs(x[2] - 9) * 0.4, x[0] in used))
    n = 2 if l <= 6 else 1
    picked[w] = [c[0] for c in cs[:n]]
    used.update(picked[w])

out = {}
for sid in used:
    s = sents[sid]
    marks = pinyin(s, style=Style.TONE, errors=lambda x: [''] * len(x))
    nums = pinyin(s, style=Style.TONE3, neutral_tone_with_five=True, errors=lambda x: [''] * len(x))
    toks = []
    for c, m, n in zip(s, marks, nums):
        if is_han(c) and m[0]:
            d = n[0][-1] if n[0] and n[0][-1].isdigit() else '5'
            toks.append(m[0] + d)
        else:
            toks.append('')
    out[sid] = {'t': s, 'p': toks}
    if sid in links:
        out[sid]['th'] = links[sid]
json.dump({'sent': out, 'words': picked}, open(os.path.join(cache, 'zh_sent_pre.json'), 'w', encoding='utf-8'), ensure_ascii=False)
open(os.path.join(cache, 'zh_sent_terms.txt'), 'w', encoding='utf-8').write('\n'.join(v['t'] for v in out.values() if 'th' not in v))
print('sentences', len(out), 'words with sentences', len(picked), 'human thai', sum(1 for v in out.values() if 'th' in v))
for w in ['打算', '学', '把', '了解', '东西']:
    print(w, [out[s]['t'] for s in picked.get(w, [])])
