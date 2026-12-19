// Chamados: abertura pelo link público (sem login), link do contrato, acompanhamento pelo código, regras da equipe na
// sincronização, prazo de 24 h e e-mails. Sobe servidores de verdade e um servidor de e-mail (SMTP) falso nesta máquina.
import { spawn } from "child_process";
import net from "net";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(AQUI, "..", "server.js");
const ok = [], falha = [];
const confere = (n, c, d) => (c ? ok : falha).push(n + (d !== undefined ? " (" + d + ")" : ""));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- SMTP falso: guarda cada mensagem recebida ----------
const caixa = [];
const smtp = net.createServer((s) => {
  let dados = false, buf = "", msg = { para: [], corpo: "" };
  s.write("220 teste ESMTP\r\n");
  s.on("data", (d) => {
    buf += d.toString("utf8");
    for (;;) {
      if (dados) {
        const i = buf.indexOf("\r\n.\r\n"); if (i < 0) return;
        msg.corpo = buf.slice(0, i); buf = buf.slice(i + 5); dados = false; caixa.push(msg); msg = { para: [], corpo: "" }; s.write("250 ok\r\n"); continue;
      }
      const i = buf.indexOf("\r\n"); if (i < 0) return;
      const linha = buf.slice(0, i); buf = buf.slice(i + 2); const cmd = linha.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") s.write("250-teste\r\n250 8BITMIME\r\n");
      else if (cmd === "MAIL") s.write("250 ok\r\n");
      else if (cmd === "RCPT") { msg.para.push(linha.replace(/^.*<([^>]+)>.*$/, "$1")); s.write("250 ok\r\n"); }
      else if (cmd === "DATA") { dados = true; s.write("354 manda\r\n"); }
      else if (cmd === "QUIT") { s.write("221 tchau\r\n"); s.end(); return; }
      else s.write("250 ok\r\n");
    }
  });
  s.on("error", () => {});
});
await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
const PORTA_SMTP = smtp.address().port;
const assunto = (m) => { const l = (m.corpo.match(/^Subject: (.*(?:\r\n[ \t].*)*)/m) || [])[1] || ""; return decodeMime(l.replace(/\r\n[ \t]/g, " ")); };
function decodeMime(s) { return s.replace(/=\?utf-8\?([QB])\?([^?]*)\?=\s*/gi, (_m, t, x) => t.toUpperCase() === "B" ? Buffer.from(x, "base64").toString("utf8") : Buffer.from(x.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_q, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8")); }
// texto de todas as partes da mensagem (base64 ou quoted-printable), já decodificado
const qp = (c) => Buffer.from(c.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_q, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
const corpoTexto = (m) => m.corpo.split(/\r\n--[^\r\n]+\r\n/).map((parte) => {
  const i = parte.indexOf("\r\n\r\n"); if (i < 0) return ""; const cab = parte.slice(0, i), c = parte.slice(i + 4);
  if (/content-transfer-encoding:\s*base64/i.test(cab)) return Buffer.from(c.replace(/\s+/g, ""), "base64").toString("utf8");
  if (/content-transfer-encoding:\s*quoted-printable/i.test(cab)) return qp(c);
  return c;
}).join("\n");
const esperaEmails = async (n, ms = 5000) => { for (let i = 0; i < ms / 100 && caixa.length < n; i++) await dorme(100); return caixa.length; };
const esperaEmail = async (f, ms = 5000) => { for (let i = 0; i < ms / 100 && !caixa.some(f); i++) await dorme(100); return caixa.find(f); };

function sobe(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lsf-ch-"));
  const porta = 19000 + Math.floor(Math.random() * 900);
  const p = spawn(process.execPath, [SERVER], { env: Object.assign({}, process.env, { DATA_DIR: dir, PORT: String(porta), ADMIN_SENHA_INICIAL: "Inicial123", EXIGIR_2FA_ADMIN: "0", BACKUP_INTERVAL_HORAS: "0", COOKIE_SECURE: "0" }, env), stdio: ["ignore", "pipe", "pipe"] });
  const s = { p, dir, base: "http://127.0.0.1:" + porta, log: "", saiu: null };
  p.stdout.on("data", (d) => (s.log += d)); p.stderr.on("data", (d) => (s.log += d)); p.on("exit", (c) => (s.saiu = c));
  return s;
}
async function espera(s) { for (let i = 0; i < 80; i++) { if (s.saiu !== null) return false; try { const r = await fetch(s.base + "/api/health"); if (r.ok) return true; } catch {} await dorme(100); } return false; }
function cliente(base) {
  let cookie = "";
  const req = async (metodo, url, corpo, extra = {}) => {
    const h = Object.assign({ "Content-Type": "application/json" }, extra.semCsrf ? {} : { "X-LSF": "1" }, cookie && !extra.semCookie ? { Cookie: cookie } : {});
    const r = await fetch(base + url, { method: metodo, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo), redirect: "manual" });
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    let j = null; const t = await r.text(); try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, j, t, h: r.headers };
  };
  return { get: (u, e) => req("GET", u, undefined, e), post: (u, c, e) => req("POST", u, c, e) };
}
const sync = (c, changes, lastSync) => c.post("/api/sync", { deviceId: "t", lastSync: lastSync || null, changes: Object.entries(changes).map(([key, v]) => ({ key, value: JSON.stringify(v), action: "set" })) });
const val = (r, k) => JSON.parse(((r.j.data || {})[k] || { value: "[]" }).value);
const parar = (s) => new Promise((fim) => { if (s.saiu !== null) return fim(); s.p.on("exit", () => fim()); s.p.kill("SIGTERM"); setTimeout(() => { try { s.p.kill("SIGKILL"); } catch {} fim(); }, 4000); });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const tok = (link) => { const u = new URL(link); return { n: u.searchParams.get("n"), t: u.searchParams.get("t") }; };

const A = sobe({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(PORTA_SMTP), SMTP_SECURE: "0", SMTP_SEM_TLS: "1", SMTP_FROM: "LS Fire <chamados@lsfire.test>", CHAMADOS_EMAIL: "servicos@lsfire.test", URL_PUBLICA: "https://lsfire.exemplo.com.br", CHAMADOS_VERIFICAR_MS: "400" });
const B = sobe({}); // sem SMTP
try {
  confere("servidor com e-mail subiu", await espera(A), A.log.slice(-300));
  confere("servidor sem e-mail subiu", await espera(B), B.log.slice(-300));

  // ---------- preparação: admin, equipe, cliente e um contrato ----------
  const adm = cliente(A.base);
  await adm.post("/api/login", { login: "admin", senha: "Inicial123" }); await adm.post("/api/senha", { atual: "Inicial123", nova: "AdminForte99" });
  for (const u of [{ login: "gestor", nome: "Gestora Serviço", pricer: "nenhum", servico: "gestor", email: "gestora@lsfire.test" }, { login: "tecnico", nome: "Técnico Um", pricer: "nenhum", servico: "tecnico", tecnicoId: 1 },
    { login: "cliente", nome: "Cliente Indústria", pricer: "nenhum", servico: "cliente", clienteId: 1 }, { login: "outro", nome: "Outro Cliente", pricer: "nenhum", servico: "cliente", clienteId: 2 }])
    await adm.post("/api/usuarios", Object.assign({ senha: "Senha1234" }, u));
  const entra = async (login) => { const c = cliente(A.base); await c.post("/api/login", { login, senha: "Senha1234" }); await c.post("/api/senha", { atual: "Senha1234", nova: login + "Nova2026" }); return c; };
  const ges = await entra("gestor"), tec = await entra("tecnico"), cli = await entra("cliente"), outro = await entra("outro");
  await sync(adm, { contratos: [{ id: 1, codigo: "200001", cliente: "Indústria Exemplo", endereco: "Rua A, 100", tecnicoId: 1, valorMensal: 4800 }, { id: 2, codigo: "200002", cliente: "Outra Empresa", endereco: "Rua B" }], tecnicos: [{ id: 1, nome: "Técnico Um" }] });

  // ---------- link geral: abre sem login ----------
  const pub = cliente(A.base);
  const pg = await pub.get("/chamado"); confere("página pública /chamado abre sem login", pg.status === 200 && /Abrir chamado/.test(pg.t));
  const pg2 = await pub.get("/chamado/acompanhar?n=1&t=x"); confere("página de acompanhamento abre sem login", pg2.status === 200);
  confere("página pública não manda o endereço para outros sites (Referrer-Policy)", pg.h.get("referrer-policy") === "no-referrer");
  const r1 = await pub.post("/api/publico/chamados", { nome: "Ana Souza", email: "ana@cliente.test", telefone: "47 99999-0000", empresa: "Fábrica X", tipo: "emergencia", critico: true, descricao: "A bomba diesel não parte no teste semanal.", equipamento: "Bomba diesel", fotos: [{ nome: "f.png", tipo: "image/png", dados: PNG }] });
  confere("chamado aberto pelo link geral, sem login", r1.status === 200 && r1.j.numero === "1000", JSON.stringify(r1.j).slice(0, 160));
  confere("link de acompanhamento usa o endereço público configurado", /^https:\/\/lsfire\.exemplo\.com\.br\/chamado\/acompanhar\?n=1000&t=/.test(r1.j.link || ""));
  confere("prazo de resposta = 24 h depois da abertura", Math.abs(Date.parse(r1.j.prazoResposta) - Date.now() - 24 * 3600000) < 120000);
  await esperaEmails(2);
  const eqp = caixa.find((m) => m.para.includes("servicos@lsfire.test")); const sol = caixa.find((m) => m.para.includes("ana@cliente.test"));
  confere("e-mail para a equipe (CHAMADOS_EMAIL) com CRÍTICO no assunto", eqp && /CRÍTICO/.test(assunto(eqp)) && /Chamado 1000/.test(assunto(eqp)), eqp && assunto(eqp));
  confere("e-mail de confirmação para o solicitante, com o link", sol && /recebemos seu chamado/.test(assunto(sol)) && corpoTexto(sol).includes(r1.j.link.slice(0, 60)), sol && assunto(sol));
  confere("resposta diz que o e-mail foi enviado", r1.j.emailEnviado === true);

  // validações e proteções do formulário público
  confere("sem descrição: recusado", (await pub.post("/api/publico/chamados", { nome: "X", email: "x@y.test", empresa: "E", descricao: "curto" })).status === 400);
  confere("sem e-mail nem telefone: recusado", (await pub.post("/api/publico/chamados", { nome: "Xavier", empresa: "E", descricao: "descrição longa o bastante" })).status === 400);
  confere("campo escondido preenchido (robô): recusado", (await pub.post("/api/publico/chamados", { nome: "Robô", email: "r@y.test", empresa: "E", descricao: "descrição longa o bastante", site: "http://spam" })).status === 400);
  confere("arquivo que não é imagem: recusado", (await pub.post("/api/publico/chamados", { nome: "Xavier", email: "x@y.test", empresa: "Empresa", descricao: "descrição longa o bastante", fotos: [{ tipo: "image/png", dados: Buffer.from("<script>alert(1)</script>").toString("base64") }] })).status === 415);
  confere("sem o cabeçalho do app (outro site): recusado", (await pub.post("/api/publico/chamados", { nome: "Xavier", email: "x@y.test", empresa: "E", descricao: "descrição longa o bastante" }, { semCsrf: true })).status === 403);

  // ---------- acompanhamento ----------
  const { n, t } = tok(r1.j.link);
  const ac = await pub.get(`/api/publico/chamados/${n}?t=${encodeURIComponent(t)}`);
  confere("acompanhamento com o código certo", ac.status === 200 && ac.j.chamado.statusNome === "Aberto" && ac.j.chamado.critico === true);
  confere("acompanhamento não mostra contato nem dados internos", !/ana@cliente|99999|_acomp|_base/.test(ac.t));
  confere("código errado: não encontrado", (await pub.get(`/api/publico/chamados/${n}?t=${"x".repeat(32)}`)).status === 404);
  confere("número de outro chamado com este código: não encontrado", (await pub.get(`/api/publico/chamados/1001?t=${encodeURIComponent(t)}`)).status === 404);

  // ---------- equipe vê; fotos protegidas ----------
  let sg = await sync(ges, {}); let ch = val(sg, "chamados");
  const c1 = ch.find((c) => c.numero === "1000");
  confere("gestor recebe o chamado na sincronização", !!c1 && c1.origem === "link" && c1.solicitante.email === "ana@cliente.test");
  confere("código de acompanhamento nunca vai para o aparelho", !JSON.stringify(ch).includes("_acomp") && !JSON.stringify(ch).includes(t));
  const fid = c1.fotos[0].id;
  const fotoGestor = await ges.get("/api/svc/chamados/foto/" + fid);
  confere("foto do chamado abre para a equipe", fotoGestor.status === 200 && /image\/png/.test(fotoGestor.h.get("content-type") || ""), fotoGestor.status);
  confere("foto sem login: recusada", (await pub.get("/api/svc/chamados/foto/" + fid)).status === 401);
  confere("foto de chamado sem contrato: cliente logado não vê", (await cli.get("/api/svc/chamados/foto/" + fid)).status === 404);
  const notif = val(sg, "notificacoes").find((x) => x.tipo === "chamado_novo" && x.chamadoNumero === "1000");
  confere("aviso dentro do app para a equipe (chamado_novo)", !!notif && notif.critico === true);

  // ---------- link do contrato ----------
  confere("técnico não cria link de contrato", (await tec.post("/api/svc/chamados/link", { contratoId: 1 })).status === 403);
  const lk = await ges.post("/api/svc/chamados/link", { contratoId: 1 });
  confere("gestor cria o link do contrato", lk.status === 200 && /\/chamado\?c=/.test(lk.j.link || ""), lk.t.slice(0, 100));
  const cTok = new URL(lk.j.link).searchParams.get("c");
  const dc = await pub.get("/api/publico/chamados/contrato?c=" + encodeURIComponent(cTok));
  confere("link do contrato mostra só cliente e endereço (sem valores)", dc.status === 200 && dc.j.cliente === "Indústria Exemplo" && !/4800|valor/i.test(dc.t));
  confere("mesmo link ao pedir de novo", (await ges.post("/api/svc/chamados/link", { contratoId: 1 })).j.link === lk.j.link);
  const r2 = await pub.post("/api/publico/chamados", { c: cTok, nome: "Eng. Bia", telefone: "47 98888-1111", tipo: "corretiva", descricao: "Vazamento na gaxeta da bomba principal." });
  confere("chamado pelo link do contrato", r2.status === 200 && r2.j.numero === "1001");
  sg = await sync(ges, {}); ch = val(sg, "chamados"); const c2 = ch.find((c) => c.numero === "1001");
  confere("chamado do link do contrato chega com o contrato e o técnico dele", c2 && c2.contratoId === 1 && c2.tecnicoId === 1 && c2.cliente === "Indústria Exemplo");
  confere("link de contrato inventado: recusado", (await pub.post("/api/publico/chamados", { c: "a".repeat(24), nome: "Eng. Bia", telefone: "47 98888-1111", descricao: "Vazamento na gaxeta da bomba." })).status === 404);

  // ---------- cliente logado: só o do contrato dele, sem anotações internas ----------
  const cc = val(await sync(cli, {}), "chamados");
  confere("cliente logado vê só os chamados do contrato dele", cc.length === 1 && cc[0].numero === "1001", cc.map((c) => c.numero).join(","));
  confere("outro cliente não vê", val(await sync(outro, {}), "chamados").length === 0);

  // ---------- equipe responde (sincronização): servidor carimba, protege e avisa ----------
  caixa.length = 0;
  const agoraIso = new Date().toISOString();
  const mexido = ch.map((c) => c.numero !== "1000" ? c : Object.assign({}, c, {
    status: "triagem", numero: "999999", descricao: "trocado", origem: "interno", criadoEm: "2020-01-01T00:00:00Z", prazoResposta: "2099-01-01T00:00:00Z", respondidoEm: null, fotos: [],
    historico: c.historico.concat([{ id: "h1", em: "2020-01-01T00:00:00Z", tipo: "status", status: "triagem", texto: "Recebemos, vamos ligar hoje.", publico: true, autor: "cliente", por: "Falso" }, { id: "h2", tipo: "mensagem", texto: "Anotação interna: cliente com histórico de atraso", publico: false }]),
  }));
  sg = await sync(ges, { chamados: mexido }); ch = val(sg, "chamados"); const c1b = ch.find((c) => c.id === c1.id);
  confere("status mudou para Em análise", c1b.status === "triagem");
  confere("número, texto, origem, abertura, prazo e fotos não mudam pelo aparelho", c1b.numero === "1000" && c1b.descricao === c1.descricao && c1b.origem === "link" && c1b.criadoEm === c1.criadoEm && c1b.prazoResposta === c1.prazoResposta && c1b.fotos.length === 1);
  confere("respondido carimbado pelo servidor (agora)", c1b.respondidoEm && c1b.respondidoEm >= agoraIso.slice(0, 16));
  const h1 = c1b.historico.find((h) => h.id === "h1");
  confere("histórico novo assinado por quem está logado, com a hora do servidor", h1 && h1.autor === "lsf" && h1.por === "Gestora Serviço" && h1.em >= agoraIso.slice(0, 16));
  const semAbertura = ch.map((c) => c.id !== c1.id ? c : Object.assign({}, c1b, { historico: c1b.historico.filter((h) => h.id !== "abertura") }));
  ch = val(await sync(ges, { chamados: semAbertura }), "chamados");
  confere("histórico não perde registro (apagar pelo aparelho não vale)", ch.find((c) => c.id === c1.id).historico.some((h) => h.id === "abertura"));
  const atual = await esperaEmail((m) => m.para.includes("ana@cliente.test"));
  confere("solicitante recebe e-mail da mudança, com a mensagem pública", atual && /Em análise/.test(assunto(atual)) && /vamos ligar hoje/.test(corpoTexto(atual)), atual && assunto(atual));
  confere("anotação interna não vai no e-mail", atual && !/histórico de atraso/.test(corpoTexto(atual)));
  confere("link do e-mail continua o mesmo do primeiro", atual && corpoTexto(atual).includes(t));
  const ac2 = await pub.get(`/api/publico/chamados/${n}?t=${encodeURIComponent(t)}`);
  confere("acompanhamento mostra a resposta pública, não a interna", /vamos ligar hoje/.test(ac2.t) && !/histórico de atraso/.test(ac2.t) && ac2.j.chamado.statusNome === "Em análise");
  // cliente logado não vê anotação interna
  const ch1001 = val(await sync(ges, {}), "chamados").find((c) => c.numero === "1001");
  await sync(ges, { chamados: val(await sync(ges, {}), "chamados").map((c) => c.numero !== "1001" ? c : Object.assign({}, c, { historico: c.historico.concat([{ id: "int1", tipo: "mensagem", texto: "nota só da equipe", publico: false }]) })) });
  const cc2 = val(await sync(cli, {}), "chamados")[0];
  confere("cliente logado não recebe anotação interna", ch1001 && cc2 && !JSON.stringify(cc2).includes("nota só da equipe") && cc2.historico.length >= 1);

  // ---------- mensagem do cliente pelo link ----------
  caixa.length = 0;
  const msg = await pub.post(`/api/publico/chamados/${n}/mensagem`, { t, texto: "Podem vir amanhã às 8h?" });
  confere("cliente manda mensagem pelo link", msg.status === 200 && /amanhã às 8h/.test(msg.t));
  confere("mensagem com código errado: recusada", (await pub.post(`/api/publico/chamados/${n}/mensagem`, { t: "y".repeat(32), texto: "oi" })).status === 404);
  await esperaEmail((m) => /Nova mensagem do cliente/.test(assunto(m)));
  confere("equipe recebe e-mail com a mensagem do cliente", caixa.some((m) => m.para.includes("servicos@lsfire.test") && /Nova mensagem do cliente/.test(assunto(m))));
  confere("aviso no app da mensagem do cliente", val(await sync(ges, {}), "notificacoes").some((x) => x.tipo === "chamado_mensagem" && x.chamadoNumero === "1000"));

  // ---------- equipe abre chamado pelo app (técnico) ----------
  caixa.length = 0;
  const ontem = new Date(Date.now() - 26 * 3600000).toISOString();
  const lt = val(await sync(tec, {}), "chamados");
  const novo = { id: "chT1", numero: "77", origem: "link", status: "aberto", tipo: "garantia", critico: false, contratoId: 2, cliente: "Outra Empresa", descricao: "Painel com alarme de falha de fase.", solicitante: { nome: "Carlos", email: "carlos@outra.test" }, criadoEm: ontem, prazoResposta: "2099-01-01T00:00:00Z", respondidoEm: "2020-01-01T00:00:00Z", historico: [], _acomp: "injetado" };
  const st = await sync(tec, { chamados: lt.concat([novo]) });
  const cT = val(st, "chamados").find((c) => c.id === "chT1");
  confere("técnico abre chamado pelo app: servidor numera", cT && cT.numero === "1002", cT && cT.numero);
  confere("chamado da equipe: origem interno, prazo pela abertura, sem 'respondido' inventado", cT && cT.origem === "interno" && Date.parse(cT.prazoResposta) - Date.parse(ontem) === 24 * 3600000 && cT.respondidoEm === null);
  const conf = await esperaEmail((m) => m.para.includes("carlos@outra.test"));
  confere("solicitante do chamado da equipe recebe o link", conf && /chamado aberto/.test(assunto(conf)) && !corpoTexto(conf).includes("injetado"), conf && assunto(conf));
  confere("cliente logado não abre chamado pela sincronização", !val(await sync(cli, { chamados: [{ id: "chC", tipo: "duvida", descricao: "teste de gravação do cliente" }] }), "chamados").some((c) => c.id === "chC"));

  // ---------- prazo de 24 h vencido: aviso e e-mail (uma vez só) ----------
  for (let i = 0; i < 40; i++) { if (caixa.some((m) => /PRAZO DE RESPOSTA VENCIDO/.test(assunto(m)))) break; await dorme(150); }
  const pz = caixa.filter((m) => /PRAZO DE RESPOSTA VENCIDO/.test(assunto(m)));
  confere("prazo vencido: e-mail para a equipe", pz.length === 1 && /Chamado 1002/.test(assunto(pz[0])), pz.map(assunto).join(" | "));
  await dorme(1200);
  confere("aviso de prazo só uma vez", caixa.filter((m) => /PRAZO DE RESPOSTA VENCIDO/.test(assunto(m))).length === 1);
  const sg2 = await sync(ges, {});
  confere("aviso de prazo no app (chamado_atrasado)", val(sg2, "notificacoes").some((x) => x.tipo === "chamado_atrasado" && x.chamadoNumero === "1002"));
  confere("chamado já respondido não gera aviso de prazo", !val(sg2, "notificacoes").some((x) => x.tipo === "chamado_atrasado" && x.chamadoNumero === "1000"));

  // ---------- resumo do painel e configuração ----------
  const rs = await ges.get("/api/svc/resumo");
  confere("resumo do painel conta chamados abertos e atrasados", rs.j.chamados === 3 && rs.j.chamadosAtrasados === 1, JSON.stringify(rs.j));
  const cf = await ges.get("/api/svc/chamados/config");
  confere("configuração: e-mail ligado e link geral", cf.j.email === true && cf.j.linkGeral === "https://lsfire.exemplo.com.br/chamado");
  confere("configuração sem login: recusada", (await pub.get("/api/svc/chamados/config")).status === 401);

  // ---------- link novo invalida o anterior ----------
  const lk2 = await ges.post("/api/svc/chamados/link", { contratoId: 1, novo: true });
  confere("gerar link novo troca o código", lk2.j.link !== lk.j.link);
  confere("link antigo do contrato para de funcionar", (await pub.get("/api/publico/chamados/contrato?c=" + encodeURIComponent(cTok))).status === 404);

  // ---------- backup leva as fotos e os links ----------
  const bk = await adm.post("/api/backup", {});
  const pastaBk = path.join(A.dir, "backups", bk.j.pasta || "x");
  confere("backup leva as fotos dos chamados e os links", fs.existsSync(path.join(pastaBk, "chamados-fotos", fid)) && fs.existsSync(path.join(pastaBk, "chamados-links.json")));
  const dadosDisco = fs.readFileSync(path.join(A.dir, "emails.jsonl"), "utf8");
  confere("registro de e-mails no servidor (emails.jsonl)", /"enviado":true/.test(dadosDisco));

  // ---------- servidor sem SMTP ----------
  const pb = cliente(B.base);
  const rb = await pb.post("/api/publico/chamados", { nome: "Sem Email", email: "s@e.test", empresa: "Empresa", descricao: "Teste sem servidor de e-mail configurado." });
  confere("sem SMTP o chamado abre e a tela mostra o link", rb.status === 200 && rb.j.emailEnviado === false && /\/chamado\/acompanhar\?n=1000/.test(rb.j.link));
  await dorme(300);
  confere("sem SMTP: tentativa registrada como não enviada", /SMTP não configurado/.test(fs.readFileSync(path.join(B.dir, "emails.jsonl"), "utf8")));
  // limite por IP: 5 aberturas a cada 15 min
  let ult = 0; for (let i = 0; i < 6; i++) ult = (await pb.post("/api/publico/chamados", { nome: "Rajada", email: "r@e.test", empresa: "Empresa", descricao: "Teste do limite de aberturas por IP." })).status;
  confere("limite de aberturas pelo mesmo IP (429)", ult === 429, ult);
} catch (e) {
  falha.push("erro no teste: " + (e && e.stack || e));
} finally {
  if (falha.length) try { console.log(fs.readFileSync(path.join(A.dir, "emails.jsonl"), "utf8")); } catch {}
  await parar(A); await parar(B); smtp.close();
}
for (const x of ok) console.log("  ok  " + x);
for (const x of falha) console.log("  FALHA  " + x);
console.log(`\nChamados: ${ok.length} ok, ${falha.length} falha(s)`);
process.exit(falha.length ? 1 : 0);
