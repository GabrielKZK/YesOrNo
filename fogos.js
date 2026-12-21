/*
 * Fogos de artifício da comemoração do "Sim" (Canvas 2D, sem dependências).
 *
 * A ARTE do show (coreografia, direções e vida de cada partícula, estrelas, cidade e ponte) é
 * gerada em Python (ferramentas/gerar_fogos.py) e gravada em fogos-dados.js (window.FOGOS_DATA).
 * Este arquivo só SIMULA (subida do foguete, gravidade, arrasto, cintilação, fade) e DESENHA.
 *
 * Duas camadas, ambas sem receber toque (pointer-events: none):
 *   - céu (atrás do conteúdo): gradiente noturno, estrelas e a silhueta da cidade/ponte;
 *   - faíscas (na frente): foguetes, explosões e letrinhas.
 * O formulário continua legível e clicável por cima do céu enquanto os fogos caem.
 *
 * Uso: Fogos.iniciar()  (chamado em accept(), só quando ela aceita). Retorna false se não rodou
 * (sem dados, sem canvas ou prefers-reduced-motion) - nesse caso a comemoração segue sem fogos.
 *
 * AJUSTES RÁPIDOS: CONFIG aqui (tamanho, limites, fade); o desenho do show fica no gerar_fogos.py.
 */
(() => {
  "use strict";

  const CONFIG = {
    VELOCIDADE: 1,                        // 1 = tempo como gerado; 0.8 = show 20% mais lento
    RAIO: 0.27,                           // raio da explosão = RAIO × menor lado da tela (× escala de cada fogo)
    MAX_VIVAS: { estreita: 1100, larga: 1700 }, // teto de partículas vivas (celular / resto)
    RESERVA: 0.85,                        // fogos comuns só usam esta fração do teto; o final pode usar tudo
    FINAS: 0.7,                           // em tela estreita desenha só esta fração das partículas de cada explosão
    FADE_IN_MS: 500,                      // céu escurecendo
    FADE_OUT_MS: 700,                     // céu clareando no fim (depois o canvas é removido)
    CEU_FPS: 6,                           // quantas vezes por segundo o céu é redesenhado (cintilar das estrelas)
    FAISCAS_POR_S: { estreita: 40, larga: 70 }, // rastro de faíscas de cada foguete subindo
    FONTE: 'ui-monospace, "Courier New", Courier, monospace',
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let rodando = false;

  function iniciar() {
    if (rodando) return false;
    const D = window.FOGOS_DATA;
    if (!D || !Array.isArray(D.shows) || !D.shows.length || !D.vel || !D.cores || !D.tipos) return false;
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return false;

    // ----- dados gerados pelo Python -----
    let bytes;
    try {
      const bin = atob(D.vel);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch (e) { return false; }
    const offs = [];
    let total = 0;
    for (const s of D.shows) { offs.push(total); total += s[5]; }
    if (bytes.length < total * 4) return false;

    const ceu = document.createElement("canvas");
    const fa = document.createElement("canvas");
    const cc = ceu.getContext("2d"), cf = fa.getContext("2d");
    if (!cc || !cf) return false;
    ceu.className = "fogos-ceu"; fa.className = "fogos-faiscas";
    for (const c of [ceu, fa]) { c.setAttribute("aria-hidden", "true"); c.setAttribute("role", "presentation"); }

    rodando = true;
    document.body.appendChild(ceu);
    document.body.appendChild(fa);

    // ----- estado -----
    let W = 0, H = 0, dpr = 1, U = 1, estreita = false;
    let t = 0, last = 0, raf = 0, acabando = false, encerrado = false, quality = 1;
    let bg = null, ultimoCeu = -1;
    let proximo = 0;                              // próximo fogo a lançar
    const foguetes = [], flashes = [], pool = [];
    let vivas = 0, ptr = 0, maxVivas = 0, sobraFaisca = 0, fCount = 0, fAcum = 0;

    // cores já prontas em 16 tons (do brilho inicial até a cor final)
    const COLS = D.cores.map((c) => {
      const out = [];
      for (let s = 0; s < 16; s++) {
        const q = s / 15;
        out.push(`rgb(${Math.round(c[0] + (c[3] - c[0]) * q)},${Math.round(c[1] + (c[4] - c[1]) * q)},${Math.round(c[2] + (c[5] - c[2]) * q)})`);
      }
      return out;
    });
    let fontCar = "", fontPal = "";

    // ----- tamanho e fundo -----
    function medir() {
      W = fa.clientWidth || window.innerWidth;
      H = fa.clientHeight || window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const c of [ceu, fa]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      cc.setTransform(dpr, 0, 0, dpr, 0, 0);
      cf.setTransform(dpr, 0, 0, dpr, 0, 0);
      estreita = W < 500;
      U = clamp(Math.min(W, H) / 400, 0.8, 2.2);
      maxVivas = estreita ? CONFIG.MAX_VIVAS.estreita : CONFIG.MAX_VIVAS.larga;
      const fc = Math.round(8 * Math.pow(U, 0.35)), fp = Math.round(7 * Math.pow(U, 0.35));
      fontCar = `${clamp(fc, 8, 12)}px ${CONFIG.FONTE}`;
      fontPal = `${clamp(fp, 7, 10)}px ${CONFIG.FONTE}`;
      montarFundo();
      ultimoCeu = -1;
      desenharCeu();
    }

    // gradiente + horizonte + cidade/ponte, desenhados uma vez por tamanho de tela
    function montarFundo() {
      bg = document.createElement("canvas");
      bg.width = Math.round(W * dpr); bg.height = Math.round(H * dpr);
      const g = bg.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, "#02030c"); gr.addColorStop(0.45, "#070c2a"); gr.addColorStop(0.8, "#10163f"); gr.addColorStop(1, "#2a1b4a");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      const rg = g.createRadialGradient(W * 0.5, H, 0, W * 0.5, H, Math.max(W, H) * 0.7);
      rg.addColorStop(0, "rgba(160,76,150,.30)"); rg.addColorStop(1, "rgba(160,76,150,0)");
      g.fillStyle = rg; g.fillRect(0, 0, W, H);

      const C = D.cidade;
      if (!C) return;
      const X = (v) => (v * W) / 1000, Yb = (v) => H - (v * H) / 1000, Hh = (v) => (v * H) / 1000;
      g.fillStyle = "#04051a";
      g.strokeStyle = "#04051a";
      const P = C.ponte;
      if (P) g.fillRect(0, Yb(P.deck[0]), W, Hh(P.deck[0]) + 1);          // água
      for (const [x, w, h, ant] of C.predios) {
        g.fillRect(X(x), Yb(h), X(w) + 0.6, Hh(h) + 2);
        if (ant) g.fillRect(X(x + w / 2) - 0.7, Yb(h + ant), 1.4, Hh(ant) + 1);
      }
      if (P) {
        g.fillRect(0, Yb(P.deck[0] + P.deck[1]), W, Hh(P.deck[1]));         // tabuleiro
        const [tx, bw, tw, ty] = P.torre;                                    // torre
        g.beginPath();
        g.moveTo(X(tx - bw / 2), Yb(P.deck[0]));
        g.lineTo(X(tx + bw / 2), Yb(P.deck[0]));
        g.lineTo(X(tx + tw / 2), Yb(ty));
        g.lineTo(X(tx - tw / 2), Yb(ty));
        g.closePath(); g.fill();
        g.strokeStyle = "#0a0d2c"; g.lineWidth = 1.1;                        // cabos em leque
        g.beginPath();
        for (const [x1, y1, x2, y2] of P.cabos) { g.moveTo(X(x1), Yb(y1)); g.lineTo(X(x2), Yb(y2)); }
        g.stroke();
      }
      g.fillStyle = "rgba(255,214,138,.5)";                                  // janelinhas acesas
      for (let i = 0; i + 1 < C.janelas.length; i += 2) g.fillRect(X(C.janelas[i]), Yb(C.janelas[i + 1]), 1.5, 1.5);
    }

    function desenharCeu() {
      cc.clearRect(0, 0, W, H);
      cc.drawImage(bg, 0, 0, W, H);
      const E = D.estrelas;
      if (!E) return;
      cc.fillStyle = "#dfe8ff";
      for (let i = 0; i + 4 < E.length; i += 5) {
        const tam = E[i + 2] / 10, ph = E[i + 4] / 100;
        cc.globalAlpha = (E[i + 3] / 100) * (0.6 + 0.4 * Math.sin(t * 1.7 + ph * 9));
        cc.fillRect((E[i] * W) / 1000 - tam / 2, (E[i + 1] * H) / 1000 - tam / 2, tam, tam);
      }
      cc.globalAlpha = 1;
    }

    // ----- partículas -----
    function alocar() {
      const n = pool.length;
      for (let i = 0; i < n; i++) {
        const j = (ptr + i) % n;
        if (!pool[j].a) { ptr = j + 1; return pool[j]; }
      }
      if (n < maxVivas + 80) {
        const p = { a: false, x: 0, y: 0, vx: 0, vy: 0, k: 2, grav: 0, age: 0, life: 1, ci: 0, g: 0, flick: 0, ph: 0, size: 2 };
        pool.push(p);
        return p;
      }
      return null;
    }

    function lancar(i) {
      const s = D.shows[i];
      const sub = s[7];
      const x = s[1] * W, yb = s[2] * H, y0 = D.ylanc * H;
      foguetes.push({ i, t0: s[0], sub, x0: x + (Math.random() - 0.5) * 8 * U, xb: x, y0, yb, ph: Math.random() * 6.28, x: x, y: y0 });
    }

    function explodir(f) {
      const s = D.shows[f.i], tipo = D.tipos[s[4]];
      const k = tipo.k;
      let R = CONFIG.RAIO * Math.min(W, H) * s[6];
      R = Math.min(R, Math.max(50, f.yb * 1.25), Math.max(50, Math.min(f.xb, W - f.xb) * 1.25)); // cabe na tela
      const off = offs[f.i], n = s[5];
      const limite = s[8] ? maxVivas : Math.floor(maxVivas * CONFIG.RESERVA); // o fogo final tem prioridade
      for (let j = 0; j < n; j++) {
        if (estreita && (j % 10) >= Math.round(CONFIG.FINAS * 10)) continue;
        if (quality < 1 && (j % 10) >= Math.round(quality * 10)) continue;
        if (vivas >= limite) break;
        const p = alocar();
        if (!p) break;
        const o = (off + j) * 4;
        p.x = f.xb; p.y = f.yb;
        p.vx = (((bytes[o] << 24) >> 24) / 127) * R * k;
        p.vy = (((bytes[o + 1] << 24) >> 24) / 127) * R * k;
        p.k = k; p.grav = tipo.g * R;
        p.g = bytes[o + 2]; p.life = bytes[o + 3] / 100; p.age = 0;
        p.ci = s[3]; p.flick = tipo.cintila; p.ph = (j * 2.399) % 6.283;
        p.size = (2.0 + ((j * 7) % 5) * 0.2) * Math.pow(U, 0.4);
        p.a = true; vivas++;
      }
      flashes.push({ x: f.xb, y: f.yb, t0: t, r: R * 0.5, ci: s[3] });
    }

    function faisca(f) {
      if (vivas >= maxVivas * 0.9) return;
      const p = alocar();
      if (!p) return;
      p.x = f.x + (Math.random() - 0.5) * 2; p.y = f.y + 2 * U;
      p.vx = (Math.random() - 0.5) * 26 * U; p.vy = (14 + Math.random() * 30) * U;
      p.k = 2.5; p.grav = 70 * U; p.g = 0; p.life = 0.3 + Math.random() * 0.25; p.age = 0;
      p.ci = 0; p.flick = 0; p.ph = Math.random() * 6.28; p.size = 1.5 * Math.pow(U, 0.4);
      p.a = true; vivas++;
    }

    function atualizar(dt) {
      // lançamentos no instante gerado pelo Python
      while (proximo < D.shows.length && t >= D.shows[proximo][0]) lancar(proximo++);
      const taxa = estreita ? CONFIG.FAISCAS_POR_S.estreita : CONFIG.FAISCAS_POR_S.larga;
      for (let i = 0; i < foguetes.length; ) {            // em ordem: no fogo final a camada maior explode primeiro
        const f = foguetes[i];
        const u = clamp((t - f.t0) / f.sub, 0, 1), e = 1 - (1 - u) * (1 - u);       // sobe desacelerando
        f.y = f.y0 + (f.yb - f.y0) * e;
        f.x = f.x0 + (f.xb - f.x0) * e + Math.sin(u * 9 + f.ph) * 3 * U * (1 - u);
        sobraFaisca += taxa * dt;
        while (sobraFaisca >= 1) { faisca(f); sobraFaisca -= 1; }
        if (u >= 1) { explodir(f); foguetes.splice(i, 1); } else i++;
      }
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        if (!p.a) continue;
        p.age += dt;
        if (p.age >= p.life) { p.a = false; vivas--; continue; }
        const kd = Math.exp(-p.k * dt);
        p.vx *= kd; p.vy = p.vy * kd + p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      for (let i = flashes.length - 1; i >= 0; i--) if (t - flashes[i].t0 > 0.3) flashes.splice(i, 1);
    }

    function desenhar() {
      cf.clearRect(0, 0, W, H);
      cf.textAlign = "center"; cf.textBaseline = "middle";
      // clarão da explosão
      for (const fl of flashes) {
        const a = 1 - (t - fl.t0) / 0.3;
        const c = D.cores[fl.ci];
        const g = cf.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.r);
        g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${0.5 * a})`);
        g.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
        cf.globalAlpha = 1; cf.fillStyle = g;
        cf.fillRect(fl.x - fl.r, fl.y - fl.r, fl.r * 2, fl.r * 2);
      }
      // cabeça dos foguetes
      cf.globalAlpha = 1; cf.fillStyle = "#fff3c4";
      for (const f of foguetes) { const s = 2.4 * Math.pow(U, 0.4); cf.fillRect(f.x - s / 2, f.y - s / 2, s, s); }
      // partículas
      let fontAtual = "";
      const vmin = 50 * U;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        if (!p.a) continue;
        const a = p.age / p.life;
        let al = Math.pow(1 - a, 1.15);
        if (p.flick) al *= 1 - p.flick * 0.85 * (0.5 + 0.5 * Math.sin(t * 46 + p.ph));
        if (al < 0.03) continue;
        cf.globalAlpha = al;
        const col = COLS[p.ci][Math.min(15, (a * 16) | 0)];
        if (p.g) {
          const f = p.g <= D.ncarac ? fontCar : fontPal;                    // minoria: caractere ou palavrinha
          if (f !== fontAtual) { cf.font = f; fontAtual = f; }
          cf.fillStyle = col;
          cf.fillText(D.glifos[p.g - 1], p.x, p.y);
          continue;
        }
        const s = p.size * (1 - 0.45 * a);
        if (Math.abs(p.vx) + Math.abs(p.vy) > vmin) {                       // rápida: risco curto
          cf.strokeStyle = col; cf.lineWidth = s;
          cf.beginPath(); cf.moveTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); cf.lineTo(p.x, p.y); cf.stroke();
        } else {
          cf.fillStyle = col; cf.fillRect(p.x - s / 2, p.y - s / 2, s, s);
        }
      }
      cf.globalAlpha = 1;
    }

    // ----- laço principal -----
    function quadro(now) {
      raf = 0;
      if (encerrado) return;
      // relógio real: o show cumpre o roteiro mesmo se o aparelho engasgar; a física avança em passos curtos
      const dtReal = last ? Math.min(0.25, (now - last) / 1000) : 0.016;
      last = now;
      let resto = dtReal * CONFIG.VELOCIDADE;
      // qualidade adaptativa: se o aparelho está lento, as próximas explosões ficam mais enxutas
      fAcum += dtReal; fCount++;
      if (fCount >= 20) { if (fAcum / fCount > 0.036 && quality > 0.5) quality = Math.max(0.5, quality * 0.8); fAcum = 0; fCount = 0; }
      while (resto > 1e-6) {
        const h = Math.min(resto, 0.033);
        t += h; resto -= h;
        atualizar(h);
      }
      desenhar();
      const cf_ = Math.floor(t * CONFIG.CEU_FPS);
      if (cf_ !== ultimoCeu) { ultimoCeu = cf_; desenharCeu(); }
      const acabou = proximo >= D.shows.length && foguetes.length === 0 && vivas === 0 && t > 1;
      if (acabou || t > D.dur + 3) { terminar(); return; }
      raf = requestAnimationFrame(quadro);
    }

    function terminar() {
      if (acabando) return;
      acabando = true;
      cf.clearRect(0, 0, W, H);
      ceu.classList.remove("on"); ceu.classList.add("saindo");               // céu clareia e some
      setTimeout(limpar, CONFIG.FADE_OUT_MS + 150);
    }

    function limpar() {
      if (encerrado) return;
      encerrado = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("resize", medir);
      document.removeEventListener("visibilitychange", visibilidade);
      clearTimeout(seguranca);
      ceu.remove(); fa.remove();                                            // canvas removido do DOM
      rodando = false;
    }

    function visibilidade() {
      if (encerrado || acabando) return;
      if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; }
      else if (!raf) { last = 0; raf = requestAnimationFrame(quadro); }
    }

    const seguranca = setTimeout(limpar, (D.dur + 20) * 1000);             // rede de segurança (aba oculta etc.)
    window.addEventListener("resize", medir);
    document.addEventListener("visibilitychange", visibilidade);
    medir();
    void ceu.offsetWidth;                                                    // força o layout p/ a transição do fade-in
    ceu.classList.add("on");
    raf = requestAnimationFrame(quadro);
    return true;
  }

  window.Fogos = { iniciar };
})();
