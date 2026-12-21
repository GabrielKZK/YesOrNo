#!/usr/bin/env python3
"""
gerar_fogos.py - gerador OFFLINE do show de fogos de artifício da comemoração do "Sim".

O site é estático (GitHub Pages / Vercel) e não roda Python. Este script cria a ARTE do show
com NumPy e grava tudo em  fogos-dados.js  (na raiz do site). O fogos.js só lê esse arquivo e
faz a simulação (subida, gravidade, arrasto, cintilação, fade) e o desenho no Canvas.

O que é gerado aqui (tudo determinístico: mesma semente = mesmo arquivo):
  1. a coreografia: instante de lançamento, posição horizontal, altura da explosão, cor, tipo
     (esfera / anel / salgueiro / crackle), quantidade de partículas e tempo de subida de cada
     fogo, mais o fogo final (4 explosões juntas, bem maior);
  2. as direções/velocidades iniciais, o tempo de vida e o "visual" (ponto, caractere ou palavra)
     de cada partícula de cada explosão;
  3. o campo de estrelas do céu;
  4. a silhueta da cidade e da ponte (com janelinhas acesas) da parte de baixo da tela;
  5. a paleta, os tipos de explosão (gravidade, arrasto, cintilação) e as palavrinhas.

COMO RODAR (na raiz do projeto, onde fica o index.html):
    pip install numpy
    python ferramentas/gerar_fogos.py                  # regera fogos-dados.js
    python ferramentas/gerar_fogos.py --semente 5      # outro sorteio (alturas, posições, cores)
    python ferramentas/gerar_fogos.py --fogos 14       # mais fogos no show
    python ferramentas/gerar_fogos.py --preview p.png  # imagem de conferência (precisa de pillow)

Cada fogo: [t, x, y, cor, tipo, n, escala, subida, prioridade]. prioridade=1 (fogo final) nunca é cortado pelo teto de partículas.
Unidades: x e y dos fogos são frações da tela (y = 0 no topo). Tempos em segundos desde o clique no Sim.
Nada aqui copia código ou imagem de terceiros.
"""
import argparse
import base64
import json
import pathlib

import numpy as np

# ============================================================================
# CONFIG - o que você provavelmente quer ajustar
# ============================================================================
ESFERA, ANEL, SALGUEIRO, CRACKLE = range(4)

CONFIG = {
    "semente": 21,
    "n_fogos": 10,                       # fogos "normais" antes do final
    "janela_lancamento": (0.15, 3.0),    # s: quando os foguetes são lançados
    "final_em": 3.3,                     # s: lançamento do fogo final
    "x_faixa": (0.15, 0.85),             # onde os fogos podem estourar na horizontal
    "alt_faixa": (0.17, 0.44),           # altura da explosão (fração da altura da tela, de cima pra baixo)
    "y_lancamento": 0.86,                # de onde sobem os foguetes (logo acima da cidade)
    "subida": (0.5, 0.9),                # tempo de subida = base + k * (distância percorrida em altura)

    # nome, cor do brilho (começo da vida), cor final (apagando) - combina com a flor e a borboleta
    "cores": [
        ("ouro",  (255, 214, 110), (255, 120, 40)),
        ("rosa",  (255, 128, 184), (214, 64, 150)),
        ("mauve", (222, 160, 232), (160, 96, 200)),
        ("azul",  (104, 176, 255), (40, 96, 232)),
        ("prata", (242, 247, 255), (150, 172, 214)),
    ],

    # g = gravidade (em raios da explosão por s²), k = arrasto (1/s), cintila = 0..1
    "tipos": [
        {"nome": "esfera",    "g": 0.28, "k": 2.2, "cintila": 0.0},
        {"nome": "anel",      "g": 0.24, "k": 2.3, "cintila": 0.0},
        {"nome": "salgueiro", "g": 0.85, "k": 1.6, "cintila": 0.15},
        {"nome": "crackle",   "g": 0.20, "k": 2.6, "cintila": 1.0},
    ],
    "padrao_tipos": [ESFERA, ANEL, SALGUEIRO, ESFERA, CRACKLE, SALGUEIRO, ANEL, ESFERA, SALGUEIRO, CRACKLE],
    "n_particulas": {ESFERA: (200, 250), ANEL: (110, 140), SALGUEIRO: (140, 180), CRACKLE: (110, 150)},
    "vida": {ESFERA: (1.15, 1.65), ANEL: (1.25, 1.55), SALGUEIRO: (1.9, 2.5), CRACKLE: (0.55, 1.2)},

    # fogo final: (tipo, cor, partículas, escala do raio) - todos no mesmo ponto e instante
    "final": {"x": 0.5, "y": 0.23, "camadas": [(SALGUEIRO, 0, 300, 1.45), (ESFERA, 1, 230, 1.0),
                                                (ANEL, 3, 120, 0.65), (CRACKLE, 4, 160, 0.85)]},

    # partículas que viram letrinhas: índice 0 = ponto; 1.. = estes textos
    "glifos": ["*", "+", "·", "sim", "brilho", "estrela"],
    "n_caracteres": 3,                   # os 3 primeiros são caracteres, o resto são palavras
    "pct_glifo": {ESFERA: 0.14, ANEL: 0.08, SALGUEIRO: 0.10, CRACKLE: 0.22},
    "pct_palavra": 0.30,                 # dos glifos, quantos são palavras (o resto, caracteres)

    "n_estrelas": 150,
}

# ============================================================================
# coreografia
# ============================================================================


def sequencia_sem_repetir(rng, base, n):
    """sorteia n valores de 'base' (reciclando) sem dois iguais em seguida"""
    base = list(base)
    for _ in range(300):
        seq = [base[i % len(base)] for i in rng.permutation(n)]
        if all(a != b for a, b in zip(seq, seq[1:])):
            return seq
    return [base[i % len(base)] for i in range(n)]


def montar_show(rng, n):
    c = CONFIG
    t0, t1 = c["janela_lancamento"]
    ts = np.sort(np.clip(np.linspace(t0, t1, n) + rng.uniform(-0.08, 0.08, n), t0, t1))

    # posições espalhadas pela tela; dois fogos seguidos nunca ficam colados
    fatias = np.linspace(*c["x_faixa"], n)
    for _ in range(500):
        xs = rng.permutation(fatias) + rng.uniform(-0.03, 0.03, n)
        if np.all(np.abs(np.diff(xs)) >= 0.15):
            break
    xs = np.clip(xs, 0.1, 0.9)

    cores = sequencia_sem_repetir(rng, range(len(c["cores"])), n)
    tipos = [c["padrao_tipos"][i % len(c["padrao_tipos"])] for i in range(n)]

    show = []
    for i in range(n):
        tp = tipos[i]
        cor = cores[i]
        if tp == SALGUEIRO:                       # salgueiro é dourado (ou prata)
            cor = 0 if rng.random() < 0.7 else 4
        lo, hi = c["alt_faixa"]
        if tp == SALGUEIRO:
            lo, hi = lo - 0.01, 0.30              # mais alto: precisa de espaço pra cair
        elif tp == CRACKLE:
            lo, hi = 0.28, hi
        y = rng.uniform(lo, hi)
        n_p = int(rng.integers(*c["n_particulas"][tp]))
        sub = c["subida"][0] + c["subida"][1] * (c["y_lancamento"] - y)
        show.append(dict(t=float(ts[i]), x=float(xs[i]), y=float(y), cor=cor, tipo=tp, n=n_p, esc=1.0, sub=float(sub), vida=1.0, prio=0))

    f = c["final"]
    sub_f = c["subida"][0] + c["subida"][1] * (c["y_lancamento"] - f["y"])
    for (tp, cor, n_p, esc) in f["camadas"]:
        show.append(dict(t=float(c["final_em"]), x=f["x"], y=f["y"], cor=cor, tipo=tp, n=n_p, esc=esc, sub=float(sub_f), vida=1.1, prio=1))
    return show


def particulas(rng, e):
    """direções (vx, vy em [-1, 1], 1 = borda da explosão), vida e glifo de cada partícula de um fogo"""
    c = CONFIG
    n, tp = e["n"], e["tipo"]
    ang = rng.permutation((np.arange(n) + rng.random(n)) / n * 2 * np.pi)  # ângulos bem distribuídos
    if tp == ANEL:
        s = 0.97 + 0.03 * rng.random(n)
        tilt = rng.uniform(0.35, 0.85)                                       # anel visto em perspectiva
        rot = rng.uniform(-0.6, 0.6)
        x, y = np.cos(ang) * s, np.sin(ang) * s * tilt
        vx, vy = x * np.cos(rot) - y * np.sin(rot), x * np.sin(rot) + y * np.cos(rot)
    elif tp == CRACKLE:
        s = 0.2 + 0.8 * rng.random(n) ** 0.8
        vx, vy = np.cos(ang) * s, np.sin(ang) * s
    elif tp == SALGUEIRO:
        s = 0.45 + 0.55 * rng.random(n) ** 0.7
        vx, vy = np.cos(ang) * s, np.sin(ang) * s
    else:                                                                     # esfera: casca brilhante + miolo preenchido
        casca = rng.random(n) < 0.55
        s = np.where(casca, 0.86 + 0.14 * rng.random(n), 0.12 + 0.8 * np.sqrt(rng.random(n)))
        vx, vy = np.cos(ang) * s, np.sin(ang) * s
    lo, hi = c["vida"][tp]
    vida = np.clip((lo + (hi - lo) * rng.random(n)) * e["vida"], 0.3, 2.55)

    glifo = np.zeros(n, np.uint8)
    marca = rng.random(n) < c["pct_glifo"][tp]
    palavra = rng.random(n) < c["pct_palavra"]
    nc, ng = c["n_caracteres"], len(c["glifos"])
    carac = rng.integers(1, nc + 1, n)
    pal = rng.integers(nc + 1, ng + 1, n)
    glifo[marca] = np.where(palavra, pal, carac)[marca]
    return vx, vy, vida, glifo


# ============================================================================
# céu e cidade
# ============================================================================


def estrelas(rng):
    n = CONFIG["n_estrelas"]
    x = rng.integers(0, 1001, n)
    y = (rng.random(n) ** 1.25 * 0.80 * 1000).astype(int)       # mais estrelas no alto
    tam = rng.choice([10, 15, 20], n, p=[0.70, 0.22, 0.08])      # décimos de pixel
    alfa = rng.integers(22, 86, n)
    fase = rng.integers(0, 629, n)
    return np.stack([x, y, tam, alfa, fase], 1).ravel().tolist()


def cidade(rng):
    """x e largura em milésimos da largura da tela; alturas e y em milésimos da altura (a partir de baixo)"""
    predios = []

    def fileira(x0, x1, hmin, hmax):
        x = x0
        while x < x1:
            w = int(rng.integers(34, 74))
            h = int(rng.integers(hmin, hmax))
            ant = int(rng.integers(14, 38)) if rng.random() < 0.22 else 0
            predios.append([int(x), w, h, ant])
            x += w - int(rng.integers(0, 10))

    fileira(-20, 400, 40, 150)
    fileira(640, 1030, 38, 135)
    predios.append([845, 46, 215, 60])                            # torre alta, marca da cidade

    janelas = []
    for (x, w, h, _) in predios:
        for col in range(1, max(2, w // 11)):
            for lin in range(1, max(2, (h - 10) // 17)):
                if rng.random() < 0.28:
                    janelas += [x + 3 + col * 11, 8 + lin * 17]

    # ponte estaiada: tabuleiro, torre única assimétrica e cabos em leque
    deck_y, esp = 44, 9
    tx, tw_base, tw_topo, th = 555, 26, 8, 236
    cabos = []
    n_cabos = 8
    for lado in (-1, 1):
        for i in range(n_cabos):
            f = i / (n_cabos - 1)
            y_prende = deck_y + esp + (th - esp) * (0.55 + 0.40 * f)   # mais alto para os pontos mais longe
            dx = 32 + 30 * i
            cabos.append([tx, int(y_prende), tx + lado * dx, deck_y + esp])
    return {
        "predios": predios, "janelas": janelas,
        "ponte": {"deck": [deck_y, esp], "torre": [tx, tw_base, tw_topo, deck_y + th], "cabos": cabos},
    }


# ============================================================================
# exportação
# ============================================================================


def exportar(destino, semente, n_fogos):
    rng = np.random.default_rng(semente)
    show = montar_show(rng, n_fogos)
    show.sort(key=lambda e: e["t"])

    regs, vida_max = [], 0.0
    for e in show:
        vx, vy, vida, glifo = particulas(rng, e)
        reg = np.zeros(e["n"], dtype=[("vx", "i1"), ("vy", "i1"), ("g", "u1"), ("l", "u1")])
        reg["vx"] = np.round(np.clip(vx, -1, 1) * 127)
        reg["vy"] = np.round(np.clip(vy, -1, 1) * 127)
        reg["g"] = glifo
        reg["l"] = np.round(vida * 100)                         # centésimos de segundo
        regs.append(reg)
        vida_max = max(vida_max, e["t"] + e["sub"] + float(vida.max()))
    blob = np.concatenate(regs).tobytes()

    c = CONFIG
    dados = {
        "v": 1,
        "dur": round(vida_max + 0.1, 1),
        "ylanc": c["y_lancamento"],
        "cores": [[*cor, *fim] for (_, cor, fim) in c["cores"]],
        "tipos": [dict(t) for t in c["tipos"]],
        "glifos": c["glifos"], "ncarac": c["n_caracteres"],
        "shows": [[round(e["t"], 2), round(e["x"], 3), round(e["y"], 3), e["cor"], e["tipo"], e["n"], e["esc"], round(e["sub"], 2), e["prio"]] for e in show],
        "vel": base64.b64encode(blob).decode("ascii"),
        "estrelas": estrelas(rng),
        "cidade": cidade(rng),
    }
    destino.write_text("/* GERADO por ferramentas/gerar_fogos.py - não edite à mão. */\nwindow.FOGOS_DATA = "
                       + json.dumps(dados, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    return show, dados, len(blob) // 4


def prever(show, dados, caminho, tam=(700, 900)):
    """imagem de conferência: posição de cada explosão e a silhueta (sem animação)"""
    from PIL import Image, ImageDraw
    W, H = tam
    img = Image.new("RGB", tam, (6, 8, 28))
    d = ImageDraw.Draw(img)
    for i in range(0, len(dados["estrelas"]), 5):
        x, y, t, a = dados["estrelas"][i:i + 4]
        d.point((x * W / 1000, y * H / 1000), fill=(a * 2, a * 2, a * 2 + 40))
    for (x, w, h, ant) in dados["cidade"]["predios"]:
        d.rectangle([x * W / 1000, H - h * H / 1000, (x + w) * W / 1000, H], fill=(4, 5, 26))
    for (x, y) in zip(dados["cidade"]["janelas"][0::2], dados["cidade"]["janelas"][1::2]):
        d.point((x * W / 1000, H - y * H / 1000), fill=(255, 214, 130))
    for (t, x, y, cor, tp, n, esc, sub, prio) in dados["shows"]:
        r = 0.27 * min(W, H) * esc
        c = tuple(dados["cores"][cor][:3])
        d.ellipse([x * W - r, y * H - r, x * W + r, y * H + r], outline=c)
        d.text((x * W - 6, y * H - 4), f"{t:.1f}", fill=c)
    img.save(caminho)


def main():
    ap = argparse.ArgumentParser(description="Gera fogos-dados.js (coreografia, partículas, estrelas e cidade) para o YesOrNo")
    ap.add_argument("--semente", type=int, default=CONFIG["semente"])
    ap.add_argument("--fogos", type=int, default=CONFIG["n_fogos"], help="quantidade de fogos antes do final")
    ap.add_argument("--saida", default=None, help="caminho do .js (padrão: ../fogos-dados.js)")
    ap.add_argument("--preview", default=None, help="salva um PNG de conferência (precisa de pillow)")
    a = ap.parse_args()

    raiz = pathlib.Path(__file__).resolve().parent.parent
    destino = pathlib.Path(a.saida) if a.saida else raiz / "fogos-dados.js"
    show, dados, total = exportar(destino, a.semente, a.fogos)
    print(f"fogos: {len(show)} explosões ({a.fogos} + final de {len(CONFIG['final']['camadas'])} camadas)")
    print(f"partículas: {total}  | duração do show: {dados['dur']} s")
    print(f"arquivo: {destino}  ({destino.stat().st_size / 1024:.1f} KB)")
    if a.preview:
        prever(show, dados, a.preview)
        print("preview:", a.preview)


if __name__ == "__main__":
    main()
