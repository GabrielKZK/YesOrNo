/*
 * Abertura do YesOrNo: buquê feito de palavras (Canvas 2D, sem dependências).
 * Controla também a saída da abertura (fade) e o "pular com toque/clique".
 *
 * AJUSTES RÁPIDOS: mexa só em CONFIG.
 */
(() => {
  "use strict";

  const CONFIG = {
    TOTAL_TIME: 4.0,        // segundos até a abertura sair sozinha
    REDUCED_HOLD_MS: 1000,  // prefers-reduced-motion: tempo com o buquê já pronto
    PARTICLES: { narrow: 900, medium: 1200, wide: 1500 }, // celular (<500px) / tablet (<900px) / desktop
    LERP: 0.055,            // 0.04–0.07: maior = partículas chegam mais rápido
    // Quando cada parte começa a sair do rastro da borboleta: [início, duração] em segundos
    SPAWN: { cone: [0.3, 1.0], leaves: [1.0, 0.7], lilies: [1.3, 0.9], roses: [1.7, 0.8] },
    // Palavras de cada parte (sorteadas por partícula)
    WORDS: {
      rose: ["rosa"],
      lily: ["lírio", "&", "flor"],
      paper: ["papel"],
      leaf: ["folha"],
      butterfly: ["borboleta", "&", "voa"],
    },
    FONT: 'ui-monospace, "Courier New", Courier, monospace',
  };

  const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const mix = (a, b, q) => [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const COL = {
    paper: [[255, 166, 202], [255, 184, 214], [240, 134, 180]],
    ribbon: [255, 255, 255],
    lilyDark: [226, 24, 112], lilyLight: [255, 110, 175],
    stamen: [255, 190, 120], stamenTip: [255, 150, 40],
    roseIn: [244, 140, 178], roseOut: [255, 218, 232],
    leaf: [[52, 176, 102], [36, 140, 82], [86, 200, 120]],
    wingDeep: [48, 118, 245], wingEdge: [150, 205, 255], body: [215, 235, 255],
  };

  // ---------- geometria ----------
  function build(W, H) {
    const R = mulberry32(20240214);
    const pick = (a) => a[Math.floor(R() * a.length)];
    const B = Math.min(H * 0.24, W * 0.38);          // "raio" do buquê
    const cx = W / 2;
    const yStart = (H - 3.83 * B) / 2;
    const topY = yStart + 0.5 * B;                   // topo das flores
    const cyc = topY + 1.33 * B;                     // centro do bloco de flores
    const tipY = cyc + 2.0 * B;                      // ponta do cone
    const FS = clamp(Math.round(B / 17), 8, 11);     // tamanho da fonte (px)
    const N = W < 500 ? CONFIG.PARTICLES.narrow : W < 900 ? CONFIG.PARTICLES.medium : CONFIG.PARTICLES.wide;

    const parts = [];
    const add = (x, y, words, fs, col, spawn) => {
      parts.push({ tx: x, ty: y, x, y, word: pick(words), fs, c: col, d: spawn[0] + R() * spawn[1], ph: R() * 6.283, init: false, str: null });
    };

    // ponto dentro de uma pétala/folha: base (x,y), ângulo, comprimento
    const petal = (x, y, ang, len, wid) => {
      const s = R();
      const half = wid * Math.pow(Math.sin(Math.PI * clamp(s * 0.96 + 0.02, 0, 1)), 0.7);
      const lat = (R() * 2 - 1) * half;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      return { x: x + ca * s * len - sa * lat, y: y + sa * s * len + ca * lat, s, edge: half ? Math.abs(lat) / half : 0 };
    };

    // 1) cone de papel com fita branca
    const coneH = 1.65 * B;
    const nCone = Math.round(N * 0.25);
    for (let i = 0; i < nCone; i++) {
      const v = Math.sqrt(R());
      const y = tipY - v * coneH;
      const x = cx + (R() * 2 - 1) * v * 0.85 * B;
      let col;
      if (v > 0.58 && v < 0.7) col = COL.ribbon;
      else col = x < cx ? (R() < 0.7 ? COL.paper[2] : COL.paper[0]) : (R() < 0.7 ? COL.paper[0] : COL.paper[1]);
      add(x, y, CONFIG.WORDS.paper, FS, col, CONFIG.SPAWN.cone);
    }

    // 2) folhas
    const leaves = [
      [0, 0.1, 270, 1.15], [-0.2, 0.2, 215, 0.8], [0.2, 0.2, 325, 0.8],
      [-0.55, 0.15, 172, 0.6], [0.55, 0.15, 8, 0.6], [-0.35, 0.3, 140, 0.6], [0.35, 0.3, 40, 0.6],
    ];
    const nLeaf = Math.round(N * 0.12);
    for (let i = 0; i < nLeaf; i++) {
      const l = leaves[i % leaves.length];
      const p = petal(cx + l[0] * B, cyc + l[1] * B, (l[2] * Math.PI) / 180, l[3] * B, 0.27 * l[3] * B);
      const col = p.edge < 0.09 ? COL.leaf[2] : pick(COL.leaf);
      add(p.x, p.y, CONFIG.WORDS.leaf, FS, col, CONFIG.SPAWN.leaves);
    }

    // 3) lírios: [x, y, raio, rotação°]
    const lilies = [[-0.42, -0.3, 0.62, -20], [0.48, -0.2, 0.58, 15], [0.02, -0.78, 0.55, 0]];
    const nLily = Math.round(N * 0.32);
    const wLily = lilies.reduce((s, f) => s + f[2] * f[2], 0);
    lilies.forEach((f) => {
      const n = Math.round((nLily * f[2] * f[2]) / wLily);
      const fx = cx + f[0] * B, fy = cyc + f[1] * B, r = f[2] * B, rot = (f[3] * Math.PI) / 180;
      for (let i = 0; i < n; i++) {
        if (R() < 0.14) { // estames laranja
          const a = rot + (Math.PI / 3) * (Math.floor(R() * 6) + 0.5) + (R() - 0.5) * 0.3;
          const u = R();
          const col = u > 0.82 ? COL.stamenTip : COL.stamen;
          add(fx + Math.cos(a) * u * r * 0.55, fy + Math.sin(a) * u * r * 0.55, CONFIG.WORDS.lily, FS, col, CONFIG.SPAWN.lilies);
          continue;
        }
        const k = Math.floor(R() * 6);
        const len = r * (k % 2 ? 0.82 : 1);
        const p = petal(fx, fy, rot + (Math.PI / 3) * k, len, 0.27 * len);
        let col = mix(COL.lilyDark, COL.lilyLight, clamp(p.s * 0.9 + R() * 0.15, 0, 1));
        if (p.edge < 0.12) col = mix(col, COL.lilyDark, 0.4);
        add(p.x, p.y, CONFIG.WORDS.lily, FS, col, CONFIG.SPAWN.lilies);
      }
    });

    // 4) rosas
    const roses = [[-0.78, 0.12, 0.36], [0.8, 0.18, 0.34], [0, 0, 0.4], [-0.5, -0.72, 0.3], [0.52, -0.68, 0.3]];
    const nRose = Math.round(N * 0.31);
    const wRose = roses.reduce((s, f) => s + f[2] * f[2], 0);
    roses.forEach((f) => {
      const n = Math.round((nRose * f[2] * f[2]) / wRose);
      const fx = cx + f[0] * B, fy = cyc + f[1] * B, r = f[2] * B;
      for (let i = 0; i < n; i++) {
        const rho = Math.sqrt(R());
        const th = rho * 6 * Math.PI + (R() - 0.5) * 1.3;
        const q = clamp(rho * 0.8 + 0.2 * (0.5 + 0.5 * Math.sin(rho * 22)) + (R() - 0.5) * 0.1, 0, 1);
        add(fx + Math.cos(th) * rho * r, fy + Math.sin(th) * rho * r, CONFIG.WORDS.rose, FS, mix(COL.roseIn, COL.roseOut, q), CONFIG.SPAWN.roses);
      }
    });

    // 5) borboleta (coordenadas locais, asa direita; a esquerda é espelho)
    const wing = [];
    const ell = (ox, oy, rx, ry, n) => {
      for (let i = 0; i < n; i++) {
        const a = R() * 6.283, d = Math.sqrt(R());
        const px = ox + Math.cos(a) * d * rx, py = oy + Math.sin(a) * d * ry;
        wing.push({ x: px, y: py, c: mix(COL.wingDeep, COL.wingEdge, clamp(d * d * 0.9 + R() * 0.15, 0, 1)), w: pick(CONFIG.WORDS.butterfly) });
      }
    };
    ell(0.55, -0.3, 0.55, 0.45, 15);
    ell(0.42, 0.42, 0.36, 0.32, 8);
    const body = [];
    for (let i = 0; i < 6; i++) body.push({ y: -0.5 + i * 0.2, w: pick(CONFIG.WORDS.butterfly) });

    return {
      parts, B, cx, topY, tipY, FS, wing, body,
      WS: 0.4 * B,
      ox: cx, oy: topY - 0.2 * B, rx: 0.85 * B, ry: 0.28 * B,
    };
  }

  // posição da borboleta no instante t (voo em senoide e depois órbita no topo)
  const T_FLIGHT = 2.0;
  function bpos(S, W, H, t) {
    let x, y;
    if (t < T_FLIGHT) {
      const u = clamp(t / T_FLIGHT, 0, 1), e = u * u * (3 - 2 * u);
      const sx = -0.1 * W, sy = H * 0.86, ex = S.ox + S.rx, ey = S.oy;
      x = sx + (ex - sx) * e;
      y = sy + (ey - sy) * e + Math.sin(u * Math.PI * 3) * 0.1 * H * (1 - u);
    } else {
      const a = (t - T_FLIGHT) * 1.7;
      x = S.ox + Math.cos(a) * S.rx;
      y = S.oy + Math.sin(2 * a) * S.ry;
    }
    return { x, y: Math.max(y, S.WS * 0.8 + 4) };
  }

  // ---------- animação ----------
  function startAnimation(canvas, onDone) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, S = null, t = reduced ? 10 : 0, last = 0, raf = 0, stopped = false, finished = false, holdTimer = 0;

    function layout() {
      const r = canvas.getBoundingClientRect();
      W = r.width || window.innerWidth; H = r.height || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      S = build(W, H);
      S.parts.forEach((p) => { if (reduced || t > p.d + 1.6) { p.init = true; p.x = p.tx; p.y = p.ty; } });
      if (reduced || stopped) draw(0);
    }

    function draw(dt) {
      ctx.clearRect(0, 0, W, H);
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const k = 1 - Math.pow(1 - CONFIG.LERP, dt * 60);
      const motion = reduced ? 0 : 1;
      const swayK = Math.sin(t * 0.8) * 0.016 * motion;
      let lastFs = 0;
      for (const p of S.parts) {
        if (t < p.d) continue;
        if (!p.init) {
          const b = bpos(S, W, H, p.d);
          p.x = b.x + (Math.random() - 0.5) * 16; p.y = b.y + (Math.random() - 0.5) * 16; p.init = true;
        }
        p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
        const age = t - p.d, q = clamp(age / 0.9, 0, 1);
        let col;
        if (q >= 1) col = p.str || (p.str = rgb(p.c)); else col = rgb(mix([255, 255, 255], p.c, q * q * (3 - 2 * q)));
        ctx.globalAlpha = clamp(age / 0.25, 0, 1);
        ctx.fillStyle = col;
        if (p.fs !== lastFs) { ctx.font = `${p.fs}px ${CONFIG.FONT}`; lastFs = p.fs; }
        const x = p.x + Math.sin(t * 1.3 + p.ph) * 0.8 * motion + swayK * (S.tipY - p.ty);
        const y = p.y + Math.cos(t * 1.1 + p.ph) * 0.8 * motion;
        ctx.fillText(p.word, x, y);
      }
      // borboleta
      const bp = bpos(S, W, H, reduced ? T_FLIGHT : t);
      const sx = reduced ? 1 : 0.2 + 0.8 * Math.abs(Math.sin(t * 9));
      const bob = Math.sin(t * 9) * 0.03 * S.B * motion;
      ctx.globalAlpha = clamp(t / 0.2, 0, 1);
      ctx.font = `${Math.max(6, Math.round(S.FS * 0.7))}px ${CONFIG.FONT}`;
      for (const w of S.wing) {
        ctx.fillStyle = rgb(w.c);
        ctx.fillText(w.w, bp.x + w.x * S.WS * sx, bp.y + w.y * S.WS + bob);
        ctx.fillText(w.w, bp.x - w.x * S.WS * sx, bp.y + w.y * S.WS + bob);
      }
      ctx.fillStyle = rgb(COL.body);
      for (const b of S.body) ctx.fillText(b.w, bp.x, bp.y + b.y * S.WS + bob);
      ctx.globalAlpha = 1;
    }

    function finish() {
      if (finished) return;
      finished = true;
      onDone();
    }

    function frame(now) {
      raf = 0;
      if (stopped) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now; t += dt;
      draw(dt);
      if (t >= CONFIG.TOTAL_TIME) finish();
      raf = requestAnimationFrame(frame);
    }

    function onVisibility() {
      if (stopped || reduced) return;
      if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; }
      else if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }

    layout();
    window.addEventListener("resize", layout);
    document.addEventListener("visibilitychange", onVisibility);
    if (reduced) holdTimer = setTimeout(finish, CONFIG.REDUCED_HOLD_MS);
    else raf = requestAnimationFrame(frame);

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

  function end() {
    if (ended) return;
    ended = true;
    document.body.classList.remove("intro-on"); // mostra a tela 1 por baixo
    if (!intro) return;
    intro.classList.add("leaving");             // fade + deslize
    setTimeout(() => { intro.classList.add("gone"); if (anim) anim.stop(); }, 800);
  }

  if (!intro || !canvas) {
    end();
  } else {
    try {
      anim = startAnimation(canvas, end);
      if (!anim) end();
    } catch (err) {
      console.warn("Abertura desativada:", err);
      end();
    }
    intro.addEventListener("pointerdown", end); // toque/clique em qualquer lugar pula
    document.addEventListener("keydown", (e) => {
      if (!ended && (e.key === "Enter" || e.key === " " || e.key === "Escape")) end();
    });
    setTimeout(end, 9000); // rede de segurança
  }
})();
