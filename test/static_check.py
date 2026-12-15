#!/usr/bin/env python3
"""Cek statis (Kotlin nggak bisa dikompilasi di sandbox): kurung seimbang, referensi R, komponen manifest,
nama method JS<->Kotlin, dan file aset yang dirujuk index.html."""
import re, sys, glob, os
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
main = os.path.join(root, 'app/src/main')
errs = []

def balance(path):
    src = open(path, encoding='utf-8').read()
    stack, i, n, line = [], 0, len(src), 1
    pairs = {')': '(', ']': '[', '}': '{'}
    while i < n:
        c = src[i]
        if c == '\n': line += 1
        if src.startswith('//', i):
            while i < n and src[i] != '\n': i += 1
            continue
        if src.startswith('/*', i):
            j = src.find('*/', i + 2); j = n if j < 0 else j + 2
            line += src[i:j].count('\n'); i = j; continue
        if src.startswith('"""', i):
            j = src.find('"""', i + 3); j = n if j < 0 else j + 3
            line += src[i:j].count('\n'); i = j; continue
        if c == '"':
            i += 1
            while i < n and src[i] != '"':
                if src[i] == '\\': i += 1
                if i < n and src[i] == '\n': line += 1
                i += 1
            i += 1; continue
        if c == "'":
            j = i + 1
            j += 2 if src[j] == '\\' else 1
            if j < n and src[j] == "'": i = j + 1; continue
        if c in '({[': stack.append((c, line))
        elif c in ')}]':
            if not stack or stack[-1][0] != pairs[c]:
                errs.append(f'{os.path.basename(path)}:{line}: kurung "{c}" nggak cocok'); return
            stack.pop()
        i += 1
    if stack: errs.append(f'{os.path.basename(path)}: kurung "{stack[-1][0]}" dari baris {stack[-1][1]} belum ditutup')

kt = glob.glob(main + '/java/**/*.kt', recursive=True)
for f in kt: balance(f)
ktsrc = '\n'.join(open(f, encoding='utf-8').read() for f in kt)

# referensi R.*
res = '\n'.join(open(f, encoding='utf-8').read() for f in glob.glob(main + '/res/**/*.xml', recursive=True))
resfiles = {os.path.splitext(os.path.basename(f))[0] for f in glob.glob(main + '/res/**/*.xml', recursive=True)}
for kind, name in set(re.findall(r'\bR\.(drawable|mipmap|string|color)\.(\w+)', ktsrc)):
    ok = name in resfiles if kind in ('drawable', 'mipmap') else re.search(r'name="%s"' % name, res)
    if not ok: errs.append(f'R.{kind}.{name} nggak ada di res/')
manifest = open(main + '/AndroidManifest.xml', encoding='utf-8').read()
for ref in re.findall(r'@(?:drawable|mipmap|color|string|style)/(\w+)', manifest):
    if ref not in resfiles and not re.search(r'name="%s"' % ref, res): errs.append(f'manifest merujuk @{ref} yang nggak ada')
for cls in re.findall(r'android:name="\.(\w+)"', manifest):
    if not re.search(r'class\s+%s\b' % cls, ktsrc): errs.append(f'manifest merujuk class .{cls} yang nggak ada')

# method JS <-> Kotlin
js = '\n'.join(open(f, encoding='utf-8').read() for f in glob.glob(main + '/assets/js/*.js'))
used = set(re.findall(r"Host\.(?:call|start)\('([\w.]+)'", js)) | set(re.findall(r"\bexec\('([\w.]+)'\)", js))
bridge = open(main + '/java/id/hanz/code/Bridge.kt', encoding='utf-8').read()
disp = bridge[bridge.index('private fun dispatch'):bridge.index('/* ---------------- env & izin')]
have = set(re.findall(r'^\s*"([\w.]+)"\s*->', disp, re.M))
for m in sorted(used - have): errs.append(f'JS manggil "{m}" tapi Kotlin dispatch nggak punya')
print('method JS dipakai   :', ', '.join(sorted(used)))
print('method di Kotlin    :', ', '.join(sorted(have)))
print('Kotlin tanpa pemanggil JS:', ', '.join(sorted(have - used)) or '-')

# aset index.html
html = open(main + '/assets/index.html', encoding='utf-8').read()
for ref in re.findall(r'(?:src|href)="([^"]+)"', html):
    if not os.path.exists(os.path.join(main, 'assets', ref)): errs.append(f'index.html merujuk {ref} yang nggak ada')
for f in glob.glob(main + '/assets/js/*.js'):
    pass

print('\nfile Kotlin:', ', '.join(os.path.basename(f) for f in kt))
if errs:
    print('\nMASALAH:'); [print(' -', e) for e in errs]; sys.exit(1)
print('\nOK: kurung seimbang, referensi R valid, komponen manifest ada, method JS<->Kotlin cocok, aset lengkap')
