(() => {
  // ====== CONFIGURE AQUI ======
  // O número do WhatsApp NÃO fica no site: está na variável de ambiente WHATSAPP_NUMBER da Vercel (api/confirmar.js).
  // ============================

  const MAX_ATTEMPTS = 30;
  const $ = (id) => document.getElementById(id);
  const yes = $("yes"), no = $("no"), question = $("question");

  let attempts = 0;
  let surrendered = false;
  let selectedPickup = null;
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
    if (n <= 9) return "Pensa bem...";
    if (n <= 14) return "Última chance!";
    if (n <= 19) return "Tô ficando sem fôlego";
    if (n <= 24) return "Você é persistente, hein";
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
      return;
    }
    moveNo();
  });

  window.addEventListener("resize", () => {
    if (!no.classList.contains("fled")) return;
    const x = Math.min(parseFloat(no.style.left), Math.max(8, document.documentElement.clientWidth - no.offsetWidth - 8));
    const y = Math.min(parseFloat(no.style.top), Math.max(8, window.innerHeight - no.offsetHeight - 8));
    no.style.left = x + "px"; no.style.top = y + "px";
  });

  yes.addEventListener("click", accept);

  function confetti() {
    const items = ["💖","💗","💕","✨","🎉","💘"];
    for (let i = 0; i < 60; i++) {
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
    if (n <= 5) return "Foi rápido, hein? Gostei. Prometo fazer valer a pena.";
    if (n <= 10) return "Você tentou fugir um pouquinho, mas eu torci tanto que deu certo.";
    if (n <= 20) return "Quase achei que você não queria... quase. Sabia que no fim ia dar sim.";
    if (n < MAX_ATTEMPTS) return "Depois de tanta fuga, você ganhou o título de pessoa mais teimosa que eu conheço. E, sinceramente? Adorei.";
    return "O botão desistiu antes de você. Isso conta como um sim com estilo.";
  }

  function accept() {
    confetti();
    $("customMsg").textContent = customMessage(attempts);
    no.style.visibility = "hidden";
    setTimeout(() => show("s2"), 700);
  }

  // Formulário
  const dateInput = $("date");
  const pad = (n) => String(n).padStart(2, "0");
  const t = new Date();
  dateInput.min = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;

  document.querySelectorAll(".opt").forEach((b) => {
    b.addEventListener("click", () => {
      selectedPickup = selectedPickup === b.dataset.v ? null : b.dataset.v;
      document.querySelectorAll(".opt").forEach((o) => o.setAttribute("aria-pressed", String(o.dataset.v === selectedPickup)));
      $("pickupWrap").hidden = selectedPickup !== "sim";
    });
  });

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
      pickup: selectedPickup === "sim", hood: $("hood").value.trim(),
    };
    renderSummary();
    show("s3");
  });

  function renderSummary() {
    const d = data;
    const lines = [`📍 Local: ${d.place}`, `📅 Data: ${d.dateText}`];
    if (d.time) lines.push(`🕐 Horário: ${d.time}`);
    lines.push(d.pickup
      ? `🚗 Busca: Te busco em casa${d.hood ? " (" + d.hood + ")" : ""}`
      : "🚗 Busca: A gente se encontra lá");
    const ul = $("summary");
    ul.innerHTML = "";
    lines.forEach((l) => { const li = document.createElement("li"); li.textContent = l; ul.appendChild(li); });

    const text = [
      "Oi, Gabriel! Aceitei seu convite 💌",
      `📍 Local: ${d.place}`,
      `📅 Data: ${d.dateText}`,
      `🕐 Horário: ${d.time || "a gente combina"}`,
      `🚗 Busca: ${d.pickup ? "sim, me busca em casa" + (d.hood ? ` (bairro: ${d.hood})` : "") : "não precisa, te encontro lá"}`,
    ].join("\n");
    $("waBtn").href = `/api/confirmar?msg=${encodeURIComponent(text)}`; // o servidor redireciona para o wa.me
  }
})();
