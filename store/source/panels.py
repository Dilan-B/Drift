"""Rebuilds store/screenshots, store/header.png and store/search.png.
Run: cd store/source && python3 panels.py (needs Google Chrome)."""
import os, random, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from icon import CH, DEFS, R, path, lg

P = [  # file, headline, sub
 ('plan.png', 'Get your<br>day done', 'Plan it, do it, show it.'),
 ('timelapse.png', 'Film yourself<br>doing the work', 'Every session becomes a short timelapse.'),
 ('friends.png', 'Show friends<br>what you did', 'Post your timelapse. See what they’re working on.'),
 ('pact.png', 'Make a pact<br>with a friend', 'Apps stay locked until you both finish a task.'),
 ('session.png', 'Nothing else<br>to open', 'Distracting apps stay blocked until you finish.'),
 ('prove.png', 'Proof, not<br>promises', 'Can’t record? Send a photo or a few words.'),
 ('claim.png', 'Breaks you<br>really earned', 'Trade finished work for 15 or 30 minutes.'),
 ('family.png', 'Families get it<br>done too', 'Parents set tasks. Kids earn their time.'),
]
W, H = 1320, 2868
N = len(P); TW = W * N
FONTS = '../../node_modules/@expo-google-fonts/onest'
CSS = f'''<!doctype html><meta charset="utf8"><style>
@font-face{{font-family:D;src:url(file://{os.path.abspath(FONTS)}/800ExtraBold/Onest_800ExtraBold.ttf)}}@font-face{{font-family:B;src:url(file://{os.path.abspath(FONTS)}/600SemiBold/Onest_600SemiBold.ttf)}}
*{{box-sizing:border-box}}body{{margin:0;overflow:hidden;position:relative}}svg{{position:absolute;top:0;left:0}}
h1{{margin:0;color:#fff;font-family:D;font-weight:400;letter-spacing:-.035em;line-height:1.02}}p{{margin:0;color:#fff;font-family:B;line-height:1.3}}
.ph{{position:absolute;background:#0B1026;box-shadow:0 0 0 .5vw #5566a0,0 60px 140px rgba(8,12,50,.5)}}.ph img{{display:block;width:100%;height:100%}}.isl{{position:absolute;left:50%;transform:translateX(-50%);background:#000}}
</style>'''
def phone(f, x, y, w, rot=0):
    b = w * .021; ih = (w - 2 * b) * 2622 / 1206
    return (f'<div class="ph" style="left:{x}px;top:{y}px;width:{w}px;height:{ih + 2*b}px;padding:{b}px;border-radius:{w*.144}px;box-shadow:0 0 0 {w*.005}px #5566a0,0 {w*.05}px {w*.13}px rgba(8,12,50,.5);transform:rotate({rot}deg)">'
            f'<img src="file://{os.path.abspath("shots/" + f)}" style="border-radius:{w*.124}px"><div class="isl" style="top:{w*.054}px;width:{w*.227}px;height:{w*.067}px;border-radius:{w*.04}px"></div></div>')
def cloud(x, y, w, o): return f'<g transform="translate({x} {y}) scale({w/140})"><path fill="#fff" opacity="{o}" d="M26 66C8 66 4 42 24 39 24 20 50 12 61 27 70 6 104 10 106 35 130 32 138 66 114 66Z"/></g>'
def sun(x, y, r): return f'<circle cx="{x}" cy="{y}" r="{r*2.1}" fill="url(#glow)"/><circle cx="{x}" cy="{y}" r="{r}" fill="url(#sun)"/>'
def ridge(w, h, y, amp, step, fill, ph=0):
    d = f'M{-step} {y}'; up = ph
    for x in range(-step, w + step, step):
        t = y - amp if up else y + amp; d += f'C{x+step*.4} {y+amp if up else y-amp} {x+step*.6} {t} {x+step} {t}'; up = not up
    return f'<path d="{d}V{h}H{-step}Z" fill="{fill}"/>'
random.seed(4)
STARS = lambda w, h, n, skip=lambda x, y: False: ''.join(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r}" fill="#fff" opacity="{o:.2f}"/>' for x, y, r, o in ((random.random()*w, random.random()*h, random.choice([2.5, 3.5, 5, 7]), random.uniform(.35, .95)) for _ in range(n)) if not skip(x, y))
SKY = '<defs>' + lg('h', (0, '#07203F'), (.2, '#0B4A5E'), (.4, '#12806B'), (.62, '#1C8A63'), (1, '#24956F'), h=True) + lg('v', (.3, '#CDEFB4', 0), (.7, '#8FDCA8', .55), (.9, '#E9F7C4', .8)) + lg('v2', (.25, '#fff', 0), (.8, '#E6F8E4', .8)) + lg('m1', (0, '#fff'), (.42, '#fff'), (.62, '#000'), h=True) + lg('m2', (.45, '#000'), (.68, '#fff'), h=True) \
  + lg('g1', (0, '#2E7F78'), (.4, '#5DB596'), (.7, '#A5D6BE'), h=True) + lg('g2', (0, '#17604F'), (.4, '#2F9270'), (.7, '#5DB887'), h=True) + lg('g3', (0, '#0C4239'), (.4, '#176350'), (.7, '#2F9468'), h=True) + '</defs>'
def scene(w, h, stars, sky_end=1.0):
    return (SKY + f'<mask id="k1"><rect width="{w}" height="{h}" fill="url(#m1)"/></mask><mask id="k2"><rect width="{w}" height="{h}" fill="url(#m2)"/></mask>'
      f'<rect width="{w}" height="{h}" fill="url(#h)"/><rect width="{w}" height="{h}" fill="url(#v)" mask="url(#k1)"/><rect width="{w}" height="{h}" fill="url(#v2)" mask="url(#k2)"/>' + stars)
# One picture across all eight: the sun comes up between 1 and 2 and is high by 7 and 8.
BG = (scene(TW, H, STARS(W*2.6, H*.6, 210, lambda x, y: 120 < y < 600 and 50 < x % W < W-50))
  + sun(W, 1690, 250) + sun(W*7, 800, 240)
  + cloud(2350, 1300, 760, .22) + cloud(3700, 700, 520, .25) + cloud(5080, 1500, 420, .6) + cloud(6340, 1250, 520, .7) + cloud(7450, 760, 460, .8) + cloud(8900, 1300, 520, .9) + cloud(10050, 760, 460, .9)
  + ridge(TW, H, 1960, 90, 700, 'url(#g1)') + ridge(TW, H, 2230, 80, 860, 'url(#g2)', 1) + ridge(TW, H, 2480, 60, 1000, 'url(#g3)')
  + ''.join(path(x, 2440, .95) for x in (W, W*3, W*5, W*7)))
SVG = lambda w, h, inner, x=0: f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" style="left:{x}px">{DEFS}{inner}</svg>'

TMP = tempfile.mkdtemp()
def shot(out, html, w, h):
    n = os.path.basename(out); f = f'{TMP}/{n}.html'; open(f, 'w').write(html)
    subprocess.run([CH, '--headless=new', f'--user-data-dir={TMP}/c-{n}', '--hide-scrollbars', '--allow-file-access-from-files', f'--window-size={w},{h}', f'--screenshot={os.path.abspath(out)}', f], capture_output=True, timeout=60)
def panel(i):
    f, h, s = P[i]
    shot(f'../screenshots/appstore-{i+1}.png', CSS + SVG(TW, H, BG, -i*W)
      + f'<h1 style="position:absolute;top:150px;width:{W}px;text-align:center;font-size:144px">{h}</h1><p style="position:absolute;top:478px;width:{W}px;padding:0 70px;text-align:center;font-size:49px">{s}</p>' + phone(f, 140, 740, 1040), W, H)

# Product page header, 3840 x 1646. Only the middle 1646 x 661 is always visible.
mark = R['B'][R['B'].index('<clipPath'):]
def header():
    w, h = 3840, 1646
    dusk = '<defs>' + lg('hs', (0, '#07203F'), (.45, '#0B4F5C'), (.8, '#2A9A80')) + '</defs>'
    shot('../header.png', CSS + SVG(w, h, dusk + f'<rect width="{w}" height="{h}" fill="url(#hs)"/>' + STARS(w, 900, 170, lambda x, y: 1080 < x < 2300 and 560 < y)
      + ridge(w, h, 1130, 60, 900, '#1F7F6C')
      + '<ellipse cx="2480" cy="850" rx="1000" ry="820" fill="url(#halo)"/>' + f'<g transform="translate(1990 440) scale(.76)">{mark}</g>' + ridge(w, h, 1270, 50, 1100, '#125A49', 1))
      + '<h1 style="position:absolute;left:1120px;top:640px;font-size:190px">Get your<br>day done</h1>', w, h)
# Search result image, 3:2.
def search():
    w, h = 3840, 2560
    shot('../search.png', CSS + SVG(w, h, '<defs>' + lg('ss', (0, '#0A5A45'), (.6, '#23A673'), (1, '#BDEBC9')) + f'</defs><rect width="{w}" height="{h}" fill="url(#ss)"/>' + sun(2700, 900, 420) + cloud(220, 260, 520, .5) + cloud(1500, 1500, 420, .35)
      + ridge(w, h, 1880, 90, 900, '#A5D6BE') + ridge(w, h, 2060, 70, 1100, '#5DB887', 1) + ridge(w, h, 2240, 50, 1300, '#2F9468') + path(900, 2190, .9))
      + '<h1 style="position:absolute;left:220px;top:640px;font-size:300px">Plan it.<br>Film it.<br>Finish it.</h1>' + phone('plan.png', 1990, 330, 900, -5) + phone('timelapse.png', 2780, 520, 900, 5), w, h)
if __name__ == '__main__':
    with ThreadPoolExecutor(3) as e: list(e.map(lambda j: j(), [*(lambda i=i: panel(i) for i in range(N)), header, search]))
