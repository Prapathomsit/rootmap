"""Translate a list of terms (one per line) to Thai with a JSON cache.
Usage: python3 -I scripts/translate_list.py <source-lang> <list.txt> <cache.json>
"""
import json, sys, time, os, subprocess

sl, lst, out = sys.argv[1], sys.argv[2], sys.argv[3]
items = list(dict.fromkeys(l.strip() for l in open(lst, encoding='utf-8') if l.strip()))
cache = json.load(open(out, encoding='utf-8')) if os.path.exists(out) else {}
todo = [x for x in items if x not in cache]
print('todo', len(todo), 'of', len(items), flush=True)

def tr(batch):
    # curl is used because Google answers urllib requests with 429
    r = subprocess.run(['curl', '-s', '--fail', '-G', 'https://translate.googleapis.com/translate_a/single',
                        '--data-urlencode', 'client=gtx', '--data-urlencode', 'sl=' + sl,
                        '--data-urlencode', 'tl=th', '--data-urlencode', 'dt=t',
                        '--data-urlencode', 'q=' + '\n'.join(batch)], capture_output=True, timeout=40)
    if r.returncode != 0:
        raise RuntimeError('curl exit %d' % r.returncode)
    data = json.loads(r.stdout.decode('utf-8'))
    return [t.strip() for t in ''.join(s[0] for s in data[0] if s[0]).split('\n')]

def run(batch):
    global backoff
    try:
        r = tr(batch)
    except Exception as e:
        print('err', e, 'sleep', backoff, flush=True); time.sleep(backoff)
        backoff = min(backoff * 2, 300); return False
    backoff = 15
    if len(r) == len(batch):
        cache.update(zip(batch, r)); return True
    if len(batch) == 1:
        cache[batch[0]] = r[0] if r else ''; return True
    step = max(1, len(batch) // 4)
    for j in range(0, len(batch), step):
        while not run(batch[j:j + step]):
            pass
        time.sleep(0.4)
    return True

backoff = 15
B, n = 40, 0
for i in range(0, len(todo), B):
    while not run(todo[i:i + B]):
        pass
    n += 1
    if n % 10 == 0:
        json.dump(cache, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
        print('done', len(cache), flush=True)
    time.sleep(1.2)
json.dump(cache, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
print('finished', len(cache), flush=True)
