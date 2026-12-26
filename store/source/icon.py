"""Draws the logo options into store/logos. CHOSEN is copied to store/icon.png.
Run: cd store/source && python3 icon.py (needs Google Chrome)."""
import os, shutil, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
CHOSEN = "B"

def lg(id, *stops, h=False):
    s = ''.join(f'<stop offset="{o}" stop-color="{c}"' + (f' stop-opacity="{a[0]}"' if a else '') + '/>' for o, c, *a in stops)
    return f'<linearGradient id="{id}" x1="0" y1="0" x2="{1 if h else 0}" y2="{0 if h else 1}">{s}</linearGradient>'
DEFS = '<defs>' + ''.join([
    lg('night', (0, '#070C36'), (.6, '#16217A'), (1, '#2438B8')),
    lg('cobalt', (0, '#1636C9'), (1, '#3F6BFF')),
    lg('forest', (0, '#0A4F3B'), (1, '#12805C')),
    lg('meadow', (0, '#0E9462'), (1, '#33C784')),
    lg('mint', (0, '#062C24'), (1, '#0C5241')),
    lg('day', (0, '#6FAEFF'), (.6, '#CDE6FF'), (1, '#FFF2CF')),
    lg('dawn', (0, '#4B3FA6'), (.45, '#D9587F'), (.8, '#FF9A5A'), (1, '#FFC878')),
    lg('dusk', (0, '#101A5E'), (.5, '#5B3FA8'), (.8, '#E2607A'), (1, '#FF9A5A')),
    lg('sun', (0, '#FFE25E'), (1, '#FFB31F')),
    lg('leaf', (0, '#4BD897'), (1, '#1FA56C')),
    lg('leafs', (0, '#C93F12'), (1, '#FF7A38'), h=True),
    lg('path', (0, '#FFF6D2'), (1, '#FFD98A')),
    lg('spill', (0, '#FFF1C4', 1), (1, '#FFC46A', .0)),
    lg('cream', (0, '#FFF8EA'), (1, '#FFE6BE')),
    '<radialGradient id="glow"><stop offset=".4" stop-color="#FFD968" stop-opacity=".8"/><stop offset="1" stop-color="#FFB04A" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="halo"><stop offset="0" stop-color="#FFCE7A" stop-opacity=".55"/><stop offset="1" stop-color="#FFB04A" stop-opacity="0"/></radialGradient>',
]) + '</defs>'
BG = lambda f: f'<rect width="1024" height="1024" fill="{f}"/>'
def sun(x, y, r): return f'<circle cx="{x}" cy="{y}" r="{r*1.9}" fill="url(#glow)"/><circle cx="{x}" cy="{y}" r="{r}" fill="url(#sun)"/>'
def hills(x0, x1, y, k=1, c=('#A5D6BE', '#5DB887', '#2F9468')):
    w = x1 - x0; p = lambda f: x0 + w * f
    return (f'<path d="M{x0} {y}C{p(.18)} {y-80*k} {p(.32)} {y-70*k} {p(.5)} {y-10*k}S{p(.82)} {y+20*k} {x1} {y-60*k}V1100H{x0}Z" fill="{c[0]}"/>'
            f'<path d="M{x0} {y+70*k}C{p(.2)} {y+10*k} {p(.4)} {y+15*k} {p(.6)} {y+50*k}S{p(.9)} {y+60*k} {x1} {y+20*k}V1100H{x0}Z" fill="{c[1]}"/>'
            f'<path d="M{x0} {y+120*k}C{p(.25)} {y+95*k} {p(.55)} {y+80*k} {x1} {y+118*k}V1100H{x0}Z" fill="{c[2]}"/>')
# winding path from a far point (x,y) down to the near edge; s scales it
def path(x, y, s=1, fill='url(#path)', o=1):
    pts = 'M0 0C70 14 118 40 96 78 76 112 -78 122 -112 190 -140 250 -30 300 -40 400 -46 470 -120 520 -170 560L110 560C190 470 200 400 160 330 128 276 20 262 34 216 48 172 176 150 184 88 190 34 90 4 0 0Z'
    return f'<path transform="translate({x} {y}) scale({s})" d="{pts}" fill="{fill}" opacity="{o}"/>'

R = {}
# A: the original door, ajar, brighter and much bigger, light and path spilling out
open_ = 'M430 190H700Q800 190 800 300V742H430Z'
R['A'] = (BG('url(#night)') + '<ellipse cx="610" cy="560" rx="560" ry="560" fill="url(#halo)"/>'
  + f'<clipPath id="ca"><path d="{open_}"/></clipPath><g clip-path="url(#ca)"><rect x="430" y="190" width="370" height="560" fill="url(#day)"/>{sun(662,352,74)}{hills(430,800,560)}{path(606,668,.62)}</g>'
  + '<path d="M560 742H712C742 800 700 836 600 868 470 910 420 950 400 1024H60C150 900 300 890 440 846 540 814 580 790 560 742Z" fill="url(#path)"/>'
  + '<path d="M430 190L238 118Q196 104 196 170V850L430 742Z" fill="url(#leaf)"/><circle cx="246" cy="500" r="22" fill="#FFE27A"/>')
# B: a doorway shaped like the letter D. Bg greens to compare; B is the one in use.
d = 'M286 176H520C704 176 806 318 806 512S704 848 520 848H286Z'
def dee(bg, k): return (BG(f'url(#{bg})') + f'<clipPath id="cb{k}"><path d="{d}"/></clipPath><g clip-path="url(#cb{k})"><rect x="286" y="176" width="520" height="672" fill="url(#cream)"/>{sun(560,400,106)}{hills(286,806,600,1.05)}{path(560,712,.62)}</g>')
R['B'] = dee('forest', 1)
R['B2'] = dee('meadow', 2)
R['B3'] = dee('mint', 3)
# C: arch seen straight on, sun rising in it
arch = 'M262 1024V470C262 316 374 200 512 200S762 316 762 470V1024Z'
R['C'] = (BG('#FF6A2B') + f'<path d="M172 1024V470C172 262 326 108 512 108S852 262 852 470V1024Z" fill="#FF8A45"/><clipPath id="cc"><path d="{arch}"/></clipPath><g clip-path="url(#cc)"><rect x="262" y="200" width="500" height="824" fill="url(#dusk)"/>{sun(512,560,128)}{hills(262,762,690,1.1,("#6A5AA8","#2B7A72","#17584C"))}{path(500,800,.75)}</g>')
# D: no door, just the view: sun over the hills and the path
R['D'] = (BG('url(#dawn)') + sun(560, 380, 168) + hills(0, 1024, 600, 1.7, ('#7A5FB0', '#2B8A78', '#155A4C')) + path(470, 772, 1.35))
# E: the door as a flat mark, two shapes and a sun
R['E'] = (BG('url(#cream)') + '<path d="M456 214H690Q800 214 800 330V790H456Z" fill="#2450F0"/><circle cx="628" cy="456" r="92" fill="url(#sun)"/><path d="M456 660C560 590 690 610 800 680V790H456Z" fill="#2F9468"/><path d="M456 214L262 146Q218 132 218 196V894L456 790Z" fill="url(#leaf)"/><circle cx="270" cy="540" r="22" fill="#FFE27A"/>')

OUT = '../logos'; os.makedirs(OUT, exist_ok=True); TMP = tempfile.mkdtemp()
def shot(name, html, w, h):
    f = f'{TMP}/{name}.html'; open(f, 'w').write(html)
    subprocess.run([CH, '--headless=new', f'--user-data-dir={TMP}/c-{name}', '--hide-scrollbars', '--allow-file-access-from-files', f'--window-size={w},{h}', f'--screenshot={os.path.abspath(OUT)}/{name}.png', f], capture_output=True, timeout=60)
svg = lambda k: f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{DEFS}{R[k]}</svg>'
if __name__ == '__main__':
    with ThreadPoolExecutor(3) as e: list(e.map(lambda k: shot(k, f'<body style="margin:0"><div style="line-height:0">{svg(k)}</div>', 1024, 1024), R))
    b = os.path.abspath(OUT); BS = ['B', 'B2', 'B3']
    im = lambda k, w: f'<img src="file://{b}/{k}.png" width="{w}" style="border-radius:{w*.225}px;margin:0 9px;vertical-align:bottom">'
    row = lambda bg: f'<div style="background:{bg};padding:34px 20px;white-space:nowrap">' + ''.join(f'<div style="display:inline-block;width:300px;text-align:center">{im(k,120)}{im(k,60)}{im(k,29)}</div>' for k in BS) + '</div>'
    shot('all', '<body style="margin:0;font:600 26px -apple-system;width:960px"><div style="padding:34px 20px 24px;background:#fff">' + ''.join(f'<div style="display:inline-block;width:300px;text-align:center">{im(k,260)}<div style="margin-top:14px">{k}</div></div>' for k in BS) + '</div>' + row('#E9EDF6') + row('#14161C'), 960, 740)
    subprocess.run(['sips', '-s', 'format', 'png', f'{b}/{CHOSEN}.png', '--out', '../icon.png'], capture_output=True)
    open('icon.svg', 'w').write(svg(CHOSEN))
