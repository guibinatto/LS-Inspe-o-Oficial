// Chamados de serviço: abertura pelo link público (sem login), acompanhamento pelo código que vai no e-mail,
// prazo de resposta e avisos (dentro do app e por e-mail).
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { lerJson, gravadorJson } from "./arquivo.js";
import { STATUS_CHAMADO, TIPOS_CHAMADO, PRAZO_RESPOSTA_H, chamadoParaEnvio } from "./acesso.js";
import { emailValido, listaEmails } from "./email.js";

export const NOME_STATUS = { aberto: "Aberto", triagem: "Em análise", agendado: "Visita agendada", em_atendimento: "Em atendimento", resolvido: "Resolvido", fechado: "Fechado", cancelado: "Cancelado" };
export const NOME_TIPO = { emergencia: "Emergência", corretiva: "Manutenção corretiva", garantia: "Garantia", orcamento: "Pedido de orçamento", duvida: "Dúvida técnica" };
const FOTO_TIPOS = { "image/jpeg": [0xff, 0xd8, 0xff], "image/png": [0x89, 0x50, 0x4e, 0x47], "image/webp": [0x52, 0x49, 0x46, 0x46] };
const MAX_FOTOS = 4, MAX_FOTO_BYTES = 5 * 1024 * 1024;
const txt = (v, n) => String(v == null ? "" : v).replace(/\u0000/g, "").trim().slice(0, n);
const iguais = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const token = (n = 18) => crypto.randomBytes(n).toString("base64url");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dataBR = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { timeZone: process.env.TZ_CHAMADOS || "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }); } catch { return String(iso || ""); } };

export function criarChamados({ dataDir, lista, guardaLista, store, proximoNumero, usuarios, email, urlPublica }) {
  const FOTO_DIR = path.join(dataDir, "chamados-fotos"); fs.mkdirSync(FOTO_DIR, { recursive: true });
  const LINKS_FILE = path.join(dataDir, "chamados-links.json");
  const links = lerJson(LINKS_FILE, {}); // { contratoId: token } — o link de cada contrato (só o servidor guarda)
  const gravaLinks = gravadorJson(LINKS_FILE, () => links, 50);
  const meta = () => (store._meta.chamados = store._meta.chamados || {});

  // ---------- endereço público ----------
  const base = (req) => {
    const u = String(urlPublica || "").trim().replace(/\/+$/, "");
    if (/^https?:\/\/[^\s/]+/.test(u)) return u;
    return req ? req.protocol + "://" + req.get("host") : "";
  };
  const linkAcompanhar = (b, numero, t) => `${b}/chamado/acompanhar?n=${encodeURIComponent(numero)}&t=${encodeURIComponent(t)}`;

  // ---------- link do contrato ----------
  function linkDoContrato(contratoId, { novo = false } = {}) {
    const k = String(contratoId);
    if (novo || !links[k]) { links[k] = token(); gravaLinks(); }
    return links[k];
  }
  function contratoDoLink(t) {
    if (typeof t !== "string" || t.length < 16 || t.length > 64) return null;
    const k = Object.keys(links).find((id) => iguais(links[id], t)); if (k == null) return null;
    return lista("contratos").find((c) => String(c.id) === k) || null;
  }

  // ---------- equipe que recebe os avisos ----------
  function emailsEquipe() {
    const fixos = listaEmails(process.env.CHAMADOS_EMAIL);
    if (fixos.length) return fixos;
    return [...new Set(usuarios.lista().filter((u) => u.ativo !== false && emailValido(u.email) && (u.pricer === "admin" || ["gestor", "coordenador"].includes(u.servico))).map((u) => u.email.trim().toLowerCase()))];
  }
  function avisoNoApp(tipo, c, extra = {}) {
    const arr = lista("notificacoes"); const agora = new Date().toISOString();
    const n = { id: "ch-" + Date.now() + "-" + crypto.randomBytes(3).toString("hex"), tipo, chamadoId: c.id, chamadoNumero: c.numero, cliente: c.cliente || (c.solicitante || {}).nome || "", critico: !!c.critico, criadoEm: agora, lidaPor: [], ...extra };
    arr.push(n); guardaLista("notificacoes", arr.slice(-1000), agora); (store._meta.notificacoes = store._meta.notificacoes || {})[n.id] = { cri: agora, upd: agora };
  }

  // ---------- e-mails ----------
  const rodape = "\n\n—\nLS Fire · A força da água é a nossa força\nEste e-mail foi enviado pelo sistema de chamados. Responda pelo link de acompanhamento.";
  function emailSolicitante(c, assunto, corpo, link) {
    const para = (c.solicitante || {}).email; if (!emailValido(para)) return Promise.resolve({ enviado: false, motivo: "sem e-mail do solicitante" });
    const texto = corpo + (link ? `\n\nAcompanhe o chamado: ${link}` : "") + rodape;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222"><p style="font-size:16px;font-weight:bold;color:#FF6600">LS Fire — Chamado ${esc(c.numero)}</p>${corpo.split("\n").map((l) => `<p style="margin:4px 0">${esc(l)}</p>`).join("")}${link ? `<p style="margin:16px 0"><a href="${esc(link)}" style="background:#FF6600;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Acompanhar o chamado</a></p>` : ""}<p style="color:#777;font-size:12px">LS Fire · A força da água é a nossa força</p></div>`;
    return email.enviar({ para, assunto: `[LS Fire] Chamado ${c.numero}: ${assunto}`, texto, html });
  }
  function emailEquipe(c, assunto, corpo, b) {
    const linkApp = b ? `${b}/servico/#chamados` : "";
    const resumo = [`Cliente: ${c.cliente || "—"}`, `Tipo: ${NOME_TIPO[c.tipo] || c.tipo}${c.critico ? " · SISTEMA DE INCÊNDIO FORA DE OPERAÇÃO" : ""}`, `Solicitante: ${(c.solicitante || {}).nome || "—"} ${(c.solicitante || {}).telefone || ""} ${(c.solicitante || {}).email || ""}`.trim(),
      `Aberto em: ${dataBR(c.criadoEm)} · responder até ${dataBR(c.prazoResposta)}`, "", c.descricao || ""].join("\n");
    const texto = corpo + "\n\n" + resumo + (linkApp ? `\n\nAbrir no app: ${linkApp}` : "") + rodape;
    return email.enviar({ para: emailsEquipe(), assunto: `[Chamado ${c.numero}]${c.critico ? " CRÍTICO" : ""} ${assunto} — ${c.cliente || (c.solicitante || {}).nome || ""}`.slice(0, 200), texto, responderPara: (c.solicitante || {}).email });
  }

  // ---------- abertura pelo link público ----------
  function lerFotos(fotos) {
    const out = [];
    for (const f of (Array.isArray(fotos) ? fotos : []).slice(0, MAX_FOTOS)) {
      if (!f || typeof f.dados !== "string") continue;
      const tipo = String(f.tipo || "").toLowerCase(); const magia = FOTO_TIPOS[tipo]; if (!magia) throw Object.assign(new Error("Foto em formato não aceito (use JPG, PNG ou WEBP)."), { status: 415 });
      const buf = Buffer.from(f.dados.replace(/^data:[^,]*,/, ""), "base64");
      if (!buf.length || buf.length > MAX_FOTO_BYTES) throw Object.assign(new Error("Cada foto pode ter até 5 MB."), { status: 413 });
      if (!magia.every((b, i) => buf[i] === b)) throw Object.assign(new Error("Arquivo de foto inválido."), { status: 415 });
      out.push({ buf, tipo, nome: txt(f.nome, 120).replace(/[^\w.\- ]+/g, "_") });
    }
    return out;
  }
  function abrirPublico(d, req) {
    const agora = new Date().toISOString();
    if (txt(d.site, 10)) throw Object.assign(new Error("Não foi possível abrir o chamado."), { status: 400 }); // campo escondido: robô
    const ct = d.c ? contratoDoLink(String(d.c)) : null;
    if (d.c && !ct) throw Object.assign(new Error("Link do contrato inválido ou trocado. Peça um novo link à LS Fire ou use o link geral."), { status: 404 });
    const sol = { nome: txt(d.nome, 120), email: txt(d.email, 120).toLowerCase(), telefone: txt(d.telefone, 40) };
    const descricao = txt(d.descricao, 4000);
    if (sol.nome.length < 2) throw Object.assign(new Error("Informe seu nome."), { status: 400 });
    if (!emailValido(sol.email) && sol.telefone.replace(/\D/g, "").length < 8) throw Object.assign(new Error("Informe um e-mail ou telefone para retorno."), { status: 400 });
    if (sol.email && !emailValido(sol.email)) throw Object.assign(new Error("E-mail inválido."), { status: 400 });
    if (descricao.length < 10) throw Object.assign(new Error("Descreva o problema (pelo menos 10 letras)."), { status: 400 });
    const cliente = ct ? String(ct.cliente || "") : txt(d.empresa, 160);
    if (!ct && cliente.length < 2) throw Object.assign(new Error("Informe a empresa ou o local."), { status: 400 });
    const fotos = lerFotos(d.fotos);
    const salvas = fotos.map((f) => { const id = crypto.randomBytes(16).toString("hex"); fs.writeFileSync(path.join(FOTO_DIR, id), f.buf, { mode: 0o600 }); return { id, nome: f.nome, tipo: f.tipo, tam: f.buf.length }; });
    const numero = proximoNumero("chamado"); const t = token(24);
    const c = { id: "ch" + Date.now() + crypto.randomBytes(3).toString("hex"), numero, origem: "link", status: "aberto", tipo: TIPOS_CHAMADO.includes(d.tipo) ? d.tipo : "corretiva", critico: !!d.critico,
      contratoId: ct ? ct.id : null, cliente, endereco: ct ? String(ct.endereco || "") : txt(d.endereco, 300), equipamento: txt(d.equipamento, 300), solicitante: sol, descricao,
      fotos: salvas.map(({ id, nome, tipo }) => ({ id, nome, tipo })), tecnicoId: ct ? ct.tecnicoId ?? null : null, visitaId: null,
      criadoEm: agora, criadoPor: sol.nome, prazoResposta: new Date(Date.parse(agora) + PRAZO_RESPOSTA_H * 3600000).toISOString(), respondidoEm: null, alertaPrazoEm: null, atualizadoEm: agora,
      historico: [{ id: "abertura", em: agora, tipo: "abertura", texto: "Chamado aberto pelo link" + (ct ? " do contrato " + (ct.codigo || "") : ""), publico: true, autor: "cliente", por: sol.nome }],
      _acomp: t, _base: base(req) };
    for (const f of salvas) fs.writeFileSync(path.join(FOTO_DIR, f.id + ".json"), JSON.stringify({ tipo: f.tipo, tam: f.tam, chamadoId: c.id }), { mode: 0o600 });
    const arr = lista("chamados"); arr.push(c); guardaLista("chamados", arr, agora); meta()[String(c.id)] = { cri: agora, upd: agora };
    const link = linkAcompanhar(c._base, numero, t);
    avisoNoApp("chamado_novo", c);
    emailEquipe(c, "Novo chamado", `Novo chamado aberto pelo link${c.critico ? " — o cliente informou que o sistema de incêndio está FORA DE OPERAÇÃO" : ""}.`, c._base);
    const conf = emailSolicitante(c, "recebemos seu chamado", `Olá, ${sol.nome}.\nRecebemos seu chamado ${numero} (${NOME_TIPO[c.tipo]}). A equipe da LS Fire responde em até ${PRAZO_RESPOSTA_H} horas.`, link);
    return { c, link, conf };
  }

  // ---------- acompanhamento público ----------
  function porCodigo(numero, t) {
    if (typeof t !== "string" || t.length < 20 || t.length > 64) return null;
    const c = lista("chamados").find((x) => String(x.numero) === String(numero));
    return c && c._acomp && iguais(c._acomp, t) ? c : null;
  }
  function vistaPublica(c) {
    const v = c.visitaId != null ? lista("visitas").find((x) => String(x.id) === String(c.visitaId)) : null;
    return { numero: c.numero, status: c.status, statusNome: NOME_STATUS[c.status] || c.status, tipo: c.tipo, tipoNome: NOME_TIPO[c.tipo] || c.tipo, critico: !!c.critico, cliente: c.cliente, equipamento: c.equipamento,
      criadoEm: c.criadoEm, prazoResposta: c.prazoResposta, respondidoEm: c.respondidoEm, visitaData: v && v.data ? v.data : null, descricao: c.descricao, fotos: (c.fotos || []).length,
      historico: (c.historico || []).filter((h) => h && h.publico).map((h) => ({ em: h.em, tipo: h.tipo, status: h.status ? NOME_STATUS[h.status] || h.status : null, texto: h.texto, autor: h.autor === "cliente" ? "Você" : "LS Fire" })) };
  }
  function mensagemPublica(c, texto) {
    const t = txt(texto, 2000); if (t.length < 2) throw Object.assign(new Error("Escreva a mensagem."), { status: 400 });
    if (["fechado", "cancelado"].includes(c.status)) throw Object.assign(new Error("Este chamado já foi encerrado. Abra um novo, se precisar."), { status: 409 });
    const arr = lista("chamados"); const i = arr.findIndex((x) => x.id === c.id); if (i < 0) return;
    const agora = new Date().toISOString();
    const hist = (arr[i].historico || []).filter((h) => h && h.autor === "cliente" && Date.parse(h.em) > Date.now() - 3600000);
    if (hist.length >= 10) throw Object.assign(new Error("Muitas mensagens em pouco tempo. Tente mais tarde."), { status: 429 });
    arr[i] = Object.assign({}, arr[i], { historico: (arr[i].historico || []).concat([{ id: "cli-" + Date.now(), em: agora, tipo: "mensagem", texto: t, publico: true, autor: "cliente", por: (c.solicitante || {}).nome || "Solicitante" }]), atualizadoEm: agora });
    guardaLista("chamados", arr, agora); meta()[String(c.id)] = Object.assign({}, meta()[String(c.id)], { upd: agora });
    avisoNoApp("chamado_mensagem", arr[i]);
    emailEquipe(arr[i], "Nova mensagem do cliente", `Mensagem de ${(c.solicitante || {}).nome || "solicitante"}:\n\n${t}`, c._base);
    return vistaPublica(arr[i]);
  }

  // ---------- depois de cada sincronização: avisos do que a equipe mudou ----------
  // antes/depois = listas de chamados; manda ao solicitante mudança de status e mensagens públicas da equipe
  function aposSincronizar(antes, depois, req) {
    const velho = new Map(antes.map((c) => [String(c.id), c])); let mudou = false;
    const arr = depois;
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i]; const a = velho.get(String(c.id));
      const b = c._base || base(req);
      if (!a) { // criado agora pela equipe
        const t = c._acomp || token(24); arr[i] = Object.assign({}, c, { _acomp: t, _base: b }); mudou = true;
        avisoNoApp("chamado_novo", arr[i]);
        if ((c.solicitante || {}).email) emailSolicitante(arr[i], "chamado aberto", `Olá, ${(c.solicitante || {}).nome || ""}.\nA equipe da LS Fire abriu o chamado ${c.numero} (${NOME_TIPO[c.tipo]}) para você.`, linkAcompanhar(b, c.numero, t));
        continue;
      }
      if (a === c) continue;
      const novos = (c.historico || []).slice((a.historico || []).length).filter((h) => h && h.publico && h.autor === "lsf");
      if (!novos.length) continue;
      // o código de acompanhamento é sempre o mesmo: o link do primeiro e-mail continua valendo
      let t = c._acomp; if (!t) { t = token(24); arr[i] = Object.assign({}, c, { _acomp: t, _base: b }); mudou = true; }
      const linhas = novos.map((h) => h.tipo === "status" ? `Situação: ${NOME_STATUS[h.status] || h.status}${h.texto ? " — " + h.texto : ""}` : `Mensagem da LS Fire: ${h.texto}`);
      emailSolicitante(arr[i], novos.some((h) => h.tipo === "status") ? (NOME_STATUS[c.status] || c.status) : "nova mensagem", `Olá, ${(c.solicitante || {}).nome || ""}.\nSeu chamado ${c.numero} foi atualizado:\n\n${linhas.join("\n")}`, linkAcompanhar(b, c.numero, t));
    }
    return mudou;
  }

  // ---------- prazo de resposta ----------
  function verificarPrazos(agoraMs = Date.now()) {
    const arr = lista("chamados"); const agora = new Date(agoraMs).toISOString(); let n = 0;
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      if (c.status !== "aberto" || c.respondidoEm || c.alertaPrazoEm || !(Date.parse(c.prazoResposta) < agoraMs)) continue;
      arr[i] = Object.assign({}, c, { alertaPrazoEm: agora }); n++;
      avisoNoApp("chamado_atrasado", arr[i]);
      emailEquipe(arr[i], "PRAZO DE RESPOSTA VENCIDO", `O chamado ${c.numero} passou de ${PRAZO_RESPOSTA_H} horas sem resposta.`, c._base);
    }
    if (n) { guardaLista("chamados", arr, agora); for (const c of arr) if (c.alertaPrazoEm === agora) meta()[String(c.id)] = Object.assign({}, meta()[String(c.id)], { upd: agora }); }
    return n;
  }

  // ---------- fotos ----------
  function foto(id) {
    if (!/^[a-f0-9]{32}$/.test(String(id))) return null;
    const m = lerJson(path.join(FOTO_DIR, id + ".json"), null); if (!m) return null;
    return { arquivo: path.join(FOTO_DIR, id), tipo: m.tipo, chamadoId: m.chamadoId };
  }

  return { abrirPublico, porCodigo, vistaPublica, mensagemPublica, aposSincronizar, verificarPrazos, linkDoContrato, contratoDoLink, foto, base, emailsEquipe, FOTO_DIR, LINKS_FILE, gravarJa: () => gravaLinks.agora(), paraEnvio: chamadoParaEnvio, STATUS_CHAMADO };
}
