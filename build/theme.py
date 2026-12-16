# v13：朝・昼・夕・夜を「別の場所」に見えるくらい、画面ぜんぶの色・光・影を時間ごとに変える。
# ここで色の表を 1 つ持ち、src/css/base-time.css の「v13 の時間の着せかえ」の区画（@property・4 つの :root[data-time]・とけ合いの transition）を作る。
# 流し方：python3 theme.py（src/css/base-time.css の /*V13THEME-BEGIN*/〜/*V13THEME-END*/ を作り直す。何度流しても同じ）
import re, json, sys
from pathlib import Path
P = Path(__file__).resolve().parent / 'src' / 'css' / 'base-time.css'
T = ['day', 'morning', 'evening', 'night']
# 色（<color> で登録して、自動で時間が変わる時は 1.8 秒でとけ合う）
C = {
 'acc-ink': ['#ffffff', '#ffffff', '#ffffff', '#1a1f45'],
 'hband':   ['#c2410c', '#c2410c', '#c2410c', '#ff8a4c'],
 # 紙・面・字
 'page':     ['#fbf6ea', '#bfe3dc', '#f6c9a6', '#141a3a'],
 'paper':    ['#fffaf1', '#dff1ee', '#fde0c6', '#232a56'],
 'paper2':   ['#f6eedf', '#cde8e3', '#f8cfac', '#1c2249'],
 'line':     ['#eadfcb', '#b5d6d0', '#eab48c', '#3a427a'],
 'line2':   ['#d9c7a8', '#8fbcb5', '#d99a6c', '#535c9a'],
 'ink':     ['#43362f', '#1f3036', '#3d1f16', '#f6ead0'],
 'ink2':    ['#5c4d42', '#34474f', '#61331f', '#d9cba9'],
 'btn':      ['#fff8ea', '#d4efea', '#ffe3cc', '#2c346a'],
 'card':     ['#fffaf0', '#e2f4f1', '#ffe6d2', '#262e5e'],
 'bubp':     ['#fffcf5', '#e8f6f3', '#ffeadb', '#2a3264'],
 'rulec':    ['#f1e6d3', '#c4e1dc', '#f0c6a5', '#343c72'],
 'me':      ['#e8f2f9', '#d3e8f6', '#ecdcf3', '#33306a'],
 'me-line': ['#c9dcea', '#a9cbe3', '#cfb5e0', '#4d4a90'],
 'merule':  ['#d3e3ef', '#bcd8ec', '#dcc6ea', '#45428a'],
 'mefold':   ['#fbf6ea', '#d0e8e1', '#f9dcc4', '#eadab9'],
 'acc':     ['#ad4d17', '#1a6762', '#6e3178', '#f2c26b'],
 'acc-bg':  ['#fdebd6', '#c3e6e0', '#f0d6ee', '#3a3f7a'],
 'duty':    ['#fdf0cf', '#eef2d8', '#fde5bf', '#4a4470'],
 'duty-l':  ['#ecd9a6', '#d3dcae', '#efc68a', '#6d6499'],
 'field':   ['#a58a6c', '#5f7f80', '#9c6748', '#8f97c8'],
 'btn-off': ['#eadcc6', '#c9dedb', '#efcaa9', '#3a416f'],
 'navring': ['rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', '#ffd98a'],
 'navbg':    ['rgba(255,250,241,.92)', 'rgba(214,238,233,.92)', 'rgba(253,214,184,.92)', 'rgba(18,22,52,.9)'],
 'navln':    ['#eadfcb', '#b5d6d0', '#eab48c', '#3a427a'],
 'backdrop':['rgba(67,54,47,.45)', 'rgba(30,50,60,.42)', 'rgba(70,30,20,.45)', 'rgba(6,8,24,.62)'],
 'wl':      ['rgba(201,162,116,.38)', 'rgba(120,150,160,.32)', 'rgba(190,110,70,.35)', 'rgba(20,16,30,.4)'],
 'wood1':   ['#f1dcb6', '#e4e2d4', '#f3cca4', '#6f5b4b'],
 'wood2':   ['#ecd2a6', '#d9d6c4', '#e9b487', '#5b4a3e'],
 'sheet-hi':['#ffffff', '#ffffff', '#fff6ea', 'rgba(255,226,170,.22)'],
 'sheet-ln':['rgba(234,223,203,.9)', 'rgba(205,222,220,.9)', 'rgba(240,198,166,.9)', 'rgba(140,150,210,.3)'],
 'clip-ln': ['rgba(255,255,255,.75)', 'rgba(255,255,255,.8)', 'rgba(255,232,206,.75)', 'rgba(255,214,150,.42)'],
 'cshc':    ['rgba(104,74,40,.4)', 'rgba(64,92,124,.32)', 'rgba(130,50,30,.46)', 'rgba(10,12,40,.5)'],
 'cshc2':   ['rgba(104,74,40,.16)', 'rgba(64,92,124,.12)', 'rgba(130,50,30,.18)', 'rgba(10,12,40,.2)'],
 # 空の上の字（上の段のロゴ・状態）と、時間の札（あさの縁側 など）
 'sky-ink': ['#43362f', '#26343c', '#3f1d14', '#f4ecda'],
 'sky-ink2':['#5c4d42', '#3f525c', '#5e2c1c', '#d8daf0'],
 'chip-bg': ['#ffeeb8', '#e3e1f6', '#ffd2ad', '#3d4380'],
 'chip-ink':['#6a4508', '#37338c', '#76270b', '#ffe7b0'],
 'chip-ln': ['#f2d27a', '#c6c2ea', '#f3b07e', '#4d4f78'],
 # 影と光（向きと色）。key＝落ちる影・ambient＝接地の影・glow＝夜の行灯の光
 'ksc':     ['rgba(110,78,42,.5)', 'rgba(64,96,130,.34)', 'rgba(150,62,28,.46)', 'rgba(6,8,26,.6)'],
 'kac':     ['rgba(110,78,42,.24)', 'rgba(64,96,130,.16)', 'rgba(150,62,28,.22)', 'rgba(6,8,26,.36)'],
 'kgl':     ['rgba(255,200,120,0)', 'rgba(255,255,255,0)', 'rgba(255,170,90,.18)', 'rgba(255,188,96,.55)'],
 'acc-sh':  ['rgba(150,70,20,.75)', 'rgba(20,96,90,.5)', 'rgba(110,40,100,.6)', 'rgba(255,190,100,.55)'],
 'lit':     ['rgba(255,255,255,.95)', 'rgba(255,255,255,.95)', 'rgba(255,196,130,.55)', 'rgba(255,255,255,.08)'],
 'sb':      ['#a07a50', '#5f757c', '#a5654a', '#9aa2cf'],
 'sbh':     ['#86633e', '#4b6067', '#8a4f38', '#b9bfe2'],
 # v9 の空（下の層）。v13 で もっと はっきり
 'sun':     ['rgba(255,244,196,.98)', 'rgba(226,244,238,.98)', 'rgba(255,214,150,.95)', 'rgba(60,72,146,.8)'],
 'sun2':    ['rgba(255,246,212,.55)', 'rgba(190,230,218,.72)', 'rgba(255,190,140,.6)', 'rgba(36,44,104,.45)'],
 'sky':     ['#a9d7f1', '#c4e6cf', '#f29a63', '#0f1438'],
 'sky0':    ['rgba(169,215,241,0)', 'rgba(196,230,207,0)', 'rgba(242,154,99,0)', 'rgba(15,20,56,0)'],
 'sky50':   ['rgba(169,215,241,.5)', 'rgba(196,230,207,.5)', 'rgba(242,154,99,.55)', 'rgba(15,20,56,.6)'],
 'veil':    ['rgba(255,255,255,0)', 'rgba(250,192,182,.72)', 'rgba(190,96,156,.6)', 'rgba(196,206,255,.3)'],
 'grass':   ['rgba(176,222,160,.78)', 'rgba(170,214,198,.66)', 'rgba(228,180,120,.62)', 'rgba(36,70,84,.62)'],
 'grass75': ['rgba(176,222,160,.8)', 'rgba(170,214,198,.7)', 'rgba(228,180,120,.66)', 'rgba(36,70,84,.66)'],
 'grass2':  ['rgba(200,232,186,.45)', 'rgba(206,232,224,.42)', 'rgba(240,200,160,.4)', 'rgba(40,52,96,.4)'],
 'base':     ['#fbf6ea', '#d0e8e1', '#f9dcc4', '#1f2448'],
 'leaf':    ['#cfe7c1', '#cde5d3', '#e8cfa6', '#2c3a52'],
 'rsun':    ['rgba(255,244,196,.95)', 'rgba(254,252,244,.97)', 'rgba(255,190,120,.7)', 'rgba(255,186,104,.34)'],
 'rsun2':   ['rgba(255,246,212,.5)', 'rgba(232,242,247,.55)', 'rgba(255,170,130,.4)', 'rgba(255,186,104,.1)'],
 'rp1':      ['#fdf8ee', '#d2eae3', '#fbd0ac', '#262c5a'],
 'rp2':      ['#f9f1e1', '#bfe0d6', '#f0aa80', '#1b2047'],
 'shl':     ['rgba(214,190,150,.5)', 'rgba(150,176,186,.42)', 'rgba(214,130,80,.42)', 'rgba(150,160,224,.18)'],
 'wsky':    ['rgba(169,215,241,.42)', 'rgba(196,230,207,.5)', 'rgba(242,154,99,.45)', 'rgba(26,32,76,.9)'],
 'wleaf':   ['rgba(207,231,193,.75)', 'rgba(198,228,214,.75)', 'rgba(232,200,150,.75)', 'rgba(32,52,70,.92)'],
 'sheet':    ['rgba(255,251,243,.9)', 'rgba(200,232,224,.96)', 'rgba(252,214,182,.95)', 'rgba(30,36,76,.97)'],
 'sheet2':   ['rgba(255,251,243,.92)', 'rgba(200,232,224,.97)', 'rgba(252,214,182,.96)', 'rgba(30,36,76,.97)'],
 'shc':     ['rgba(92,62,32,.58)', 'rgba(70,84,118,.4)', 'rgba(120,40,40,.55)', 'rgba(14,14,46,.6)'],
 'shc2':    ['rgba(92,62,32,.44)', 'rgba(70,84,118,.28)', 'rgba(120,40,40,.38)', 'rgba(14,14,46,.36)'],
 # 縁側の絵に重ねる色（掛け算・スクリーン）
 'tv1':     ['#ffffff', '#d6ebf0', '#ffcfa2', '#8b91c8'],
 'tv2':     ['#ffffff', '#cfe6ea', '#f9b686', '#7077b2'],
 'tv3':     ['#ffffff', '#cbe5e4', '#f1a176', '#5e65a2'],
 'tv4':     ['#ffffff', '#c4e4da', '#e3988a', '#4d5692'],
 'tv5':     ['#ffffff', '#c9e3e3', '#d38c98', '#454d86'],
 'th1':     ['#ffffff', '#fff5ee', '#ffe6c8', '#b9b9de'],
 'th2':     ['#ffffff', '#d8e4f4', '#e39aae', '#d8c0b4'],
 'tg1':     ['rgba(0,0,0,0)', 'rgba(255,214,196,.5)', 'rgba(255,146,56,.62)', 'rgba(0,0,0,0)'],
 'tg2':     ['rgba(0,0,0,0)', 'rgba(232,242,252,.3)', 'rgba(255,176,116,.26)', 'rgba(255,196,124,.26)'],
 'tg3':     ['rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(255,186,110,.4)'],
 'tg4':     ['rgba(0,0,0,0)', 'rgba(240,248,252,.62)', 'rgba(255,160,150,.2)', 'rgba(130,150,230,.14)'],
 'bt':      ['#ffffff', '#e1e8ec', '#f2b68a', '#7d82b6'],
}
# 数・長さ
N = {
 'tone': ('<number>', ['0', '1', '1', '1']),
 'fly':  ('<number>', ['0', '0', '0', '1']),
 'sunr': ('<percentage>', ['70%', '70%', '84%', '84%']),
 'shx':  ('<length>', ['0px', '4px', '11px', '0px']),
 'shy':  ('<length>', ['4px', '7px', '6px', '5px']),
 'shb':  ('<length>', ['7px', '14px', '10px', '16px']),
}
# 時間の札の頭の印は page-body.html の中の svg（data: の画像は CSP の img-src で読めないので使わない）。下の ICON は使っていない（形の控え）
ICON = {
 'morning': "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><path d='M3 14h14' stroke='#4a7fa8' stroke-width='2' stroke-linecap='round'/><path d='M5.5 13a4.5 4.5 0 0 1 9 0z' fill='#f08a64'/><path d='M10 4.5v2M4.6 6.8l1.4 1.4M15.4 6.8L14 8.2' stroke='#f08a64' stroke-width='1.8' stroke-linecap='round'/><path d='M5 17h10' stroke='#9cc3dc' stroke-width='1.6' stroke-linecap='round'/></svg>",
 'day': "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><circle cx='10' cy='10' r='4.2' fill='#f2a20f'/><path d='M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M15.8 4.2l-1.7 1.7M5.9 14.1l-1.7 1.7' stroke='#f2a20f' stroke-width='1.8' stroke-linecap='round'/></svg>",
 'evening': "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><path d='M4 13a6 6 0 0 1 12 0z' fill='#e2531e'/><path d='M2 13.2h16' stroke='#8a3a7a' stroke-width='2' stroke-linecap='round'/><path d='M5 16h10M7.5 18.4h5' stroke='#e2531e' stroke-width='1.6' stroke-linecap='round'/></svg>",
 'night': "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><path d='M12.6 2.6a7.6 7.6 0 1 0 4.8 12.6A6.2 6.2 0 0 1 12.6 2.6z' fill='#ffd36e'/><path d='M16 3.2l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z' fill='#fff2c4'/></svg>",
}
def uri(svg): return 'url("data:image/svg+xml,' + svg.replace('%', '%25').replace('#', '%23').replace('<', '%3C').replace('>', '%3E').replace('"', "'") + '")'
for k, v in C.items(): assert len(v) == 4, k
out = ['/*V13THEME-BEGIN*/',
 '/* ── v13：時間の着せかえ（theme.py が作る区画。手で直さない）──',
 '   朝・昼・夕・夜を「別の場所」に見えるくらい、空だけでなく 紙・カード・ボタン・字・影・光・縁側の絵の色まで時間ごとに変える。',
 '   色・影の向きは登録した変数なので、自動で時間帯が変わる時は 1.8 秒でとけ合う（tfade。動きを止めた時は一瞬）。',
 '   影の向き：朝は左上の低い光で右下へ やわらかく青い影・昼は真上の光で短く くっきり・夕方は左の低い日で右へ長く赤い影・夜は影が沈み、行灯の光が紙のまわりに にじむ */']
for k, v in C.items(): out.append('@property --%s{syntax:\'<color>\';inherits:true;initial-value:%s}' % (k, v[0]))
for k, (syn, v) in N.items(): out.append('@property --%s{syntax:\'%s\';inherits:true;initial-value:%s}' % (k, syn, v[0]))
for i, t in enumerate(T):
    sel = ':root' if t == 'day' else ':root[data-time="%s"]' % t
    vals = ['--%s:%s' % (k, v[i]) for k, v in C.items()] + ['--%s:%s' % (k, v[1][i]) for k, v in N.items()]
    out.append(sel + '{' + ';'.join(vals) + '}')
props = list(C) + list(N)
out.append(':root.tfade{transition:' + ','.join('--%s 1.8s ease' % k for k in props) + '}')
out.append('/*V13THEME-END*/')
blk = '\n'.join(out)
s = open(P, encoding='utf-8').read()
if '/*V13THEME-BEGIN*/' in s:
    s = re.sub(r'/\*V13THEME-BEGIN\*/.*?/\*V13THEME-END\*/', lambda m: blk, s, flags=re.S)
else:
    at = s.index('/* 縁側の絵の上に重ねる色')
    s = s[:at] + blk + '\n' + s[at:]
open(P, 'w', encoding='utf-8').write(s)
json.dump({'T': T, 'C': C, 'N': {k: v[1] for k, v in N.items()}}, open('.local/tests/v15test/palette.json', 'w'), ensure_ascii=False, indent=1)
print('theme block', len(blk), 'chars;', len(props), 'registered props')
