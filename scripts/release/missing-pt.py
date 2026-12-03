import re,sys,subprocess
files=sys.argv[1:]
d=open("lib/i18n.tsx").read()+open("lib/pt.ts").read()
keys=set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)"\s*:',d,re.M))
keys|=set(re.findall(r"^\s*'((?:[^'\\]|\\.)*)'\s*:",d,re.M))
out=set()
for f in files:
    s=open(f).read()
    for m in re.findall(r'>([^<>{}\n]*[A-Za-z][^<>{}\n]*)<',s): out.add(m.strip())
    for m in re.findall(r'(?:title|subtitle|description|label|placeholder|doneLabel|confirmText)="([^"]+)"',s): out.add(m)
    for m in re.findall(r'(?:t|toast|notify)\("([^"]+)"',s): out.add(m)
    for m in re.findall(r'detail: "([^"]+)"',s): out.add(m)
    for m in re.findall(r': "([A-Z][^"]+)"',s): out.add(m)
for o in sorted(out):
    o2=o.replace("\\'","'")
    if o2 and o2 not in keys and re.search(r'[a-z]{2}',o2) and not re.search(r'[=;()]|className|=>',o2): print(repr(o2))
