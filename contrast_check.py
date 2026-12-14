def L(h):
    h = h.lstrip('#')
    r = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in r]
    return .2126 * r[0] + .7152 * r[1] + .0722 * r[2]


def C(a, b):
    x, y = sorted([L(a), L(b)], reverse=True)
    return (x + .05) / (y + .05)


bg, sf, rs = '#0a0a0a', '#131210', '#1b1915'
fg = dict(text='#ece6d8', muted='#a79f8d', gold='#d6a84e', gold2='#f0c873', pos='#7fd27f',
          warn='#e0b04a', neg='#ff5a5a', info='#8fb7d6', disabled='#6f6657')
for k, v in fg.items():
    print(k, v, *["%.1f" % C(v, b) for b in (bg, sf, rs)])
print('btn text on gold', "%.1f" % C('#0a0a0a', '#d6a84e'))
hf = dict(text='#ffffff', muted='#d4d4d4', gold='#ffd666', pos='#8ff08f', warn='#ffc94d',
          neg='#ff7a7a', info='#a9d2f2')
for k, v in hf.items():
    print('hc', k, v, "%.1f" % C(v, '#000000'), "%.1f" % C(v, '#101010'))
print('hc btn', "%.1f" % C('#000000', '#ffd666'))
