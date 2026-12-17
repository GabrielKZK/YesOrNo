/*
 * Abertura do YesOrNo: buquê 3D de palavras (Canvas 2D, sem dependências).
 *
 * O buquê NÃO é desenhado aqui: ele é gerado offline em Python (ferramentas/gerar_flor.py)
 * como nuvem de pontos 3D e gravado em flor-pontos.js (window.FLOR_DATA). Este arquivo só
 * lê os pontos, projeta em 3D (giro + câmera levemente de cima + perspectiva), ordena por
 * profundidade e desenha cada ponto como a sua palavrinha. Também controla a saída da
 * abertura (fade) e o "pular com toque/clique".
 *
 * Coreografia (segundos):
 *   0–2,5   formação (borboleta deixa rastro; o buquê se monta: papel, folhas, lírios, rosas)
 *   2,5–4,5 buquê pronto, PARADO de frente (só respira)
 *   4,5–8,5 giro lento de vai-e-vem (0° → SPIN_AMPLITUDE_DEG → 0°) com leve push-in; a borboleta pousa
 *   8,5–10  saída: fade de opacidade + zoom out uniforme leve (sem deformar)
 *
 * AJUSTES RÁPIDOS: mexa só em CONFIG.  Para mudar o desenho (flores, cores, palavras,
 * densidade) edite ferramentas/gerar_flor.py e rode de novo.
 */
(() => {
  "use strict";

  const CONFIG = {
    SPIN_START: 4.5,          // s: quando o buquê começa a girar (antes disso fica parado de frente)
    SPIN_END: 8.5,            // s: fim do giro e início da saída
    SPIN_AMPLITUDE_DEG: 40,   // graus do vai-e-vem. 0 = não gira
    PUSH_IN: 1.08,            // zoom máximo no meio do giro (1 = sem push-in)
    PITCH_DEG: 10,            // câmera levemente de cima (mostra a boca elíptica do cone)
    EXIT_MS: 1500,            // ms: fade de saída. Total em cena ≈ SPIN_END + EXIT_MS = 10 s
    EXIT_ZOOM: 0.05,          // zoom out uniforme na saída (0 = sem zoom)
    SKIP_EXIT_MS: 450,        // ms: saída rápida quando ela toca pra pular
    REDUCED_HOLD_MS: 1500,    // prefers-reduced-motion: buquê pronto e parado por esse tempo
    // Fração dos pontos do arquivo que é desenhada (o arquivo vem embaralhado: dá pra usar só uma parte)
    POINTS: { narrow: 0.5, medium: 0.65, wide: 1.0 },   // celular (<500px) / tablet (<900px) / desktop
    TRAVEL: 0.9,              // s que cada palavra leva do rastro até o seu lugar
    // Quando cada parte sai do rastro da borboleta: [início, janela] em s (tudo pronto em ~2,5 s)
    SPAWN: { cone: [0.15, 0.6], fita: [0.55, 0.4], aba: [0.5, 0.5], folha: [0.7, 0.5], lirio: [0.9, 0.65], rosa: [1.0, 0.75] },
    GLITTER: 280,             // faíscas brancas/prateadas do rastro da borboleta
    FONT: 'ui-monospace, "Courier New", Courier, monospace',
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DEG = Math.PI / 180;
  const smooth01 = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // partes (iguais às do gerar_flor.py)
  const P_ASA = 5, P_CORPO = 6;
  const SPAWN_KEY = ["cone", "fita", "lirio", "rosa", "folha", null, null, "aba"];

  // ---------- leitura do arquivo gerado em Python ----------
  function decode(D) {
    const bin = atob(D.b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const dv = new DataView(u8.buffer);
    const REC = 13, n = D.n, es = D.esc;
    const flor = [], borb = [];
    for (let i = 0; i < n; i++) {
      const o = i * REC, part = dv.getUint8(o + 11);
      const r = {
        x: dv.getInt16(o, true) / es, y: dv.getInt16(o + 2, true) / es, z: dv.getInt16(o + 4, true) / es,
        r: dv.getUint8(o + 6), g: dv.getUint8(o + 7), b: dv.getUint8(o + 8),
        w: dv.getUint8(o + 9), s: dv.getUint8(o + 10) / 100, p: part, gr: dv.getUint8(o + 12),
      };
      (part === P_ASA || part === P_CORPO ? borb : flor).push(r);
    }
    return { flor, borb, words: D.words, groups: D.groups };
  }

  // ---------- animação ----------
  function startAnimation(canvas, onDone) {
    const D = window.FLOR_DATA;
    if (!D || !D.b64) return null;                 // sem o arquivo de pontos: cai direto na tela 1
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const data = decode(D);
    const reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const T_FORMED = 3.0, T_FLIGHT = 2.0, T_LAND = 6.6;
    let W = 0, H = 0, dpr = 1, t = reduced ? T_FORMED : 0, raf = 0, stopped = false, finished = false, holdTimer = 0;
    let t0 = 0, pausedAt = 0, pausedTotal = 0, exitT0 = -1;
    let S = null;
    let quality = 1, frames = 0, lastNow = 0, accum = 0; // qualidade adaptativa: se o aparelho está lento, desenha menos pontos
    const fonts = {};
    const fontOf = (sz) => fonts[sz] || (fonts[sz] = `${sz}px ${CONFIG.FONT}`);
    const cp = Math.cos(CONFIG.PITCH_DEG * DEG), sp = Math.sin(CONFIG.PITCH_DEG * DEG);

    // ----- prepara tudo que depende do tamanho da tela -----
    function prepare() {
      const frac = W < 500 ? CONFIG.POINTS.narrow : W < 900 ? CONFIG.POINTS.medium : CONFIG.POINTS.wide;
      const nAll = data.flor.length, K = Math.max(1, Math.round(nAll * frac));
      const list = data.flor.slice(0, K);
      let ymin = 1e9, ymax = -1e9, rmax = 0;
      for (const p of list) {
        if (p.y < ymin) ymin = p.y;
        if (p.y > ymax) ymax = p.y;
        const r = Math.hypot(p.x, p.z);
        if (r > rmax) rmax = r;
      }
      rmax = 0; { const rs = list.map((p) => Math.hypot(p.x, p.z)).sort((a, b) => a - b); rmax = rs[Math.floor(rs.length * 0.97)]; } // ignora as pontas das folhas
      const room = 0.65;                                            // espaço em cima para a borboleta
      const B = Math.min((0.94 * H) / (ymax - ymin + room), (0.94 * W) / (2 * rmax * 1.1) / CONFIG.PUSH_IN);
      const cy0 = (H - (ymax - ymin + room) * B) / 2 + (ymax + room) * B; // y de tela do y=0 do modelo
      const FS = clamp(Math.round(B / 15), 9, 12);
      const comp = 1 + (1 / Math.sqrt(frac) - 1) * 0.45;                         // menos pontos -> palavras um pouco maiores
      const R = mulberry32(20240214);
      const sPath = { B, ymin, ymax, W, H };
      const n = list.length;
      const P = {
        n, tx: new Float32Array(n), ty: new Float32Array(n), tz: new Float32Array(n),
        sx0: new Float32Array(n), sy0: new Float32Array(n), sz0: new Float32Array(n), d: new Float32Array(n),
        fs: new Float32Array(n), word: new Uint8Array(n), grp: new Uint8Array(n),
        col: new Array(n), rgb: new Uint8Array(n * 3),
        scrX: new Float32Array(n), scrY: new Float32Array(n), key: new Float32Array(n), zr: new Float32Array(n),
        sc: new Float32Array(n), age: new Float32Array(n), u: new Float32Array(n),
        order: new Uint32Array(n),
      };
      list.forEach((p, i) => {
        P.tx[i] = p.x; P.ty[i] = p.y; P.tz[i] = p.z; P.word[i] = p.w; P.grp[i] = p.gr;
        P.fs[i] = FS * p.s * comp;
        P.rgb[i * 3] = p.r; P.rgb[i * 3 + 1] = p.g; P.rgb[i * 3 + 2] = p.b;
        P.col[i] = `rgb(${p.r},${p.g},${p.b})`;
        const sp_ = CONFIG.SPAWN[SPAWN_KEY[p.p]] || CONFIG.SPAWN.cone;
        let q = R();
        if (p.p === 0) q = 0.55 * clamp((p.y + 1.9) / 1.7, 0, 1) + 0.45 * q;     // o cone sobe da ponta pra boca
        P.d[i] = sp_[0] + sp_[1] * q;
      });
      S = { P, B, cy0, FS, comp, sPath, rmax, ymin, ymax, R };
      // ponto de partida de cada palavra: onde a borboleta estava quando ela saiu do rastro (rastro largo)
      for (let i = 0; i < n; i++) {
        const b = bpath(P.d[i]);
        P.sx0[i] = b.x + (R() - 0.5) * 0.36; P.sy0[i] = b.y + (R() - 0.5) * 0.36; P.sz0[i] = b.z + (R() - 0.5) * 0.36;
      }
      // faíscas do rastro (prata/branco): nascem na trilha da borboleta, caem devagar e somem
      const ng = Math.round(CONFIG.GLITTER * Math.max(0.5, frac));
      S.glit = [];
      for (let i = 0; i < ng; i++) {
        const ts = 0.05 + R() * 2.3, b = bpath(ts);
        S.glit.push({
          ts, life: 0.8 + R() * 0.8, x: b.x + (R() - 0.5) * 0.7, y: b.y + (R() - 0.5) * 0.7, z: b.z + (R() - 0.5) * 0.5,
          vy: -0.1 - R() * 0.2, w: R() < 0.5 ? 6 : 5, fs: 3.5 + R() * 1.5, c: R() < 0.5 ? "#ffffff" : "#c9d3e6",
        });
      }
    }

    // trajeto da borboleta em unidades do modelo: voo em senoide até o topo, depois órbita 3D
    function bpath(tt) {
      const sp_ = S ? S.sPath : null;
      const B = sp_ ? sp_.B : 100, Wb = sp_ ? sp_.W / B : 4, ymin = sp_ ? sp_.ymin : -1.8, ymax = sp_ ? sp_.ymax : 1.4;
      const oy = ymax + 0.32, rx = 0.95, ry = 0.26;
      if (tt < T_FLIGHT) {
        const u = clamp(tt / T_FLIGHT, 0, 1), e = u * u * (3 - 2 * u);
        const sx = -Wb / 2 - 0.5, sy = ymin + 0.5, ex = rx, ey = oy;
        return { x: sx + (ex - sx) * e, y: sy + (ey - sy) * e + Math.sin(u * Math.PI * 3) * 0.55 * (1 - u), z: 0 };
      }
      const a = (tt - T_FLIGHT) * 1.7;
      return { x: Math.cos(a) * rx, y: oy + Math.sin(2 * a) * ry, z: Math.sin(a) * rx * 0.9 };
    }

    function layout() {
      // clientWidth/Height não sofrem efeito de transform
      const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
      if (S && Math.abs(w - W) < 1 && Math.abs(h - H) < 1) return;
      W = w; H = h;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      prepare();
      if (reduced || stopped) draw();
    }

    // projeção 3D: giro (yaw) em torno do eixo vertical, câmera levemente de cima (pitch), perspectiva
    function project(x, y, z, cs, sn, zoom, out) {
      const xr = x * cs + z * sn, zr = -x * sn + z * cs;
      const y2 = y * cp - zr * sp, z2 = y * sp + zr * cp;
      const s = clamp(1 / (1 - z2 / 7), 0.85, 1.2);
      out.sx = W / 2 + xr * S.B * s * zoom;
      out.sy = H / 2 + (S.cy0 - H / 2 - y2 * S.B * s) * zoom;
      out.zr = zr; out.s = s;
    }

    const tmp = { sx: 0, sy: 0, zr: 0, s: 1 };

    function drawButterfly(bx, by, sc, flap, zr, rot) {
      const depth = 0.7 + 0.3 * clamp((zr / 1.2 + 1) / 2, 0, 1);
      ctx.globalAlpha = clamp(t / 0.2, 0, 1) * depth;
      const WS = 0.34 * S.B * sc, cs = Math.cos(rot), sn = Math.sin(rot);
      let last = "";
      for (const q of data.borb) {
        const lx = (q.p === P_ASA ? q.x * flap : q.x) * WS, ly = q.y * WS;
        const fsz = fontOf(Math.max(3.5, Math.round(S.FS * q.s * S.comp * sc * 2) / 2));
        if (fsz !== last) { ctx.font = fsz; last = fsz; }
        ctx.fillStyle = `rgb(${q.r},${q.g},${q.b})`;
        ctx.fillText(data.words[q.w], bx + lx * cs - ly * sn, by - (lx * sn + ly * cs));
        if (q.p === P_ASA) ctx.fillText(data.words[q.w], bx - lx * cs - ly * sn, by - (-lx * sn + ly * cs));
      }
      ctx.globalAlpha = 1;
    }

    function draw() {
      // zoom out uniforme e leve na saída (escala igual em x e y, em torno do centro)
      let z = 1;
      if (exitT0 >= 0 && CONFIG.EXIT_ZOOM > 0) {
        const u = clamp((t - exitT0) / (CONFIG.EXIT_MS / 1000), 0, 1);
        z = 1 - CONFIG.EXIT_ZOOM * smooth01(u);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (W / 2) * (1 - z), dpr * (H / 2) * (1 - z));
      ctx.textAlign = "center"; ctx.textBaseline = "middle";

      const motion = reduced ? 0 : 1;
      const D_ = CONFIG.SPIN_END - CONFIG.SPIN_START;
      const u = reduced ? 0 : clamp((t - CONFIG.SPIN_START) / D_, 0, 1);
      const e = Math.sin(Math.PI * u) ** 2;                    // 0 → 1 → 0 (começa e termina de frente)
      const th = CONFIG.SPIN_AMPLITUDE_DEG * DEG * e;
      const zoom = 1 + (CONFIG.PUSH_IN - 1) * e;
      const cs = Math.cos(th), sn = Math.sin(th);
      const sway = Math.sin(t * 0.8) * 0.006 * motion;          // balanço leve (pivô na ponta do cone)
      const breath = Math.sin(t * 1.2) * 0.012 * motion;        // respiração vertical do conjunto
      const P = S.P, TR = CONFIG.TRAVEL;
      let cnt = 0;
      const gz = [];
      for (let g = 0; g < data.groups.length; g++) {            // profundidade de cada flor inteira
        const c = data.groups[g];
        gz.push(-c[0] * sn + c[2] * cs);
      }
      const nDraw = Math.max(1, Math.floor(P.n * quality)), fq = 1 + (1 / Math.sqrt(quality) - 1) * 0.45;
      for (let i = 0; i < nDraw; i++) {
        const age = t - P.d[i];
        if (age < 0) continue;
        const uu = clamp(age / TR, 0, 1), ee = 1 - Math.pow(1 - uu, 3);   // posição sem estado: só depende do tempo
        const x = P.sx0[i] + (P.tx[i] - P.sx0[i]) * ee, y = P.sy0[i] + (P.ty[i] - P.sy0[i]) * ee, zz = P.sz0[i] + (P.tz[i] - P.sz0[i]) * ee;
        project(x + sway * (-1.9 - P.ty[i]) * -1, y + breath, zz, cs, sn, zoom, tmp);
        P.scrX[i] = tmp.sx; P.scrY[i] = tmp.sy; P.zr[i] = tmp.zr; P.sc[i] = tmp.s * zoom; P.age[i] = age; P.u[i] = uu;
        const g = P.grp[i];
        // ordem de pintura: flor inteira (80%) + detalhe do ponto (20%) -> cada flor fica coesa
        P.key[i] = g === 255 ? tmp.zr : gz[g] + 0.2 * (tmp.zr - gz[g]);
        P.order[cnt++] = i;
      }
      const ord = P.order.subarray(0, cnt);
      ord.sort((a, b) => P.key[a] - P.key[b]);                  // painter: de trás pra frente

      // faíscas do rastro (atrás do buquê)
      if (t < 4.5) {
        ctx.fillStyle = "#fff";
        let lf = "";
        for (const gl of S.glit) {
          const a = t - gl.ts;
          if (a < 0 || a > gl.life) continue;
          project(gl.x, gl.y + gl.vy * a, gl.z, 1, 0, 1, tmp);
          ctx.globalAlpha = (1 - a / gl.life) * 0.9;
          ctx.fillStyle = gl.c;
          const f = fontOf(Math.round(gl.fs * 2) / 2);
          if (f !== lf) { ctx.font = f; lf = f; }
          ctx.fillText(data.words[gl.w], tmp.sx, tmp.sy);
        }
        ctx.globalAlpha = 1;
      }

      // borboleta: voo -> órbita -> pouso numa flor do topo
      const bp = bpath(reduced ? T_FLIGHT : t);
      project(bp.x, bp.y, bp.z, 1, 0, 1, tmp);
      let bx = tmp.sx, by = tmp.sy, bzr = bp.z;
      const orbitA = (t - T_FLIGHT) * 1.7;
      let flap = reduced ? 1 : 0.4 + 0.6 * Math.abs(Math.sin(t * 9));
      let rot = reduced ? 0 : 0.22 * Math.cos(orbitA) * (t > T_FLIGHT ? 1 : 0);
      const wl = reduced ? 0 : smooth01((t - T_LAND) / 1.6);
      if (wl > 0) {                                              // pousa e fica presa à flor (gira junto)
        const c = data.groups[3] || [0, 1.2, 0.4];
        project(c[0] + 0.2, c[1] + 0.34, c[2] + 0.12, cs, sn, zoom, tmp);
        bx += (tmp.sx - bx) * wl; by += (tmp.sy - by) * wl; bzr = bzr * (1 - wl) + tmp.zr * wl;
        flap = flap * (1 - wl) + (0.6 + 0.4 * Math.abs(Math.sin(t * 2.4))) * wl;
        rot *= 1 - wl;
      }
      const bsc = zoom * clamp(1 / (1 - bzr / 7), 0.85, 1.2);
      const behind = bzr < 0 && wl < 0.5;
      if (behind) drawButterfly(bx, by, bsc, flap, bzr, rot);

      let lastFont = "";
      for (let k = 0; k < cnt; k++) {
        const i = ord[k];
        const uu = P.u[i];
        let col;
        if (uu >= 1) col = P.col[i];
        else {
          const m = smooth01(uu), o = i * 3;                    // nasce branco e ganha a cor
          col = `rgb(${(255 + (P.rgb[o] - 255) * m) | 0},${(255 + (P.rgb[o + 1] - 255) * m) | 0},${(255 + (P.rgb[o + 2] - 255) * m) | 0})`;
        }
        const depth = 0.72 + 0.28 * clamp((P.zr[i] / 1.2 + 1) / 2, 0, 1);   // mais longe = mais transparente, nunca vazio
        ctx.globalAlpha = clamp(P.age[i] / 0.25, 0, 1) * depth;
        ctx.fillStyle = col;
        const f = fontOf(Math.max(3.5, Math.round(P.fs[i] * fq * P.sc[i] * 2) / 2));
        if (f !== lastFont) { ctx.font = f; lastFont = f; }
        ctx.fillText(data.words[P.word[i]], P.scrX[i], P.scrY[i]);
      }
      ctx.globalAlpha = 1;
      if (!behind) drawButterfly(bx, by, bsc, flap, bzr, rot);
    }

    function finish() {
      if (finished) return;
      finished = true;
      exitT0 = t;
      onDone();
    }

    function frame(now) {
      raf = 0;
      if (stopped) return;
      t = (now - t0 - pausedTotal) / 1000;   // relógio real: a formação fecha no tempo certo mesmo com FPS baixo
      if (lastNow && t > 0.6) {                // mede o FPS e reduz a quantidade de pontos se o aparelho estiver lento
        accum += now - lastNow; frames++;
        if (frames >= 30) { if (accum / frames > 34 && quality > 0.55) quality = Math.max(0.55, quality * 0.85); accum = 0; frames = 0; }
      }
      lastNow = now;
      draw();
      if (t >= CONFIG.SPIN_END) finish();    // inicia a saída; a animação segue viva durante o fade
      raf = requestAnimationFrame(frame);
    }

    function onVisibility() {
      if (stopped || reduced) return;
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0; pausedAt = performance.now();
      } else if (!raf) {
        pausedTotal += performance.now() - pausedAt;
        raf = requestAnimationFrame(frame);
      }
    }

    layout();
    window.addEventListener("resize", layout);
    document.addEventListener("visibilitychange", onVisibility);
    if (reduced) {
      draw();
      holdTimer = setTimeout(() => { exitT0 = t; finish(); }, CONFIG.REDUCED_HOLD_MS);
    } else {
      t0 = performance.now();
      raf = requestAnimationFrame(frame);
    }

    return {
      stop() {
        stopped = true;
        if (raf) cancelAnimationFrame(raf);
        clearTimeout(holdTimer);
        window.removeEventListener("resize", layout);
        document.removeEventListener("visibilitychange", onVisibility);
      },
    };
  }

  // ---------- controle da abertura ----------
  const intro = document.getElementById("intro");
  const canvas = document.getElementById("flowerCanvas");
  let ended = false, anim = null;

  function end(fast) {
    if (ended) return;
    ended = true;
    const ms = fast === true ? CONFIG.SKIP_EXIT_MS : CONFIG.EXIT_MS;
    document.body.classList.remove("intro-on"); // libera a tela 1 por baixo (a camada ainda cobre e captura toques)
    if (!intro) return;
    intro.style.setProperty("--exit-ms", ms + "ms");
    intro.classList.add("leaving");             // só fade de opacidade (o zoom é feito dentro do canvas, uniforme)
    setTimeout(() => { intro.classList.add("gone"); if (anim) anim.stop(); }, ms + 150);
  }

  if (!intro || !canvas) {
    end();
  } else {
    try {
      anim = startAnimation(canvas, () => end(false));
      if (!anim) end(true);
    } catch (err) {
      console.warn("Abertura desativada:", err);
      end(true);
    }
    // Pular: usa "click" (e não pointerdown) para a camada absorver o próprio clique/toque.
    // Assim ele nunca cai em Sim/Não por baixo.
    intro.addEventListener("click", (e) => { e.preventDefault(); end(true); });
    document.addEventListener("keydown", (e) => {
      if (!ended && (e.key === "Enter" || e.key === " " || e.key === "Escape")) end(true);
    });
    setTimeout(() => end(true), 11500); // rede de segurança
  }
})();
