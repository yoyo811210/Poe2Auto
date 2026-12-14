import json, io, sys
out = io.open('shots/334/summary.txt', 'w', encoding='utf8')
l = json.load(io.open('shots/334/smoke-layout.json', encoding='utf8'))
for r in l:
    bad = [(p, v['hScroll'], v['clipped'], v['ellipsisNoTitle'], v['innerScroll']) for p, v in r['pages'].items()
           if v['hScroll'] or v['clipped'] or v['ellipsisNoTitle'] or v['innerScroll']]
    out.write('%s @%s vp=%s drawerH=%s docH=%s bad=%s\n' % (r['size'], r['zoom'], r['viewportCss'], r['drawer']['hScroll'], r['drawer']['docHScroll'], json.dumps(bad, ensure_ascii=False)))
d = json.load(io.open('shots/334/smoke.json', encoding='utf8'))['p2']
for k, v in d['contrast'].items():
    out.write('CONTRAST %s %s\n' % (k, json.dumps(v, ensure_ascii=False)[:600]))
out.write('MODAL %s\n' % json.dumps(d.get('contrastModal'), ensure_ascii=False)[:600])
out.close()
