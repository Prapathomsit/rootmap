"""Pick English and Japanese vocab, write term lists for translation.
Usage: python3 -I scripts/prep_lists.py raw cache
"""
import json, sys, os, csv, re

raw, cache = sys.argv[1], sys.argv[2]

# ---------- English ----------
STOP = set(open(os.path.join(os.path.dirname(__file__), 'en_stopwords.txt')).read().split())
rank = {}
for i, line in enumerate(open(os.path.join(raw, 'en/en_50k.txt'), encoding='utf-8')):
    w = line.split()[0]
    if re.fullmatch(r'[a-z]{3,}', w) and w not in rank and w not in STOP:
        rank[w] = i
BAD_AFFIX = {'eth', 'est', 'st', 'th', 'ing', 'ed', 's', 'es', "'s", 'n', 'd'}
edges = []
for line in open(os.path.join(raw, 'en/eng.derivational.v1.tsv'), encoding='utf-8'):
    a = line.rstrip('\n').split('\t')
    if len(a) < 6:
        continue
    src, tgt, sp, tp, aff, kind = a
    if aff in BAD_AFFIX or src == tgt:
        continue
    if src in rank and tgt in rank and rank[src] < 30000 and rank[tgt] < 30000:
        edges.append((src, tgt, aff, kind, tp))
in_graph = {e[0] for e in edges} | {e[1] for e in edges}
# vocab: frequent words that take part in a derivation family, plus the top 1500 words
vocab = sorted((w for w in rank if (w in in_graph and rank[w] < 14000) or rank[w] < 1500), key=rank.get)
vs = set(vocab)
edges = [e for e in edges if e[0] in vs and e[1] in vs]
json.dump({'vocab': vocab, 'rank': {w: rank[w] for w in vocab}, 'edges': edges},
          open(os.path.join(cache, 'en_pre.json'), 'w', encoding='utf-8'))
open(os.path.join(cache, 'en_terms.txt'), 'w', encoding='utf-8').write('\n'.join(vocab))
print('en vocab', len(vocab), 'edges', len(edges))

# ---------- Japanese ----------
seen = {}
for n in (5, 4, 3, 2, 1):
    with open(os.path.join(raw, f'ja/n{n}.csv'), encoding='utf-8') as f:
        for row in csv.DictReader(f):
            e = row['expression'].strip()
            if e and e not in seen:
                seen[e] = {'w': e, 'r': row['reading'].strip(), 'en': row['meaning'].strip(), 'n': n}
ja = list(seen.values())
json.dump(ja, open(os.path.join(cache, 'ja_pre.json'), 'w', encoding='utf-8'), ensure_ascii=False)
kanji = sorted({c for x in ja for c in x['w'] if '\u4e00' <= c <= '\u9fff'})
open(os.path.join(cache, 'ja_terms.txt'), 'w', encoding='utf-8').write('\n'.join([x['w'] for x in ja] + kanji))
print('ja words', len(ja), 'kanji', len(kanji))
