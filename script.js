(() => {
  // ====== CONFIGURE AQUI ======
  // O número do WhatsApp NÃO fica no site: está na variável de ambiente WHATSAPP_NUMBER da Vercel (api/confirmar.js).
  // ============================

  const MAX_ATTEMPTS = 15;
  const GIVE_UP_MSG = "Eu tentei até o fim. Obrigado por ser esse alguém tão especial.";
  const $ = (id) => document.getElementById(id);
  const yes = $("yes"), no = $("no"), question = $("question");

  let attempts = 0;
  let surrendered = false;
  let data = null;

  // Corações decorativos
  const deco = document.querySelector(".deco");
  ["💗","💖","💕","💘","💞"].forEach((h) => {
    for (let k = 0; k < 3; k++) {
      const s = document.createElement("span");
      s.textContent = h;
      s.style.left = Math.random() * 95 + "%";
      s.style.top = Math.random() * 90 + "%";
      s.style.fontSize = 18 + Math.random() * 28 + "px";
      s.style.animationDelay = (-Math.random() * 7) + "s";
      deco.appendChild(s);
    }
  });

  // Personalização por URL
  const nome = (new URLSearchParams(location.search).get("nome") || "").trim().slice(0, 40);
  if (nome) question.textContent = `Oi, ${nome}! Você gostaria de sair comigo?`;

  // Troca de telas
  function show(id) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === id));
  }

  // Texto do botão Não
  function noLabel(n) {
    if (n >= MAX_ATTEMPTS) return "Desisto, é sim";
    if (n <= 2) return "Não";
    if (n <= 5) return "Tem certeza?";
    if (n <= 8) return "Pensa bem...";
    if (n <= 11) return "Última chance!";
    if (n <= 13) return "Tô ficando sem fôlego";
    return "Quase desistindo...";
  }

  function overlaps(a, b, pad) {
    return a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
  }

  // Muda o Não de lugar (só é chamado depois de um clique/toque)
  function moveNo() {
    const m = 8;
    if (!no.classList.contains("fled")) {
      const r = no.getBoundingClientRect();
      no.style.transition = "none";
      no.style.left = r.left + "px";
      no.style.top = r.top + "px";
      no.classList.add("fled");
      void no.offsetWidth;
      no.style.transition = "";
    }
    const w = no.offsetWidth, h = no.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    // O Sim cresce com transição; usa o tamanho final (o centro não muda ao escalar)
    const yr = yes.getBoundingClientRect();
    const sc = Math.min(1.6, 1 + 0.04 * attempts);
    const yw = yes.offsetWidth * sc, yh = yes.offsetHeight * sc;
    const cx = yr.left + yr.width / 2, cy = yr.top + yr.height / 2;
    const yesFinal = { left: cx - yw / 2, right: cx + yw / 2, top: cy - yh / 2, bottom: cy + yh / 2 };
    const avoid = [yesFinal, question.getBoundingClientRect()];
    const cur = no.getBoundingClientRect();
    const maxX = Math.max(m, vw - w - m), maxY = Math.max(m, vh - h - m);
    let best = null;
    for (let i = 0; i < 80; i++) {
      const x = m + Math.random() * (maxX - m);
      const y = m + Math.random() * (maxY - m);
      const box = { left: x, top: y, right: x + w, bottom: y + h };
      if (avoid.some((a) => overlaps(box, a, 14))) continue;
      best = { x, y };
      if (Math.hypot(x - cur.left, y - cur.top) > 100) break;
    }
    if (!best) best = { x: m, y: maxY };
    no.style.left = best.x + "px";
    no.style.top = best.y + "px";
  }

  // Cada clique/toque no Não = 1 tentativa
  no.addEventListener("click", () => {
    if (surrendered) return accept();
    attempts++;
    yes.style.transform = `scale(${Math.min(1.6, 1 + 0.04 * attempts).toFixed(3)})`;
    no.textContent = noLabel(attempts);
    if (attempts >= MAX_ATTEMPTS) {
      surrendered = true; // se rende no lugar, sem fugir
      showGiveUp();
      return;
    }
    moveNo();
  });

  // Mensagem do último "Não": aparece na tela da pergunta (fora do caminho dos botões) e some ao aceitar
  const giveUp = $("giveUp");
  function yesFinalRect() {
    const r = yes.getBoundingClientRect(), sc = Math.min(1.6, 1 + 0.04 * attempts);
    const w = yes.offsetWidth * sc, h = yes.offsetHeight * sc, cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
  }
  function placeGiveUp() {
    const vw = document.documentElement.clientWidth, vh = window.innerHeight, m = 12;
    const w = giveUp.offsetWidth, h = giveUp.offsetHeight, left = (vw - w) / 2;
    const avoid = [yesFinalRect(), no.getBoundingClientRect(), question.getBoundingClientRect()];
    let top = vh - h - m; // padrão: embaixo; sobe até achar um espaço livre
    for (let y = vh - h - m; y >= m; y -= 8) {
      const box = { left, top: y, right: left + w, bottom: y + h };
      if (!avoid.some((a) => overlaps(box, a, 8))) { top = y; break; }
    }
    giveUp.style.top = top + "px";
  }
  function showGiveUp() {
    giveUp.textContent = GIVE_UP_MSG;
    placeGiveUp();
    void giveUp.offsetWidth;
    giveUp.classList.add("show");
  }
  window.addEventListener("resize", () => { if (giveUp.classList.contains("show")) placeGiveUp(); });

  window.addEventListener("resize", () => {
    if (!no.classList.contains("fled")) return;
    const x = Math.min(parseFloat(no.style.left), Math.max(8, document.documentElement.clientWidth - no.offsetWidth - 8));
    const y = Math.min(parseFloat(no.style.top), Math.max(8, window.innerHeight - no.offsetHeight - 8));
    no.style.left = x + "px"; no.style.top = y + "px";
  });

  yes.addEventListener("click", accept);

  function confetti() {
    const items = ["💖","💗","💕","✨","🎉","💘"];
    for (let i = 0; i < 24; i++) { // menos confete: os fogos já fazem a festa
      const c = document.createElement("span");
      c.className = "confetti";
      c.textContent = items[i % items.length];
      c.style.left = Math.random() * 100 + "vw";
      c.style.fontSize = 18 + Math.random() * 22 + "px";
      c.style.setProperty("--dx", (Math.random() * 200 - 100) + "px");
      c.style.setProperty("--rot", (Math.random() * 720 - 360) + "deg");
      c.style.animationDuration = 1.8 + Math.random() * 1.8 + "s";
      c.style.animationDelay = Math.random() * .4 + "s";
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 4500);
    }
  }

  function customMessage(n) {
    if (n === 0) return "Direto no sim? Meu dia acabou de ficar muito melhor.";
    if (n <= 3) return "Foi rápido, hein? Gostei. Prometo fazer valer a pena.";
    if (n <= 6) return "Você tentou fugir um pouquinho, mas eu torci tanto que deu certo.";
    if (n <= 10) return "Quase achei que você não queria... quase. Sabia que no fim ia dar sim.";
    if (n < MAX_ATTEMPTS) return "Depois de tanta fuga, você ganhou o título de pessoa mais teimosa que eu conheço. E, sinceramente? Adorei.";
    return "O botão desistiu antes de você. Isso conta como um sim com estilo.";
  }

  function accept() {
    giveUp.classList.remove("show"); // a mensagem do último "Não" não repete no formulário
    confetti();
    try { if (window.Fogos) window.Fogos.iniciar(); } catch (err) { console.warn("Fogos desativados:", err); }
    $("customMsg").textContent = customMessage(attempts);
    no.style.visibility = "hidden";
    setTimeout(() => show("s2"), 700);
  }

  // Formulário
  const dateInput = $("date");
  const pad = (n) => String(n).padStart(2, "0");
  const t = new Date();
  dateInput.min = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;

  function formatDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      .format(new Date(y, m - 1, d));
  }

  $("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const place = $("place").value.trim();
    const date = dateInput.value;
    $("placeErr").textContent = place ? "" : "Falta só me dizer pra onde a gente vai 🙂";
    $("dateErr").textContent = date ? "" : "E o dia? Preciso me preparar psicologicamente";
    if (!place) return $("place").focus();
    if (!date) return dateInput.focus();
    if (date < dateInput.min) {
      $("dateErr").textContent = "Esse dia já passou, escolhe outro 🙂";
      return dateInput.focus();
    }
    data = {
      place, dateText: formatDate(date), time: $("time").value,
    };
    renderSummary();
    show("s3");
  });

  function renderSummary() {
    const d = data;
    const lines = [`📍 Local: ${d.place}`, `📅 Data: ${d.dateText}`];
    if (d.time) lines.push(`🕐 Horário: ${d.time}`);
    const ul = $("summary");
    ul.innerHTML = "";
    lines.forEach((l) => { const li = document.createElement("li"); li.textContent = l; ul.appendChild(li); });

    const text = [
      "Oi, Gabriel! Aceitei seu convite 💌",
      `📍 Local: ${d.place}`,
      `📅 Data: ${d.dateText}`,
      `🕐 Horário: ${d.time || "a gente combina"}`,
    ].join("\n");
    $("waBtn").href = `/api/confirmar?msg=${encodeURIComponent(text)}`; // o servidor redireciona para o wa.me
  }
})();
