"""Pick and order Wiktionary senses for each HSK word; write English glosses to translate.
Usage: .venv/bin/python -I scripts/prep_senses.py raw cache
Writes cache/zh_senses_pre.json, cache/zh_gloss_terms.txt, cache/zh_exen_terms.txt
"""
import json, sys, os, re
import opencc

raw, cache = sys.argv[1], sys.argv[2]
t2s = opencc.OpenCC('t2s')
src = json.load(open(os.path.join(raw, 'complete.min.json'), encoding='utf-8'))
wk = json.load(open(os.path.join(cache, 'wikt_zh.json'), encoding='utf-8'))

POS_OK = {'verb', 'noun', 'adj', 'adv', 'pron', 'num', 'prep', 'conj', 'particle', 'intj', 'classifier', 'counter', 'phrase', 'name', 'det', 'postp', 'suffix', 'prefix', 'character', 'contraction', 'proverb'}
SKIP_TAGS = {'obsolete', 'archaic', 'Classical-Chinese', 'historical', 'dialectal', 'Cantonese', 'Hokkien', 'Wu', 'Hakka', 'Min-Nan', 'Teochew'}
CL_RE = re.compile(r'\s*\((?:Classifier|classifier)s?:[^)]*\)')
STOP = set('a an the of to and or in on for with by as at be is one oneself someone something sb sth'.split())

def tokens(s):
    return {t for t in re.findall(r'[a-z]+', s.lower()) if t not in STOP and len(t) > 2}

def clean_gloss(g):
    g = CL_RE.sub('', g).strip()
    g = re.sub(r'\s+', ' ', g)
    return g

def thai_ready(g):
    # "to plan; to intend" -> "plan; intend" translates to a Thai verb instead of "เพื่อ..."
    parts = [re.sub(r'^to ', '', p.strip()) for p in g.split(';')]
    return '; '.join(p for p in parts if p)[:160]

out = {}
gl, exen = set(), set()
for w in src:
    s = w['s']
    lv = min([int(l[1:]) for l in w['l'] if l[0] in 'n'] or [9])
    keys = [s] + [f['t'] for f in w['f'] if f['t'] != s]
    entries = []
    for k in keys:
        entries += wk.get(k, [])
        if entries:
            break
    hsk_tok = set()
    for f in w['f']:
        for m in f['m']:
            hsk_tok |= tokens(m)
    senses = []
    for e in entries:
        pos = e['pos']
        if pos not in POS_OK:
            continue
        for i, sn in enumerate(e['senses']):
            g = clean_gloss(sn['g'])
            if not g or g.lower().startswith(('surname', 'used in', 'only used in', 'alternative form', 'synonym of')):
                continue
            tags = sn.get('tags', [])
            bad = any(t in SKIP_TAGS for t in tags)
            overlap = len(tokens(g) & hsk_tok)
            score = overlap * 3 - i * 0.5 - (6 if bad else 0) - (1 if pos == 'character' and len(s) == 1 else 0)
            ex = None
            for x in sn.get('ex', []):
                t = t2s.convert(x['t'])
                if 2 <= len(t) <= 24 and x.get('en'):
                    ex = {'t': t, 'r': x.get('r', ''), 'en': x['en'][:120]}
                    break
            senses.append({'pos': pos, 'g': g, 'tags': [t for t in tags if t in ('colloquial', 'literary', 'formal', 'figuratively', 'humble', 'honorific', 'polite', 'derogatory', 'informal', 'slang', 'Internet', 'neologism', 'euphemistic', 'transitive', 'intransitive')], 'score': score, 'ex': ex})
    senses.sort(key=lambda x: -x['score'])
    # keep good senses; never fewer than one when Wiktionary has anything
    keep = [x for x in senses if x['score'] > -3][:4] or senses[:1]
    if not keep:
        continue
    for x in keep:
        x.pop('score')
        x['q'] = thai_ready(x['g'])
        gl.add(x['q'])
        if x['ex'] and lv <= 6:
            exen.add(x['ex']['en'])
        elif x['ex']:
            x['ex'] = None
    out[s] = keep

json.dump(out, open(os.path.join(cache, 'zh_senses_pre.json'), 'w', encoding='utf-8'), ensure_ascii=False)
open(os.path.join(cache, 'zh_gloss_terms.txt'), 'w', encoding='utf-8').write('\n'.join(sorted(gl)))
open(os.path.join(cache, 'zh_exen_terms.txt'), 'w', encoding='utf-8').write('\n'.join(sorted(exen)))
print('words', len(out), 'glosses', len(gl), 'example translations', len(exen))
for k in ['打算', '东西', '把', '学', '了']:
    print(k, [(x['pos'], x['q'], x['tags']) for x in out.get(k, [])])
