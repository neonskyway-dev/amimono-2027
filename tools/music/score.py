#!/usr/bin/env python3
"""「編みまして」 オリジナル曲。ヘ長調・テンポ 96。映像の場面と 1 拍ずつ合わせてある。

    SAMPLES=<音源フォルダ> python3 tools/music/score.py film|ambient|open

音源は VCSL / VSCO 2 CE（どちらも CC0）。木琴・ベース・編み針の音は、ここで計算して作る。
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

from engine import SR, Inst, Mix, conv, comp, env, filt, hall, limiter, lufs, peq, shelf

OUT = Path(__file__).resolve().parents[2] / 'public/audio'
B = 0.625
rng = np.random.default_rng(27)
NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def n(s):
    return NOTE[s[0]] + (s[1] == '#') - (s[1] == 'b') + 12 * (int(s[-1]) + 1)


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


# ---- 計算で作る楽器
def marimba(m, vel=.6):
    f = hz(m); t = np.arange(int(1.7 * SR)) / SR
    d = .16 + .55 * np.exp(-(m - 48) / 22)
    y = np.sin(2 * np.pi * f * t) * np.exp(-t / d)
    y += (.10 + .22 * vel) * np.sin(2 * np.pi * f * 3.93 * t + .3) * np.exp(-t / (d * .26))
    y += (.03 + .12 * vel) * np.sin(2 * np.pi * f * 9.6 * t) * np.exp(-t / (d * .09)) * (f * 9.6 < 15000)
    th = filt(rng.standard_normal((len(t), 1)), 'bandpass', (300, 2400), 2)[:, 0] * np.exp(-t / .007) * (.3 + .5 * vel)
    y = (y + th) * np.minimum(1, t / .0016)
    return np.stack([y, y], 1).astype(np.float32) * vel


def bass(m, dur, vel=.7):
    """指ではじくウッドベース"""
    f = hz(m); k = int((dur + .25) * SR); t = np.arange(k) / SR; y = np.zeros(k)
    for h in range(1, 15):
        y += (1 / h ** 1.15) * abs(np.sin(h * np.pi * .21)) * np.sin(2 * np.pi * f * h * np.sqrt(1 + .00012 * h * h) * t) * np.exp(-t * (1.4 + .85 * h))
    y += filt(rng.standard_normal((k, 1)), 'bandpass', (120, 900), 2)[:, 0] * np.exp(-t / .016) * .55
    y = np.tanh(y * 1.5) * np.minimum(1, t / .004)
    return (np.stack([y, y], 1) * env(k, 0, .12)).astype(np.float32) * vel


def click(vel=.5, pitch=1.):
    """竹の編み針どうしが触れる音"""
    t = np.arange(int(.09 * SR)) / SR; y = np.zeros(len(t))
    for f, a, d in ((1780, 1, .011), (2950, .6, .007), (4700, .35, .004)):
        y += a * np.sin(2 * np.pi * f * pitch * rng.uniform(.985, 1.015) * t) * np.exp(-t / d)
    y += rng.standard_normal(len(t)) * np.exp(-t / .0016) * .5
    return np.stack([y, y], 1).astype(np.float32) * vel


def clap(vel=.5):
    t = np.arange(int(.22 * SR)) / SR; y = np.zeros((len(t), 2), np.float32)
    for o in (0, .009, .019, .024):
        i = int(o * SR); w = filt(rng.standard_normal((len(t) - i, 2)), 'bandpass', (900, 3600), 2) * np.exp(-t[:len(t) - i] / (.011 if o < .02 else .045))[:, None]
        y[i:] += w
    return y * vel


def shaker(vel=.3):
    t = np.arange(int(.1 * SR)) / SR
    return (filt(rng.standard_normal((len(t), 2)), 'highpass', 6000, 2) * (np.minimum(1, t / .018) * np.exp(-t / .026))[:, None]).astype(np.float32) * vel


def boing(m, vel=.5):
    """羊がとびあがる音。木琴の音がふわっと上がって降りる"""
    t = np.arange(int(.62 * SR)) / SR
    p = hz(m) * 2 ** ((9 * np.sin(np.pi * np.minimum(1, t / .56))) / 12); ph = 2 * np.pi * np.cumsum(p) / SR
    y = (np.sin(ph) + .22 * np.sin(2 * ph) + .08 * np.sin(3 * ph)) * np.minimum(1, t / .02) * np.exp(-t / .34) * np.minimum(1, (t[-1] - t) / .06)
    return np.stack([y, y], 1).astype(np.float32) * vel


class Band:
    def __init__(s, length):
        s.m = Mix(length)
        s.glock = Inst('vcsl_Glockenspiel', norm='peak'); s.harp = Inst('vcsl_Concert_Harp', norm='peak'); s.bell = Inst('vcsl_Hand_Chimes', norm='peak')
        s.vl = Inst('vsco_Strings_Violin_Section_susVib'); s.va = Inst('vsco_Strings_Viola_Section_susvib'); s.vc = Inst('vsco_Strings_Cello_Section_susvib')
        s.sp = [Inst('vsco_Strings_Violin_Section_Spic', norm='peak'), Inst('vsco_Strings_Viola_Section_spic', norm='peak'), Inst('vsco_Strings_Cello_Section_spic', norm='peak')]
        s.flute = Inst('vsco_Flute_susvib'); s.rec = Inst('vcsl_Baroque_Alto_Recorder_SusVib')

    def jit(s, a=.006):
        return rng.normal(0, a)

    def mar(s, p, t, v=.6, pan=-.15): s.m.add('mar', marimba(n(p) if isinstance(p, str) else p, v), t + s.jit(.004), .5, pan)
    def glo(s, p, t, v=.5, pan=.25): s.m.add('glock', s.glock.raw(n(p) if isinstance(p, str) else p, 2.6, v) * env(int(2.6 * SR), 0, 1.4), t + s.jit(.003), .34 * v, pan)
    def har(s, p, t, v=.5, pan=.35, d=2.6): s.m.add('harp', s.harp.raw(n(p) if isinstance(p, str) else p, d, v) * env(int(d * SR), 0, d * .6), t + s.jit(), .5 * v, pan)
    def chi(s, p, t, v=.5, pan=0.): s.m.add('bell', s.bell.raw(n(p), 4.5, v) * env(int(4.5 * SR), 0, 2.5), t, .42 * v, pan)
    def bas(s, p, t, d=.55, v=.7): s.m.add('bass', bass(n(p), d, v), t + s.jit(.004), .62)

    def piz(s, p, t, v=.5):
        m = n(p) if isinstance(p, str) else p; i = 0 if m >= 67 else 1 if m >= 55 else 2; k = int(.42 * SR); tt = np.arange(k) / SR
        y = s.sp[i].raw(m, .42, .5) * np.exp(-tt / .085)[:, None]
        s.m.add('pizz', filt(y.astype(np.float32), 'lowpass', 4200, 1), t + s.jit(), .8 * v, (.4, .1, -.3)[i])

    def pad(s, ps, t, d, v=.4, swell=None):
        for p in ps:
            m = n(p); ins, pan = (s.vl, -.35) if m >= 64 else (s.va, .2) if m >= 53 else (s.vc, .35); k = int((d + .5) * SR)
            y = ins.raw(m, d + .5, v) * env(k, .28, .5)
            if swell: y = y * np.linspace(swell[0], swell[1], k)[:, None]
            s.m.add('str', y.astype(np.float32), t - .05, .17 * v, pan)

    def sing(s, line, t0, ins='rec', v=.5, up=0, pan=-.1):
        b = 0.
        for p, d in line:
            if p:
                i = s.rec if ins == 'rec' else s.flute; k = int((d * B + .06) * SR)
                s.m.add(ins, i.raw(n(p) + up, d * B + .06, v) * env(k, .035, .09), t0 + b * B + s.jit(.008), .2 * v, pan)
            b += d

    def tune(s, line, t0, v=.6, up=0, glock=0., harm=0):
        b = 0.
        for p, d in line:
            if p:
                s.mar(n(p) + up, t0 + b * B, v)
                if d >= 1.5: [s.mar(n(p) + up, t0 + (b + j / 4) * B, v * (.42 + .1 * (j % 2)), -.05) for j in range(2, int(d * 4))]
                if glock: s.glo(n(p) + 12 + up, t0 + b * B, glock)
                if harm: s.mar(n(p) + up - harm_of(p), t0 + b * B + .004, v * .6, .2)
            b += d

    def groove(s, t0, bars, chords, v=1., clap_on=True):
        """ベース・ピチカートの裏打ち・手拍子"""
        for i in range(bars * 2):
            root, notes = chords[i % len(chords)]; t = t0 + i * 2 * B
            s.bas(root, t, .5, .78 * v); fifth = n(root) + 7; s.m.add('bass', bass(fifth if fifth < 50 else fifth - 12, .4, .58 * v), t + B, .62)
            for k in (.5, 1.5): [s.piz(p, t + k * B, .55 * v) for p in notes]
            if clap_on: s.m.add('clap', clap(.5 * v), t + B + s.jit(.003), .30, .1)
            for k in range(8): s.m.add('shake', shaker(.5 if k % 2 == 0 else .9), t + k / 4 * B + (.02 if k % 2 else 0), .10 * v, -.35)


def harm_of(p):
    """メロディーの下につける三度（ヘ長調の中で）"""
    scale = [0, 2, 4, 5, 7, 9, 10]; pc = n(p) % 12
    if pc not in scale: return 4
    low = scale[(scale.index(pc) - 2) % 7]; return (pc - low) % 12


F, Dm, Bb, C7, Gm, Am = ('F2', ('A4', 'C5', 'F4')), ('D2', ('A4', 'D5', 'F4')), ('Bb1', ('Bb4', 'D5', 'F4')), ('C2', ('Bb4', 'E4', 'G4')), ('G1', ('Bb4', 'D5', 'G4')), ('A1', ('A4', 'C5', 'E4'))
THEME = [[('C5', .5), ('F5', .5), ('A5', .75), ('G5', .25), ('F5', .5), ('G5', .5), ('A5', .5), ('C6', .5)],
         [('D6', 1), ('Bb5', .5), ('D6', .5), ('C6', 1.5), ('A5', .5)],
         [('Bb5', .5), ('A5', .5), ('G5', .5), ('D5', .5), ('E5', .5), ('G5', .5), ('Bb5', .5), ('E5', .5)],
         [('F5', 2)]]


def film():
    s = Band(46.)
    knit = lambda t, v, p=1.: s.m.add('click', click(v, p), t, .30, .15 if p > 1 else -.1)
    # 0–5 ひと目ずつ編む（16分音符 = 1目）→ 一気に
    pat = ['F4', 'C5', 'A4', 'F5', 'C5', 'A4', 'G4', 'C5', 'F4', 'D5', 'A4', 'F5', 'D5', 'A4', 'G4', 'C5']
    for i in range(32):
        t = .1 + i * B / 4; knit(t, .62 if i % 4 == 0 else .36, 1.12 if i % 2 else 1.)
        if t < 5.0 and (i % 2 == 0 or i > 11): s.mar(pat[i % 16], t, .30 + .012 * i + (.12 if i % 4 == 0 else 0))
    for i in range(4): s.har(['F3', 'C4', 'F4', 'A4'][i], .1 + i * .02, .4, .3, 3.)
    for i in range(4): s.har(['D3', 'A3', 'D4', 'F4'][i], 2.5 + i * .02, .45, .3, 3.)
    s.bas('F2', .1, 1.6, .5); s.bas('D2', 2.5, 1., .6); s.bas('Bb1', 3.75, .9, .6)
    for i in range(20):
        u = i / 20; s.mar(n('F4') + [0, 2, 4, 5, 7, 9, 10][i % 7] + 12 * (i // 7), 3.75 + 1.25 * (1 - (1 - u) ** .8), .16 + .2 * u, -.3 + .6 * u)
        knit(3.75 + 1.25 * u, .3, 1.1 + .4 * u)
    s.pad(['F3', 'Bb3', 'D4', 'G4'], 3.6, 1.35, .45, (.2, 1.3))
    # 5–15 羊の夜。子守歌のように、だんだん目が覚めていく
    s.chi('F5', 5., .5); s.har('F3', 5., .5); s.har('C4', 5.02, .5); s.har('A4', 5.04, .5)
    for i, (c, l) in enumerate([(F, 'F3 C4 A4 C5'), (F, 'F3 A3 C4 F4'), (Dm, 'D3 A3 F4 A4'), (Dm, 'D3 A3 D4 F4'), (Bb, 'Bb2 F3 D4 F4'), (Gm, 'G2 D3 Bb3 D4'), (C7, 'C3 G3 Bb3 E4')]):
        t = 5. + i * 2 * B; s.bas(c[0], t, .9, .55)
        for k, p in enumerate(l.split()): s.har(p, t + k * B / 2, .42, .3)
        if i > 3: [s.piz(p, t + k * B, .42) for p in c[1] for k in (.5, 1.5)]
    s.pad(['F3', 'C4', 'A4'], 5., 2.5, .3); s.pad(['D3', 'A3', 'F4'], 7.5, 2.5, .3); s.pad(['Bb2', 'F3', 'D4', 'F4'], 10., 1.25, .33); s.pad(['G3', 'Bb3', 'D4'], 11.25, 1.25, .36); s.pad(['C3', 'G3', 'Bb3', 'E4'], 12.5, 1.2, .42, (.6, 1.3))
    s.sing([('A4', 1.5), ('G4', .5), ('A4', 1), ('C5', 1), ('D5', 1.5), ('C5', .5), ('A4', 2)], 5., 'flute', .42)
    for i, (t, p) in enumerate(zip([6.25, 7.5, 8.75, 10, 10.625, 11.25, 11.875, 12.5], ['C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'Bb5', 'C6'])):
        s.m.add('boing', boing(n(p) - 17, .5), t - .3, .20, .1); s.glo(p, t, .62); s.glo(n(p) + 12, t + .03, .25)
        s.m.add('click', click(.5, .55), t + .30, .5); s.m.add('click', click(.4, .5), t + .36, .45)
    for i in range(8): s.m.add('clap', clap(.25 + .07 * i), 12.5 + i * B / 4, .16)
    for i in range(10): s.har(n('C4') + [0, 2, 4, 5, 7, 9, 10][i % 7] + 12 * (i // 7), 13.1 + i * .06, .3 + .03 * i, -.2 + .05 * i, 1.6)
    # 13.75 年が明ける
    for p, v in (('F4', .9), ('C5', .8), ('A5', .8), ('F5', .9), ('C6', .6)): s.chi(p, 13.75, v, rng.uniform(-.4, .4))
    for p in ('F2', 'F3', 'C4', 'A4', 'F5'): s.har(p, 13.75, .8)
    s.bas('F2', 13.75, 1.2, .85); s.pad(['F3', 'C4', 'A4', 'C5', 'F5'], 13.75, 1.3, .5); s.m.add('clap', clap(.8), 13.75, .3)
    for i, p in enumerate(['F6', 'C6', 'A5', 'C6', 'F6', 'A6']): s.glo(p, 13.75 + i * B / 4, .6 - .05 * i, -.3 + .12 * i)
    # 15–22.5 初日の出
    s.groove(15., 1, [Bb, C7], .7, False)
    s.pad(['Bb2', 'F3', 'D4', 'F4'], 15., 1.25, .42, (.7, 1.1)); s.pad(['C3', 'G3', 'E4', 'Bb4'], 16.25, 1.2, .5, (.8, 1.4))
    s.tune([('D5', .5), ('F5', .5), ('Bb5', .75), ('A5', .25), ('G5', .5), ('A5', .5), ('Bb5', .5), ('C6', .5)], 15., .52, 0, .25)
    for i in range(8): s.har(n('C4') + [0, 4, 7, 10][i % 4] + 12 * (i // 4), 16.9 + i * .07, .4, -.3 + .08 * i, 1.6)
    s.groove(17.5, 2, [F, Dm, Gm, C7], 1.)
    for c, t in ((['F3', 'C4', 'A4', 'F5'], 17.5), (['D3', 'A3', 'F4', 'D5'], 18.75), (['G3', 'Bb3', 'D4', 'Bb4'], 20.), (['C3', 'G3', 'E4', 'C5'], 21.25)): s.pad(c, t, 1.25, .5)
    s.tune(THEME[0], 17.5, .62, 0, .36, 1); s.tune(THEME[2], 20., .62, 0, .36, 1)
    s.sing([('C5', .5), ('F5', .5), ('A5', 1), ('F5', .5), ('G5', .5), ('A5', .5), ('C6', .5)], 17.5, 'rec', .5, -12); s.sing([('Bb5', 1), ('G5', .5), ('D5', .5), ('E5', 1), ('G5', 1)], 20., 'rec', .5, -12)
    # 22.5–25 ほどける
    s.bas('F2', 22.5, .5, .7); [s.piz(p, 22.5, .7) for p in F[1]]
    for i in range(26):
        u = i / 26; s.mar(n('F6') - [0, 2, 3, 5, 7, 8, 10][i % 7] - 12 * (i // 7), 22.55 + 2. * (1 - (1 - u) ** 1.5), .50 - .25 * u, .5 - u)
    k = int(1.9 * SR); t = np.arange(k) / SR
    zipp = filt(rng.standard_normal((k, 2)), 'bandpass', (1200, 5200), 2) * ((.5 + .5 * np.sin(2 * np.pi * np.cumsum(14 + 22 * t) / SR)) ** 3 * np.sin(np.pi * np.minimum(1, t / 1.9)))[:, None]
    s.m.add('shake', zipp.astype(np.float32), 22.6, .09)
    s.chi('C5', 24.55, .3)
    # 25–30 名前を編む
    for i in range(64):
        t = 25. + i * B / 8; grow = max(0, (t - 27.5) / 2.5)
        if t < 29.7: knit(t, (.5 if i % 4 == 0 else .2) * (1 - .3 * grow), 1.15 if i % 2 else 1.)
    for i, p in enumerate(['C6', 'F6', 'A6', 'G6', 'F6', 'G6', 'A6', 'C7']): s.glo(p if p != 'C7' else n('C7'), 25. + i * B / 2, .42, .1)
    for i, p in enumerate(['F4', 'C5', 'A4', 'C5', 'F4', 'C5', 'A4', 'C5']): s.mar(p, 25. + i * B / 2, .34)
    s.har('F3', 25., .5); s.har('C4', 25.02, .4); s.har('D3', 26.25, .5); s.har('A3', 26.27, .4); s.bas('F2', 25., 1., .45); s.bas('D2', 26.25, 1., .5)
    s.pad(['F3', 'C4', 'A4'], 25., 1.25, .24); s.pad(['D3', 'A3', 'F4'], 26.25, 1.25, .28)
    s.pad(['Bb2', 'F3', 'D4', 'Bb4'], 27.5, 1.25, .42, (.7, 1.2)); s.pad(['C3', 'G3', 'E4', 'Bb4', 'C5'], 28.75, 1.1, .55, (.8, 1.9))
    for i in range(8): s.bas('Bb1' if i < 4 else 'C2', 27.5 + i * B / 2, .24, .45 + .04 * i); [s.piz(p, 27.5 + i * B / 2, .3 + .05 * i) for p in (Bb if i < 4 else C7)[1]]
    for i in range(30):
        u = i / 30; s.mar(n('D4') + [0, 1, 3, 5, 7, 8, 10][i % 7] + 12 * (i // 7) if i < 22 else n('C7') - (i % 2) * 5, 27.5 + 2.35 * u, .22 + .34 * u, -.4 + .8 * u)
    for i in range(12): s.m.add('clap', clap(.2 + .06 * i), 28.75 + i * B / 6, .14)
    for i in range(14): s.har(n('C4') + [0, 2, 4, 5, 7, 9, 10][i % 7] + 12 * (i // 7), 29.3 + i * .045, .4, -.5 + .07 * i, 1.4)
    # 30–37.5 名前が現れる。全員で
    for p, v in (('F4', 1.), ('A4', .8), ('C5', .9), ('F5', 1.), ('A5', .8)): s.chi(p, 30., v, rng.uniform(-.5, .5))
    for p in ('F2', 'C3', 'F3', 'A4', 'C5', 'F5'): s.har(p, 30., .8)
    s.m.add('clap', clap(1.), 30., .34)
    prog = [F, Am, Bb, F, Gm, C7]; s.groove(30., 3, prog, 1.06)
    for c, t in zip((['F3', 'C4', 'A4', 'F5'], ['A3', 'C4', 'E4', 'A5'], ['Bb2', 'F3', 'D4', 'Bb4', 'F5'], ['A2', 'F3', 'C4', 'A4', 'F5'], ['G3', 'D4', 'Bb4', 'G5'], ['C3', 'G3', 'E4', 'C5', 'Bb5']), np.arange(6) * 1.25 + 30): s.pad(c, t, 1.25, .58)
    for i, l in enumerate((THEME[0], THEME[1], THEME[2])):
        t = 30. + i * 2.5; s.tune(l, t, .68 if i < 2 else .58, 0, .44 if i < 2 else .36, 1); s.sing(l, t, 'flute', .5, 0, .15); s.sing(l, t, 'rec', .45, -12)
    # 37.5– 編みあがり
    for p in ('F2', 'C3', 'F3', 'A3', 'C4', 'F4'): s.har(p, 37.5 + rng.uniform(0, .03), .6, .2, 3.5)
    s.bas('F2', 37.5, 1.4, .75); s.mar('F5', 37.5, .6); s.glo('F6', 37.5, .5); [s.piz(p, 37.5, .6) for p in F[1]]; s.pad(['F3', 'C4', 'A4', 'F5'], 37.5, 2.3, .36, (1., .5))
    for i, p in enumerate(['C5', 'F5', 'A5', 'C6']): s.mar(p, 38.75 + i * B / 2, .40 - .03 * i)
    s.chi('F5', 40., .5); s.chi('A5', 40.02, .35); s.glo('F6', 40., .4); s.glo('C7', 40.3, .2)
    for i, p in enumerate(['F3', 'C4', 'F4', 'A4', 'C5', 'F5']): s.har(p, 40. + i * .05, .5, .3, 4.)
    s.bas('F2', 40., 1.8, .6)
    return s.m


def ambient():
    """編み地を眺めているあいだの、くり返す 8 小節"""
    s = Band(46.)
    chords = [('F2', 'F3 C4 A4 C5'), ('D2', 'D3 A3 F4 A4'), ('Bb1', 'Bb2 F3 D4 F4'), ('C2', 'C3 G3 Bb3 E4')]
    tune = [['C5', None, 'F5', None, 'A5', None, 'G5', None], ['F5', None, None, 'D5', 'C5', None, None, None], ['D5', None, 'F5', None, 'Bb5', None, 'A5', None], ['G5', None, None, 'E5', 'C5', None, None, None],
            ['A5', None, None, 'G5', 'F5', None, 'C5', None], ['D5', None, 'F5', None, 'A5', None, None, None], ['Bb5', None, 'A5', None, 'G5', None, 'F5', None], ['E5', None, 'G5', None, 'C5', None, None, None]]
    for cycle in (0, 1):
        for b in range(8):
            t = .5 + cycle * 20 + b * 2.5; root, arp = chords[b % 4]; s.bas(root, t, 1.3, .42)
            for k, p in enumerate((arp + ' ' + arp).split()): s.har(p, t + k * B / 2, .30 + .06 * (k % 4 == 0), .3)
            for k, p in enumerate(tune[b]):
                if p: s.mar(p, t + k * B / 2, .34); (k % 4 == 0) and s.glo(n(p) + 12, t + k * B / 2, .2)
            s.pad(arp.split()[:3], t, 2.5, .2)
            for k in range(8): s.m.add('click', click(.3 if k % 4 == 0 else .14, 1.1 if k % 2 else 1.), t + k * B / 2, .25, .1)
    return s.m


def opening():
    s = Band(4.)
    for i, p in enumerate(['C4', 'F4', 'A4', 'C5', 'F5', 'A5', 'C6']): s.har(p, .03 + i * .055, .5 + .02 * i, -.3 + .1 * i, 2.6)
    s.glo('F6', .44, .5); s.mar('F4', .03, .5); s.mar('C5', .44, .45)
    return s.m


FADER = dict(mar=.82, glock=1.25, harp=1.2, bell=.9, bass=.85, pizz=1.5, str=1.25, flute=1.25, rec=1.2, clap=.9, shake=1., click=1.5, boing=1.5)
WET = dict(mar=.20, glock=.34, harp=.26, bell=.40, bass=.05, pizz=.24, str=.42, flute=.40, rec=.34, clap=.22, shake=.12, click=.22, boing=.3)


def mixdown(m, target, ride=None):
    dry = np.zeros((m.n, 2), np.float32); send = dry.copy()
    for k, x in m.b.items():
        if k == 'str': x = shelf(peq(filt(x, 'highpass', 90), 320, -2.5, .8), 5000, 2)
        if k in ('flute', 'rec'): x = filt(x, 'highpass', 220)
        if k == 'bass': x = x + filt(np.tanh(filt(x, 'lowpass', 220) * 3) / 3, 'bandpass', (180, 700)) * .8  # 電話の小さなスピーカーでも低音の動きが聞こえるように
        x = x * FADER[k]; dry += x; send += x * WET[k]
    room = hall((1.5, 1.3, 1.0, .6), .012, 2.6, 5, .6)
    y = filt(dry + conv(filt(send, 'highpass', 140), room) * .34, 'highpass', 36)
    y = shelf(peq(y, 260, -1.5, .8), 6500, 1.5)
    if ride: y = y * (10 ** (np.interp(np.arange(len(y)) / SR, *zip(*ride)) / 20))[:, None].astype(np.float32)
    y = comp(y / np.abs(y).max() * .7, -20, 1.7, .02, .22)
    return limiter(y * 10 ** ((target - lufs(y)) / 20), .84)


def save(y, name, rate='160k'):
    OUT.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate, str(OUT / name)], input=y.astype('<f4').tobytes(), check=True)
    print(name, 'LUFS %.1f' % lufs(y), 'peak %.2f' % np.abs(y).max(), (OUT / name).stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    what = sys.argv[1]
    if what == 'film':
        m = film(); y = mixdown(m, -15., [(0, 4), (3.5, 2), (5, 1.5), (13.7, 0), (17.5, -.5), (22.5, 1), (25, 3.5), (27.5, 1.5), (29.9, -1), (30, .5), (37.4, 0), (37.6, 1), (46, 1)])
        f = np.ones(len(y), np.float32); a, b = int(42.5 * SR), int(45.5 * SR); f[a:b] = np.cos(np.linspace(0, np.pi / 2, b - a)) ** 1.5; f[b:] = 0; y *= f[:, None]
        for a, b in ((0, 2.5), (2.5, 5), (5, 10), (10, 13.7), (13.75, 15), (15, 17.5), (17.5, 22.5), (22.5, 25), (25, 27.5), (27.5, 30), (30, 33), (33, 37.5), (37.5, 41)): print(f'{a:5}-{b:<5}', round(lufs(y[int(a * SR):int(b * SR)]), 1), {k: int(max(-99, lufs(v[int(a * SR):int(b * SR)] * FADER[k]))) for k, v in m.b.items() if np.abs(v[int(a * SR):int(b * SR)]).max() > 1e-3})
        save(y, 'film.mp3')
    elif what == 'ambient':
        # 2周目を切り出す。前後に 1 秒ずつ余白をつけ、1〜21 秒を継ぎ目なく回す
        y = mixdown(ambient(), -18.); save(y[int(19.5 * SR):int(41.5 * SR)], 'ambient.mp3', '128k')
    else:
        save(mixdown(opening(), -17.), 'open.mp3', '128k')
