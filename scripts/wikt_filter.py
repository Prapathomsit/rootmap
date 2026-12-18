"""Stream a kaikki.org (Wiktextract) JSONL dump on stdin; keep entries whose word is in a list.
Usage: curl -s URL | python3 -I scripts/wikt_filter.py <lang-name> <words.txt> <out.json>
Output: {word: [{pos, senses: [{g: gloss, tags: [...], ex: [...]}], th: [{w, sense}]}]}
"""
import json, sys

lang_name, words_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
want = set(l.strip() for l in open(words_path, encoding='utf-8') if l.strip())
res = {}
n = 0
for line in sys.stdin:
    n += 1
    if n % 200000 == 0:
        print('lines', n, 'kept', len(res), flush=True)
    try:
        e = json.loads(line)
    except Exception:
        continue
    w = e.get('word')
    if w not in want or e.get('lang') != lang_name:
        continue
    senses = []
    for s in e.get('senses', [])[:6]:
        g = (s.get('glosses') or [''])[-1]
        if not g or 'form-of' in s.get('tags', []) or 'alt-of' in s.get('tags', []):
            continue
        ex = []
        for x in s.get('examples', [])[:2]:
            t = x.get('text', '')
            if t and len(t) < 60:
                ex.append({'t': t, 'r': x.get('roman', ''), 'en': x.get('english', '') or x.get('translation', '')})
        senses.append({'g': g, 'tags': s.get('tags', [])[:6], 'ex': ex})
    th = [{'w': t.get('word', ''), 's': t.get('sense', '')} for t in e.get('translations', []) if t.get('code') == 'th' and t.get('word')]
    for s in e.get('senses', []):
        th += [{'w': t.get('word', ''), 's': (s.get('glosses') or [''])[-1]} for t in s.get('translations', []) if t.get('code') == 'th' and t.get('word')]
    if not senses and not th:
        continue
    res.setdefault(w, []).append({'pos': e.get('pos', ''), 'senses': senses, 'th': th[:12]})
json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
print('finished', n, 'kept', len(res), flush=True)
