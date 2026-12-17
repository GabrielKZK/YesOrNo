# Gerador do buquê (Python)

A flor da abertura é uma **nuvem de pontos 3D** gerada aqui em Python/NumPy e gravada em
`flor-pontos.js` (na raiz do site). O site continua 100% estático: `flor.js` só lê esse
arquivo, projeta os pontos em 3D e desenha cada um como a sua palavrinha no Canvas.

## Rodar

Na raiz do projeto (onde fica o `index.html`):

```
pip install numpy pillow
python ferramentas/gerar_flor.py                       # regera flor-pontos.js
python ferramentas/gerar_flor.py --preview prev.png    # + imagem de conferência (pontos coloridos, sem palavras)
python ferramentas/gerar_flor.py --densidade 1.3       # mais pontos (arquivo maior)
python ferramentas/gerar_flor.py --semente 12          # outro sorteio
python ferramentas/gerar_flor.py --tudo                # mantém também o lado de trás das flores
```

Depois de regerar, faça commit do `flor-pontos.js` junto com o resto.

## Onde mexer (bloco `CONFIG` no topo do `gerar_flor.py`)

| Quer mudar | Chave |
|---|---|
| palavras de cada parte | `palavras` (ordem: papel, rosa, lírio, flor, folha, borboleta, voa) |
| quantidade de pontos | `densidade` ou `--densidade`; por parte em `dens` |
| tamanho das palavras | `tam` (relativo; o `flor.js` multiplica pelo tamanho da tela) |
| número, posição e tamanho dos lírios | `lirios` = (azimute°, elevação°, raio, rotação°) |
| número, posição, tamanho e cor das rosas | `rosas` = (azimute°, elevação°, raio, paleta) |
| cores das rosas / papel / fita / folhas | `PAL_ROSA`, `PAPEL`, `FITA`, `VERDE` |
| folhas e abas do papel | `folhas`, `abas` |

Tempos, giro, push-in, quantidade de pontos desenhados por tela e rastro da borboleta ficam
no `CONFIG` do `flor.js`.

## Formato do arquivo

`flor-pontos.js` define `window.FLOR_DATA` com `words`, `groups` (centro de cada flor) e `b64`:
13 bytes por ponto (x, y, z em int16, cor RGB já sombreada, índice da palavra, tamanho, parte, flor),
em ordem embaralhada. Por isso o `flor.js` pode desenhar só os primeiros K pontos em tela
estreita ou aparelho lento e a forma continua inteira.
