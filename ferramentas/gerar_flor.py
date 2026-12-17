#!/usr/bin/env python3
"""
gerar_flor.py - gerador OFFLINE do buquê de palavras da abertura do YesOrNo.

O site é estático (GitHub Pages) e não roda Python. Este script constrói o buquê como
uma NUVEM DE PONTOS 3D com NumPy (posição, cor já sombreada, palavra, tamanho, parte)
e grava o resultado em  flor-pontos.js  (na raiz do site). O flor.js só lê esse arquivo
e desenha cada ponto como a sua palavrinha no Canvas.

COMO RODAR (na raiz do projeto, onde fica o index.html):
    pip install numpy pillow          # pillow só é preciso para --preview
    python ferramentas/gerar_flor.py                      # regera flor-pontos.js
    python ferramentas/gerar_flor.py --preview prev.png   # também salva uma imagem de conferência
    python ferramentas/gerar_flor.py --densidade 1.3      # mais pontos (arquivo maior)
    python ferramentas/gerar_flor.py --semente 12         # outro sorteio das flores
    python ferramentas/gerar_flor.py --tudo               # não descarta o lado de trás (arquivo ~2x)

O QUE MEXER (bloco CONFIG logo abaixo): palavras, cores, número/posição das flores,
densidade. Nada aqui copia código ou imagem de terceiros.

Convenções: unidades de "B" (≈ raio do buquê), x para a direita, y PARA CIMA, z para
quem olha. O buquê fica centrado em x = 0.
"""
import argparse
import base64
import json
import math
import pathlib
import struct

import numpy as np

# ============================================================================
# CONFIG - tudo que você provavelmente quer ajustar
# ============================================================================
CONFIG = {
    "semente": 7,
    "densidade": 1.0,            # multiplicador global (pontos por área)
    # palavra usada em cada parte (índice = posição nesta lista; o flor.js usa o mesmo vetor)
    "palavras": ["papel", "rosa", "lírio", "flor", "folha", "borboleta", "voa"],
    # pontos por unidade de área (B²) antes do multiplicador global
    "dens": {"cone": 180, "fita": 500, "aba": 150, "folha": 105, "lirio": 400, "rosa": 500, "borboleta": 130},
    # tamanho da palavra relativo ao tamanho-base (o flor.js multiplica pelo FS da tela)
    "tam": {"cone": 0.85, "fita": 0.6, "aba": 0.8, "folha": 0.55, "lirio": 0.5, "estame": 0.42, "antera": 0.5,
            "rosa": 0.46, "borboleta": 0.38},
    # lírios: (azimute°, elevação°, raio, rotação°)  - o primeiro é o grande do centro
    "lirios": [(0, 22, 0.50, 8), (-52, 18, 0.42, 30), (54, 26, 0.43, -15), (3, 66, 0.38, 20),
               (-98, 6, 0.34, 0), (96, 10, 0.35, 40), (-30, 52, 0.33, -20)],
    # rosas: (azimute°, elevação°, raio, paleta)  paletas: mauve, creme, rosado
    "rosas": [(-72, -12, 0.25, "mauve"), (-36, -14, 0.27, "creme"), (0, -12, 0.27, "rosado"),
              (36, -14, 0.27, "mauve"), (72, -10, 0.25, "creme"), (-20, 42, 0.24, "rosado"),
              (30, 40, 0.24, "creme"), (78, 36, 0.23, "mauve"), (-80, 38, 0.23, "rosado"),
              (-52, 62, 0.20, "mauve"), (42, 64, 0.20, "rosado")],
    # folhas: (azimute°, elevação da base°, comprimento, inclinação°)
    "folhas": [(-125, 0, 0.95, 35), (125, 0, 0.95, 35), (-95, -5, 1.0, 25), (95, -5, 1.0, 25),
               (-60, -8, 0.85, 30), (60, -8, 0.85, 30), (-150, 10, 0.9, 50), (150, 10, 0.9, 50),
               (180, 20, 0.9, 55), (0, 56, 0.8, 62)],
    # abas do papel ao redor das flores: azimute°
    "abas": [-150, -112, -74, 74, 112, 150, 180, -38, 38],
    # descarta pontos que ficam de costas pra câmera em TODA a faixa do giro (±55°)
    "descartar_costas": True,
    "giro_max_graus": 55,
}

PAL_ROSA = {
    # (núcleo escuro, meio, borda clara)
    "mauve": ((104, 46, 74), (178, 104, 134), (226, 164, 188)),
    "creme": ((176, 134, 98), (240, 218, 180), (255, 248, 230)),
    "rosado": ((150, 62, 92), (214, 128, 156), (246, 196, 212)),
}
PAPEL = ((96, 52, 84), (190, 126, 154), (236, 190, 208))   # sombra, meio, luz (mauve empoeirado)
FITA = ((176, 176, 190), (232, 232, 240), (255, 255, 255))
VERDE = ((14, 62, 36), (36, 104, 62), (96, 158, 92))

# palavras (índices)
W_PAPEL, W_ROSA, W_LIRIO, W_FLOR, W_FOLHA, W_BORB, W_VOA = range(7)
# partes (o flor.js usa isso para ordenar a formação)
P_CONE, P_FITA, P_LIRIO, P_ROSA, P_FOLHA, P_ASA, P_CORPO, P_ABA = range(8)

L_LUZ = np.array([-0.5, 0.65, 0.6]) / np.linalg.norm([-0.5, 0.65, 0.6])  # luz: cima, esquerda, frente

# ============================================================================
# utilitários de geometria / sombreamento
# ============================================================================


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def rampa(stops, q):
    """interpola cores: stops = [(pos, (r,g,b)), ...]; q em [0,1]"""
    q = np.clip(q, 0, 1)
    pos = [p for p, _ in stops]
    return np.stack([np.interp(q, pos, [c[k] for _, c in stops]) for k in range(3)], axis=-1)


def tri(cores, q):
    """rampa de 3 cores (escuro, meio, claro) com q em [0,1]"""
    return rampa([(0, cores[0]), (0.5, cores[1]), (1, cores[2])], q)


def sombrear(col, n, ao=1.0, amb=0.5, ganho=0.62, brilho=0.0):
    """luz direcional + oclusão ambiente + brilho nos pontos mais iluminados"""
    lam = np.clip(n @ L_LUZ, -1, 1)
    t = np.clip(0.5 + 0.5 * lam, 0, 1)
    f = (amb + ganho * t) * np.broadcast_to(ao, t.shape)
    out = col * f[:, None]
    if brilho:
        h = np.clip((t - 0.8) / 0.2, 0, 1) * brilho
        out = out + (255 - out) * h[:, None]
    return np.clip(out, 0, 255)


def superficie(fn, u, v, ref=None, eps=1e-3):
    """avalia a superfície paramétrica fn(u,v)->(N,3) e a normal por diferenças finitas"""
    P = fn(u, v)
    Pu = fn(u + eps, v) - fn(u - eps, v)
    Pv = fn(u, v + eps) - fn(u, v - eps)
    n = unit(np.cross(Pu, Pv))
    if ref is not None:
        s = np.sign(np.sum(n * ref, axis=-1))
        s[s == 0] = 1
        n = n * s[:, None]
    return P, n


class Nuvem:
    """acumula os pontos de todas as partes"""

    def __init__(self):
        self.P, self.N, self.C, self.W, self.S, self.T, self.G = [], [], [], [], [], [], []
        self.grupos = []  # centros das flores (para ordenar a pintura flor por flor)

    def grupo(self, centro):
        self.grupos.append([float(c) for c in centro])
        return len(self.grupos) - 1

    def add(self, P, N, C, palavra, tam, parte, grupo=255):
        n = len(P)
        if n == 0:
            return
        self.P.append(np.asarray(P, float))
        self.N.append(np.asarray(N, float))
        self.C.append(np.clip(np.asarray(C, float), 0, 255))
        self.W.append(np.broadcast_to(np.asarray(palavra), (n,)).astype(np.uint8))
        self.S.append(np.broadcast_to(np.asarray(tam, float), (n,)).copy())
        self.T.append(np.full(n, parte, np.uint8))
        self.G.append(np.full(n, grupo, np.uint8))

    def finalizar(self):
        return {k: np.concatenate(getattr(self, a)) for k, a in
                dict(P="P", N="N", C="C", W="W", S="S", T="T", G="G").items()}


def quadro_flor(az, el, centro_y=0.15):
    """posição e base local (e1,e2,n) de uma flor sobre a cúpula elipsoidal do buquê"""
    a, e = math.radians(az), math.radians(el)
    sx, sy, sz = 1.05, 1.0, 0.85
    c = np.array([sx * math.cos(e) * math.sin(a), centro_y + sy * math.sin(e), sz * math.cos(e) * math.cos(a)])
    g = np.array([c[0] / sx ** 2, (c[1] - centro_y) / sy ** 2, c[2] / sz ** 2])
    n = unit(unit(g) + np.array([0, 0.12, 0.6]))  # normais puxadas pra frente: de frente a flor vira "disco"
    ref = np.array([0, 1.0, 0]) if abs(n[1]) < 0.9 else np.array([0, 0, 1.0])
    e1 = unit(np.cross(ref, n))
    e2 = np.cross(n, e1)
    return c, n, e1, e2


# ============================================================================
# partes do buquê
# ============================================================================
Y_TOPO, Y_FITA, Y_BASE = -0.25, -1.30, -1.72  # boca do cone, altura da fita, base da saia
R_FITA = 0.26


def raio_cone(y, phi):
    """perfil do embrulho: boca larga -> estreita na fita -> saia que abre de novo, com dobras"""
    subida = np.clip((y - Y_FITA) / (Y_TOPO - Y_FITA), 0, 1)
    descida = np.clip((Y_FITA - y) / (Y_FITA - Y_BASE), 0, 1)
    r = np.where(y >= Y_FITA, R_FITA + 0.69 * subida ** 1.15, R_FITA + 0.13 * descida ** 1.2)
    dobra = 1 + 0.05 * np.cos(6 * phi + 1.4 * y) + 0.025 * np.cos(11 * phi + 0.6)
    dobra = dobra + np.where(y < Y_FITA, 0.05 * np.cos(9 * phi), 0)
    return r * dobra


def construir_cone(nv, rng, dens):
    # base irregular da saia: 9 dentes com alturas diferentes
    dentes = rng.uniform(-0.07, 0.06, 9)

    def y_base(phi):
        k = (np.mod(phi, 2 * np.pi) / (2 * np.pi) * 9)
        i = np.floor(k).astype(int) % 9
        f = k - np.floor(k)
        zig = 1 - np.abs(f * 2 - 1)        # onda triangular: pontas
        return Y_BASE + 0.12 * zig + dentes[i]

    def y_topo(phi):
        return Y_TOPO + 0.02 * np.cos(4 * phi)

    area = 2 * np.pi * 0.5 * (Y_TOPO - Y_BASE)
    n = int(area * dens * 3.2)
    phi = rng.uniform(0, 2 * np.pi, n)
    t = rng.uniform(0, 1, n)
    y = y_topo(phi) + (y_base(phi) - y_topo(phi)) * t
    keep = rng.uniform(0, 1, n) < raio_cone(y, phi) / 0.98          # amostra proporcional à circunferência
    phi, y = phi[keep], y[keep]

    def fn(u, v):
        r = raio_cone(v, u)
        return np.stack([r * np.sin(u), v, r * np.cos(u)], -1)

    P, N = superficie(fn, phi, y, ref=None)
    N = N * np.sign(np.sum(N * np.stack([P[:, 0], 0 * P[:, 0], P[:, 2]], -1), -1))[:, None]
    # luz + dobras (laterais mais escuras, centro mais claro) + vinheta lateral
    base = tri(PAPEL, 0.55 + 0.25 * rng.normal(size=len(P)) * 0.2)
    ao = 0.75 + 0.25 * np.cos(phi) ** 2
    ao = ao * (0.85 + 0.15 * smooth(Y_BASE, -0.5, y))
    C = sombrear(base, N, ao=ao, amb=0.45, ganho=0.7, brilho=0.25)
    # vinco escuro nas dobras
    vinco = np.abs(np.sin(3 * phi + 0.7 * y)) < 0.04
    C[vinco] *= 0.72
    # fileiras tipo tijolinho: pontos alinhados ficam mais claros em fileiras alternadas
    fil = np.floor((y - Y_BASE) / 0.075).astype(int) % 2 == 0
    C[fil] *= 1.04
    nv.add(P, N, C, W_PAPEL, CONFIG["tam"]["cone"], P_CONE)

    # aro/borda da boca (rolinho do papel), volta inteira: o de trás aparece atrás das flores
    m = int(2 * np.pi * 0.95 * dens * 0.07)
    ph = rng.uniform(0, 2 * np.pi, m)
    ang = rng.uniform(0, 2 * np.pi, m)
    r_aro = raio_cone(np.full(m, Y_TOPO), ph) + 0.02 * np.cos(ang)
    P = np.stack([r_aro * np.sin(ph), y_topo(ph) + 0.02 * np.sin(ang), r_aro * np.cos(ph)], -1)
    N = unit(np.stack([np.sin(ph) * np.cos(ang), np.sin(ang), np.cos(ph) * np.cos(ang)], -1))
    C = sombrear(tri(PAPEL, 0.9 + 0 * ph), N, amb=0.5, ganho=0.75, brilho=0.4)
    nv.add(P, N, C, W_PAPEL, CONFIG["tam"]["cone"] * 0.8, P_CONE)

    # lado de dentro do papel (parte de trás, escura) visto por entre as flores
    m = int(dens * 0.9)
    ph = rng.uniform(np.pi * 0.62, np.pi * 1.38, m)
    y = rng.uniform(-0.8, Y_TOPO, m)
    r = raio_cone(y, ph) * 0.97
    P = np.stack([r * np.sin(ph), y, r * np.cos(ph)], -1)
    N = unit(-np.stack([P[:, 0], 0 * y, P[:, 2]], -1))
    C = sombrear(tri(PAPEL, 0.25 + 0 * ph), N, amb=0.5, ganho=0.4)
    nv.add(P, N, C, W_PAPEL, CONFIG["tam"]["cone"] * 0.8, P_CONE)


def construir_abas(nv, rng, dens):
    """pontas/recortes do papel que sobem ao redor das flores"""
    for az in CONFIG["abas"]:
        a = math.radians(az + rng.uniform(-6, 6))
        H = rng.uniform(0.5, 0.75)
        W = rng.uniform(0.28, 0.38)
        out = rng.uniform(0.35, 0.7)     # quanto a aba abre pra fora
        r0 = raio_cone(np.array([Y_TOPO]), np.array([a]))[0] * 0.98
        dr = np.array([math.sin(a), 0, math.cos(a)])
        tg = np.array([math.cos(a), 0, -math.sin(a)])
        up = np.array([0, 1.0, 0])

        def fn(s, t):
            s = np.clip(s, 1e-4, 1 - 1e-4)
            larg = W * (1 - s) ** 0.75 * (0.35 + 0.65 * np.sin(np.pi * np.clip(s * 1.1, 0, 1)) ** 0.5)
            curva = out * s ** 1.6 * H
            serra = 0.025 * np.sin(14 * t + 5 * s)           # borda irregular
            return (r0 * dr[None] + dr[None] * (curva + serra)[:, None] + up[None] * (s * H * (1 - 0.25 * s))[:, None]
                    + tg[None] * (t * larg)[:, None])

        n = int(0.55 * W * H * dens * 3)
        s = rng.beta(1.0, 1.4, n)
        t = rng.uniform(-1, 1, n)
        P, N = superficie(fn, s, t, ref=dr[None] + 0.4 * up[None])
        q = 0.35 + 0.45 * s + 0.1 * rng.normal(size=n)
        C = sombrear(tri(PAPEL, q), N, ao=0.7 + 0.3 * s, amb=0.45, ganho=0.72, brilho=0.3)
        nv.add(P, N, C, W_PAPEL, CONFIG["tam"]["aba"], P_ABA)


def construir_fita(nv, rng, dens):
    """faixa na cintura do cone + laço (nó, duas alças, duas pontas), levemente à direita"""
    tam = CONFIG["tam"]["fita"]
    # faixa ao redor
    n = int(2 * np.pi * R_FITA * 0.1 * dens * 3)
    ph = rng.uniform(0, 2 * np.pi, n)
    y = Y_FITA + rng.uniform(-0.045, 0.045, n)
    r = raio_cone(y, ph) + 0.014
    P = np.stack([r * np.sin(ph), y, r * np.cos(ph)], -1)
    N = unit(np.stack([np.sin(ph), 0.2 + 0 * ph, np.cos(ph)], -1))
    C = sombrear(tri(FITA, 0.7 + 0 * ph), N, amb=0.62, ganho=0.5)
    nv.add(P, N, C, W_PAPEL, tam, P_FITA)

    ph0 = math.radians(15)                                     # laço levemente à direita
    r0 = raio_cone(np.array([Y_FITA]), np.array([ph0]))[0] + 0.03
    c = np.array([r0 * math.sin(ph0), Y_FITA, r0 * math.cos(ph0)])
    ex = np.array([math.cos(ph0), 0, -math.sin(ph0)])           # direita do laço, tangente ao cone
    ey = np.array([0, 1.0, 0])
    ez = np.array([math.sin(ph0), 0, math.cos(ph0)])            # pra fora do cone

    # nó
    m = int(dens * 0.05)
    d = unit(rng.normal(size=(m, 3))) * rng.uniform(0.3, 1, m)[:, None]
    P = c + d[:, 0:1] * 0.055 * ex + d[:, 1:2] * 0.05 * ey + d[:, 2:3] * 0.045 * ez
    N = unit(d * np.array([1, 1, 1.3]))
    nv.add(P, N, sombrear(tri(FITA, 0.55 + 0 * d[:, 0]), N, amb=0.5, ganho=0.6), W_PAPEL, tam, P_FITA)

    # alças: faixas em anel (elipse oca), levantadas e viradas pra fora
    for lado, ang in ((-1, 24), (1, 24)):
        a, b = 0.17, 0.085
        rot = math.radians(ang * lado * -1)

        def fn(r, th, lado=lado, rot=rot, a=a, b=b):
            ux = np.cos(th) * a * r
            uy = np.sin(th) * b * r
            x = ux * math.cos(rot) - uy * math.sin(rot)
            y = ux * math.sin(rot) + uy * math.cos(rot)
            bojo = 0.06 * (1 - (r * 2 - 1) ** 2) + 0.05 * np.abs(np.sin(th)) * r
            cx = lado * (0.03 + a * 0.95)
            return (c[None] + ex[None] * (cx + x)[:, None] + ey[None] * (0.02 + y)[:, None] + ez[None] * (0.02 + bojo)[:, None])

        n = int(dens * 0.085)
        r = rng.uniform(0.62, 1.0, n)
        th = rng.uniform(0, 2 * np.pi, n)
        P, N = superficie(fn, r, th, ref=ez[None])
        ao = 0.55 + 0.45 * smooth(0.62, 0.95, r)                # sombra do lado de dentro da alça
        C = sombrear(tri(FITA, 0.75 + 0.1 * rng.normal(size=n)), N, ao=ao, amb=0.52, ganho=0.55, brilho=0.3)
        nv.add(P, N, C, W_PAPEL, tam, P_FITA)

    # pontas caindo, afinando, corte em diagonal
    for lado in (-1, 1):
        L = 0.48 + 0.04 * lado

        def fn(s, t, lado=lado, L=L):
            w = 0.062 * (1 - 0.35 * s)
            x = lado * (0.05 + 0.28 * s * L / 0.5 + 0.03 * np.sin(s * 5)) + t * w * 0.9
            y = -s * L - 0.03
            ang = np.arctan2(x, 1)
            z = 0.02 + 0.03 * np.sin(s * 4 + lado) + 0.02 * t * lado
            return c[None] + ex[None] * x[:, None] + ey[None] * y[:, None] + ez[None] * z[:, None]

        n = int(dens * 0.07)
        s = rng.uniform(0, 1, n)
        t = rng.uniform(-1, 1, n)
        keep = s < 1 - 0.14 * (t + 1) / 2                        # corte diagonal
        s, t = s[keep], t[keep]
        P, N = superficie(fn, s, t, ref=ez[None])
        C = sombrear(tri(FITA, 0.8 - 0.15 * s + 0.08 * rng.normal(size=len(s))), N, amb=0.52, ganho=0.55, brilho=0.3)
        nv.add(P, N, C, W_PAPEL, tam, P_FITA)


def construir_lirio(nv, rng, dens, az, el, r, rot_deg):
    """stargazer: 6 tépalas recurvadas, centro magenta com faixa escura, bordas claras,
    pintinhas, 6 estames de filete verde-pálido com anteras laranja-marrom e pistilo claro"""
    c, n0, e1, e2 = quadro_flor(az, el)
    g = nv.grupo(c)
    rot = math.radians(rot_deg)
    tam = CONFIG["tam"]["lirio"]
    L = r
    for k in range(6):
        interna = k % 2 == 1
        Lk = L * (0.88 if interna else 1.0)
        al = rot + k * math.pi / 3 + rng.uniform(-0.05, 0.05)
        rad = math.cos(al) * e1 + math.sin(al) * e2
        per = -math.sin(al) * e1 + math.cos(al) * e2

        def fn(s, t, Lk=Lk, rad=rad, per=per, interna=interna):
            s = np.clip(s, 1e-4, 1 - 1e-4)
            w = Lk * 0.19 * 1.9 * s ** 0.4 * (1 - s) ** 0.6 * (0.9 if interna else 1.0)
            h = Lk * (0.55 * s - 0.78 * s ** 2) + 0.45 * w * t ** 2        # recurvada + calha
            ondas = 0.012 * Lk * np.sin(9 * s + 3 * t)
            return (c[None] + rad[None] * (s * Lk * (1 - 0.12 * s))[:, None] + per[None] * (t * w)[:, None]
                    + n0[None] * (h + ondas)[:, None])

        n = int(0.21 * Lk * Lk * dens * 4.2)
        s = rng.beta(1.35, 1.5, n)
        t = rng.uniform(-1, 1, n)
        P, N = superficie(fn, s, t, ref=n0[None])
        # cor: miolo magenta, borda branco-rosada, ponta clara, garganta amarelo-esverdeada, faixa central escura
        borda = smooth(0.45, 1.0, np.abs(t))
        magenta = np.array([214, 38, 112])
        palido = np.array([252, 226, 236])
        cor = magenta[None] * (1 - borda)[:, None] + palido[None] * borda[:, None]
        cor = cor * (1 - 0.35 * smooth(0.0, 0.5, 0.2 - np.abs(t)))[:, None] * np.where(np.abs(t) < 0.12, 0.8, 1.0)[:, None]
        cor = cor + (palido - cor) * smooth(0.82, 1.0, s)[:, None] * 0.55
        garganta = smooth(0.14, 0.02, s)
        cor = cor * (1 - garganta)[:, None] + np.array([226, 232, 150])[None] * garganta[:, None]
        # pintinhas escuras
        pint = (s > 0.16) & (s < 0.7) & (np.abs(t) < 0.85) & (rng.uniform(0, 1, n) < 0.2)
        cor[pint] = np.array([110, 8, 52])
        ao = 0.62 + 0.38 * smooth(0.02, 0.35, s)
        C = sombrear(cor, N, ao=ao, amb=0.5, ganho=0.66, brilho=0.55)
        pal = np.where(rng.uniform(0, 1, n) < 0.5, W_LIRIO, W_FLOR)
        nv.add(P, N, C, pal, tam, P_LIRIO, g)

    # estames (filete fino verde-pálido + antera laranja-amarronzada) e pistilo
    for k in range(6):
        al = rot + (k + 0.5) * math.pi / 3
        rad = math.cos(al) * e1 + math.sin(al) * e2
        m = max(10, int(L * dens * 0.045))
        u = rng.uniform(0, 1, m)
        P = (c[None] + rad[None] * (0.04 * L + 0.62 * L * u)[:, None] + n0[None] * (0.1 * L * u + 0.28 * L * u ** 2)[:, None]
             + rng.normal(scale=0.004, size=(m, 3)))
        Nn = np.tile(n0, (m, 1))
        C = sombrear(np.tile([188, 214, 150], (m, 1)) * (0.8 + 0.3 * u)[:, None], Nn, amb=0.6, ganho=0.5, brilho=0.2)
        nv.add(P, Nn, C, W_FLOR, CONFIG["tam"]["estame"], P_LIRIO, g)
        # antera: elipsoide no fim do filete, bem marcada
        m = max(14, int(L * dens * 0.05))
        tip = c + rad * 0.66 * L + n0 * 0.38 * L
        d = unit(rng.normal(size=(m, 3))) * rng.uniform(0.4, 1, m)[:, None]
        along = unit(rad * 0.7 - n0 * 0.1)
        side = unit(np.cross(along, n0))
        Pa = (tip[None] + along[None] * (d[:, 0:1] * 0.1 * L) + side[None] * (d[:, 1:2] * 0.034 * L) + n0[None] * (d[:, 2:3] * 0.034 * L))
        Na = unit(d * np.array([0.6, 1, 1]))
        base = np.where(rng.uniform(0, 1, m) < 0.35, 1.0, 0.0)[:, None] * np.array([232, 140, 48]) + \
            (1 - np.where(rng.uniform(0, 1, m) < 0.35, 1.0, 0.0))[:, None] * np.array([168, 76, 22])
        C = sombrear(base, Na, amb=0.6, ganho=0.6, brilho=0.4)
        nv.add(Pa, Na, C, W_FLOR, CONFIG["tam"]["antera"], P_LIRIO, g)
    # pistilo central claro com estigma em 3 lóbulos
    m = max(14, int(L * dens * 0.04))
    u = rng.uniform(0, 1, m)
    P = c[None] + n0[None] * (0.05 * L + 0.7 * L * u)[:, None] + rng.normal(scale=0.005, size=(m, 3)) \
        + 0.1 * L * (u > 0.88)[:, None] * rng.normal(size=(m, 3)) * 0.4
    Nn = np.tile(n0, (m, 1))
    C = sombrear(np.tile([248, 244, 214], (m, 1)) * 1.0, Nn, amb=0.7, ganho=0.4, brilho=0.4)
    nv.add(P, Nn, C, W_FLOR, CONFIG["tam"]["estame"], P_LIRIO, g)


def construir_rosa(nv, rng, dens, az, el, R, pal):
    """rosa: pétalas em camadas (espiral áurea), centro fechado e escuro, bordas claras e
    enroladas pra fora, sombra onde a camada de cima cobre a de baixo"""
    c, n0, e1, e2 = quadro_flor(az, el)
    g = nv.grupo(c)
    K = 9
    cores = PAL_ROSA[pal]
    tam = CONFIG["tam"]["rosa"]
    for k in range(K):
        rho_k = R * (0.1 + 0.9 * ((k + 0.5) / K) ** 0.8)
        delta = R * (0.9 / K) * 1.75
        span = 2 * np.pi * (0.9 - 0.45 * k / K)
        phi_k = k * 2.399963 + rng.uniform(-0.2, 0.2)

        def fn(u, v, rho_k=rho_k, delta=delta, span=span, phi_k=phi_k):
            phi = phi_k + span * (u - 0.5)
            escala = 1 + 0.045 * np.cos(3 * (u - 0.5) * np.pi) * smooth(0.75, 1.0, v)   # contorno ondulado
            rho = (rho_k + delta * (v - 0.7)) * escala
            h = R * 0.6 * (1 - np.clip(rho / R, 0, 1.2) ** 1.35) + R * 0.05 * smooth(0.7, 1.0, v) ** 2
            h = h + R * 0.045 * (k / K)
            return (c[None] + e1[None] * (rho * np.cos(phi))[:, None] + e2[None] * (rho * np.sin(phi))[:, None]
                    + n0[None] * h[:, None])

        area = span * rho_k * delta
        n = max(18, int(area * dens * 1.5 * (2.6 if k < 3 else 1.0)))
        u = rng.uniform(0, 1, n)
        v = rng.uniform(0, 1, n)
        P, N = superficie(fn, u, v, ref=n0[None])
        q = (k + 0.8 * v) / K
        cor = tri(cores, 0.1 + 0.9 * q)
        if k < 3:                                              # miolo fechado e escuro
            cor = cor * 0.62
        ao = 0.42 + 0.58 * smooth(0.0, 0.4, v)                 # sombra sob a camada de cima
        ao = ao * (0.78 + 0.22 * smooth(0, 0.5, q + 0.15))
        C = sombrear(cor, N, ao=ao, amb=0.5, ganho=0.68, brilho=0.5)
        rim = v > 0.9
        C[rim] = C[rim] + (255 - C[rim]) * 0.18                # filete claro na borda da pétala
        nv.add(P, N, C, W_ROSA, tam * (0.82 + 0.3 * q), P_ROSA, g)


def construir_folha(nv, rng, dens, az, el, comp, incl):
    """folha verde-escura com ponta fina, nervura clara, calha em V e nervuras laterais"""
    a, e = math.radians(az), math.radians(el)
    base = np.array([0.8 * 1.05 * math.cos(e) * math.sin(a), 0.15 + 0.8 * math.sin(e), 0.8 * 0.85 * math.cos(e) * math.cos(a)])
    p = math.radians(incl)
    d = unit(np.array([math.sin(a) * math.cos(p), math.sin(p), math.cos(a) * math.cos(p)]))
    lado = unit(np.cross(d, [0, 1.0, 0]))
    nf = unit(np.cross(lado, d))
    if nf[2] < 0:
        nf = -nf
    L = comp

    def fn(s, t):
        s = np.clip(s, 1e-4, 1 - 1e-4)
        w = L * 0.42 * s ** 0.45 * (1 - s) ** 0.62
        queda = 0.3 * L * s ** 2
        calha = 0.45 * w * np.abs(t)
        return (base[None] + d[None] * (s * L)[:, None] + lado[None] * (t * w)[:, None]
                + nf[None] * (calha)[:, None] - np.array([0, 1.0, 0])[None] * queda[:, None])

    n = int(0.17 * L * L * dens * 3.4)
    s = rng.beta(1.2, 1.4, n)
    t = rng.uniform(-1, 1, n)
    P, N = superficie(fn, s, t, ref=nf[None])
    q = np.clip(0.2 + 0.55 * s + 0.08 * rng.normal(size=n), 0, 1)
    cor = tri(VERDE, q)
    nerv = np.abs(t) < 0.07
    cor[nerv] = np.array([128, 178, 118])
    lat = np.abs(np.sin((s * 9 - np.abs(t) * 2.6) * np.pi)) < 0.16
    cor[lat & ~nerv] *= 1.22
    C = sombrear(cor, N, ao=0.55 + 0.45 * s, amb=0.55, ganho=0.6, brilho=0.3)
    nv.add(P, N, C, W_FOLHA, CONFIG["tam"]["folha"], P_FOLHA)


def construir_enchimento(nv, rng, dens):
    """massa escura de folhagem/papel logo atrás das flores: evita buracos pretos nos vãos da cúpula"""
    n = int(dens * 3.2)
    az = rng.uniform(-115, 115, n) * math.pi / 180
    el = np.arcsin(rng.uniform(-0.4, 0.97, n))
    k = 0.9
    P = np.stack([k * 1.05 * np.cos(el) * np.sin(az), 0.15 + k * np.sin(el), k * 0.85 * np.cos(el) * np.cos(az)], -1)
    N = unit(np.stack([P[:, 0] / 1.05 ** 2, (P[:, 1] - 0.15), P[:, 2] / 0.85 ** 2], -1))
    mistura = rng.uniform(0, 1, n)
    cor = tri(VERDE, 0.2 + 0.45 * mistura)
    cor[mistura > 0.7] = np.array([120, 62, 90])
    C = sombrear(cor, N, ao=0.8, amb=0.5, ganho=0.5)
    nv.add(P, N, C, W_FOLHA, CONFIG["tam"]["folha"], P_FOLHA)


def construir_borboleta(rng, dens):
    """morpho: asas azuis com borda escura e pintinhas brancas, corpo escuro; coordenadas locais
    (asa direita; o flor.js espelha a esquerda e bate as asas escalando o x)"""
    pts, nrm, cols, pals, tams, parts = [], [], [], [], [], []

    def elipse(cx, cy, a, b, rot, n):
        ang = rng.uniform(0, 2 * np.pi, n)
        d = np.sqrt(rng.uniform(0, 1, n))
        x, y = np.cos(ang) * d * a, np.sin(ang) * d * b
        cr, sr = math.cos(rot), math.sin(rot)
        return np.stack([cx + x * cr - y * sr, cy + x * sr + y * cr], -1), d

    dd = CONFIG["dens"]["borboleta"] * dens
    for (cx, cy, a, b, rot, n) in ((0.58, 0.42, 0.64, 0.46, math.radians(28), int(0.9 * dd)),
                                   (0.4, -0.4, 0.42, 0.34, math.radians(-12), int(0.5 * dd))):
        xy, d = elipse(cx, cy, a, b, rot, n)
        z = 0.14 * xy[:, 0] - 0.05 * xy[:, 1] ** 2
        P = np.stack([xy[:, 0], xy[:, 1], z], -1)
        N = unit(np.stack([-0.14 + 0 * z, 0.1 * xy[:, 1], 1 + 0 * z], -1))
        azul = rampa([(0, (110, 190, 255)), (0.35, (36, 130, 255)), (0.75, (22, 76, 214)), (0.86, (10, 28, 110))], d)
        cor = azul * (0.85 + 0.15 * np.cos(xy[:, 0] * 6))[:, None]
        borda = d > 0.88
        cor[borda] = np.array([8, 12, 34])
        branco = (d > 0.84) & (d < 0.98) & (rng.uniform(0, 1, len(d)) < 0.28)
        cor[branco] = np.array([236, 244, 255])
        cor = sombrear(cor, N, amb=0.78, ganho=0.35, brilho=0.2)
        pts.append(P); nrm.append(N); cols.append(cor)
        pals.append(np.where(rng.uniform(0, 1, len(d)) < 0.3, W_BORB, W_VOA)); tams.append(np.full(len(d), CONFIG["tam"]["borboleta"]))
        parts.append(np.full(len(d), P_ASA))
    # corpo: cápsula escura + cabeça + antenas
    m = int(0.2 * dd)
    t = rng.uniform(-0.62, 0.55, m)
    ang = rng.uniform(0, 2 * np.pi, m)
    r = 0.055 * np.sqrt(1 - ((t + 0.03) / 0.6) ** 2).clip(0.2, 1)
    P = np.stack([r * np.cos(ang), t, r * np.sin(ang) + 0.02], -1)
    N = unit(np.stack([np.cos(ang), 0 * t, np.sin(ang)], -1))
    pts.append(P); nrm.append(N); cols.append(sombrear(np.tile([26, 26, 46], (m, 1)), N, amb=0.8, ganho=0.5, brilho=0.2))
    pals.append(np.full(m, W_BORB)); tams.append(np.full(m, CONFIG["tam"]["borboleta"])); parts.append(np.full(m, P_CORPO))
    for lado in (-1, 1):
        k = 14
        u = rng.uniform(0, 1, k)
        P = np.stack([lado * (0.04 + 0.32 * u), 0.55 + 0.5 * u - 0.15 * u ** 2, 0.02 + 0 * u], -1)
        pts.append(P); nrm.append(np.tile([0, 0, 1.0], (k, 1))); cols.append(np.tile([200, 214, 240], (k, 1)))
        pals.append(np.full(k, W_VOA)); tams.append(np.full(k, CONFIG["tam"]["borboleta"] * 0.8)); parts.append(np.full(k, P_CORPO))
    return (np.concatenate(pts), np.concatenate(nrm), np.concatenate(cols), np.concatenate(pals).astype(np.uint8),
            np.concatenate(tams), np.concatenate(parts).astype(np.uint8))


# ============================================================================
# montagem, descarte do lado de trás, exportação
# ============================================================================


def montar(semente, dens_mult):
    rng = np.random.default_rng(semente)
    nv = Nuvem()
    d = {k: v * dens_mult for k, v in CONFIG["dens"].items()}
    construir_cone(nv, rng, d["cone"])
    construir_abas(nv, rng, d["aba"])
    construir_fita(nv, rng, d["fita"])
    for (az, el, comp, inc) in CONFIG["folhas"]:
        construir_folha(nv, rng, d["folha"], az, el, comp, inc)
    construir_enchimento(nv, rng, d["folha"] * 1.7)
    for (az, el, r, rot) in CONFIG["lirios"]:
        construir_lirio(nv, rng, d["lirio"], az, el, r, rot)
    for (az, el, r, pal) in CONFIG["rosas"]:
        construir_rosa(nv, rng, d["rosa"], az, el, r, pal)
    return nv, rng


def descartar_costas(D, giro_graus):
    """mantém só pontos voltados pra câmera em algum ângulo do vai-e-vem (e um pouco de margem)"""
    n = D["N"]
    melhor = np.full(len(n), -2.0)
    for ang in np.radians(np.linspace(-giro_graus, giro_graus, 12)):
        v = np.array([math.sin(ang), 0.17, math.cos(ang)])       # câmera um pouco acima
        melhor = np.maximum(melhor, n @ v)
    return melhor > -0.12


def exportar(D, B, grupos, destino, cfg):
    ordem = np.random.default_rng(cfg["semente"] + 1).permutation(len(D["P"]))   # embaralha: dá pra usar só os primeiros K
    esc = 8000.0
    reg = np.zeros(len(ordem), dtype=[("x", "<i2"), ("y", "<i2"), ("z", "<i2"), ("r", "u1"), ("g", "u1"), ("b", "u1"),
                                      ("w", "u1"), ("s", "u1"), ("p", "u1"), ("gr", "u1")])
    P = D["P"][ordem]
    reg["x"], reg["y"], reg["z"] = [np.clip(np.round(P[:, i] * esc), -32767, 32767) for i in range(3)]
    C = D["C"][ordem]
    reg["r"], reg["g"], reg["b"] = [np.round(C[:, i]) for i in range(3)]
    reg["w"] = D["W"][ordem]
    reg["s"] = np.clip(np.round(D["S"][ordem] * 100), 0, 255)
    reg["p"] = D["T"][ordem]
    reg["gr"] = D["G"][ordem]
    blob = reg.tobytes()
    meta = {
        "v": 2, "n": int(len(reg)), "esc": esc, "words": cfg["palavras"],
        "parts": {"cone": P_CONE, "fita": P_FITA, "lirio": P_LIRIO, "rosa": P_ROSA, "folha": P_FOLHA, "asa": P_ASA,
                  "corpo": P_CORPO, "aba": P_ABA},
        "groups": [[round(v, 4) for v in g] for g in grupos],
        "bbox": {"xmax": round(float(np.abs(P[:, 0]).max() / esc * esc), 4) if False else round(float(np.abs(D["P"][:, 0]).max()), 3),
                 "ymin": round(float(D["P"][:, 1].min()), 3), "ymax": round(float(D["P"][:, 1].max()), 3)},
        "b64": base64.b64encode(blob).decode("ascii"),
    }
    destino.write_text("/* GERADO por ferramentas/gerar_flor.py - não edite à mão. */\nwindow.FLOR_DATA = "
                       + json.dumps(meta, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    return len(reg), destino.stat().st_size


def prever(D, caminho, yaw=0.0, pitch=10.0, tam=900):
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (tam, tam), (8, 5, 12))
    dr = ImageDraw.Draw(img)
    cs, sn = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    cp, sp = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    P = D["P"]
    xr = P[:, 0] * cs + P[:, 2] * sn
    zr = -P[:, 0] * sn + P[:, 2] * cs
    y2 = P[:, 1] * cp - zr * sp
    z2 = P[:, 1] * sp + zr * cp
    escala = tam / 4.4
    ordem = np.argsort(z2)
    for i in ordem:
        s = 1 / (1 - z2[i] / 6)
        x = tam / 2 + xr[i] * escala * s
        y = tam * 0.46 - y2[i] * escala * s
        c = tuple(int(v) for v in D["C"][i])
        dr.rectangle([x - 1, y - 1, x + 1, y + 1], fill=c)
    img.save(caminho)


def main():
    ap = argparse.ArgumentParser(description="Gera flor-pontos.js (nuvem 3D de palavras) para a abertura do YesOrNo")
    ap.add_argument("--semente", type=int, default=CONFIG["semente"])
    ap.add_argument("--densidade", type=float, default=CONFIG["densidade"])
    ap.add_argument("--saida", default=None, help="caminho do .js (padrão: ../flor-pontos.js)")
    ap.add_argument("--preview", default=None, help="salva um PNG de conferência (precisa de pillow)")
    ap.add_argument("--tudo", action="store_true", help="não descarta o lado de trás")
    a = ap.parse_args()

    raiz = pathlib.Path(__file__).resolve().parent.parent
    destino = pathlib.Path(a.saida) if a.saida else raiz / "flor-pontos.js"
    cfg = dict(CONFIG, semente=a.semente)

    nv, rng = montar(a.semente, a.densidade)
    D = nv.finalizar()
    total = len(D["P"])
    if CONFIG["descartar_costas"] and not a.tudo:
        keep = descartar_costas(D, CONFIG["giro_max_graus"])
        D = {k: v[keep] for k, v in D.items()}
    # borboleta (parte separada, coordenadas locais)
    bP, bN, bC, bW, bS, bT = construir_borboleta(rng, a.densidade)
    D2 = {
        "P": np.concatenate([D["P"], bP]), "N": np.concatenate([D["N"], bN]), "C": np.concatenate([D["C"], bC]),
        "W": np.concatenate([D["W"], bW]), "S": np.concatenate([D["S"], bS]), "T": np.concatenate([D["T"], bT]),
        "G": np.concatenate([D["G"], np.full(len(bP), 255, np.uint8)]),
    }
    n, bytes_ = exportar(D2, None, nv.grupos, destino, cfg)
    print(f"pontos gerados: {total}  | mantidos: {len(D['P'])}  + borboleta {len(bP)}  = {n}")
    nomes = {P_CONE: 'cone/aro', P_FITA: 'fita/laço', P_LIRIO: 'lírios', P_ROSA: 'rosas', P_FOLHA: 'folhas', P_ASA: 'asas', P_CORPO: 'corpo', P_ABA: 'abas'}
    for pid, nome in nomes.items():
        print(f'   {nome:10s} {int((D2["T"] == pid).sum())}')
    print(f"arquivo: {destino}  ({bytes_ / 1024:.0f} KB)")
    if a.preview:
        prever(D, a.preview)
        print("preview:", a.preview)


if __name__ == "__main__":
    main()
