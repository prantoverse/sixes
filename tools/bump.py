#!/usr/bin/env python3
"""Cache-busting: stamp every local .js/.css reference with ?v=<version> so browsers
fetch fresh files after each update. Run before committing: python3 tools/bump.py"""
import re, time, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
v = time.strftime('%y%m%d%H%M')
pat = re.compile(r"""((?:\./|js/|^|["'])[\w./-]*?\.(?:js|css))(\?v=\w+)?(["'])""")
def stamp(path, local_only):
    s = path.read_text()
    def sub(m):
        ref = m.group(1).lstrip('"\'')
        if ref.startswith(('http', '//', 'three')): return m.group(0)
        return m.group(1) + '?v=' + v + m.group(3)
    out = pat.sub(sub, s)
    if out != s: path.write_text(out)
stamp(root / 'index.html', True)
for f in (root / 'js').glob('*.js'): stamp(f, True)
print('version', v)
