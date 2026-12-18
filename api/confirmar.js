// Função serverless (Vercel): redireciona para o WhatsApp SEM o número aparecer no site.
// O número fica só na variável de ambiente WHATSAPP_NUMBER, configurada no painel da Vercel
// (somente dígitos com DDI+DDD, ex.: 5548999999999). Nunca coloque o número no código.
//
// Uso: /api/confirmar?msg=<mensagem codificada>  ->  302 para https://wa.me/<número>?text=<mensagem>

const MAX_MSG = 1200; // limite de tamanho da mensagem

module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.statusCode = 405;
    return res.end("Método não permitido");
  }

  const numero = String(process.env.WHATSAPP_NUMBER || "").replace(/\D/g, "");
  if (numero.length < 10 || numero.length > 15) {
    res.statusCode = 500;
    return res.end("WHATSAPP_NUMBER não configurado no servidor.");
  }

  let msg = req.query && req.query.msg;
  if (Array.isArray(msg)) msg = msg[0];
  msg = typeof msg === "string" ? msg.slice(0, MAX_MSG) : "";

  // o destino é sempre wa.me com o número do servidor: não existe redirecionamento aberto
  res.statusCode = 302;
  res.setHeader("Location", `https://wa.me/${numero}${msg ? "?text=" + encodeURIComponent(msg) : ""}`);
  res.end();
};
