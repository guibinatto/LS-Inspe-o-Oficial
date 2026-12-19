// ============================================================================
//  LS Fire — servidor único: LS Pricer + módulo de Serviço de campo
//  - Login próprio (sem conta no claude.ai) e permissões aplicadas aqui no servidor
//  - "/"          → LS Pricer (só para quem tem acesso ao Pricer; os demais vão para o serviço)
//  - "/servico/"  → módulo de serviço (PWA: instala no celular e funciona offline)
//  - "/login"     → tela de entrada
//  - /api/db/*    → banco do Pricer (mesmo formato do banco do claude.ai)
//  - /api/sync    → sincronização do módulo de serviço, filtrada pelo perfil
//  Banco em arquivos JSON na pasta ./data (sem módulos nativos).
// ============================================================================
import express from "express";
import crypto from "crypto";
import fs from "fs";
import zlib from "zlib";
import path from "path";
import { fileURLToPath } from "url";
import { lerJson, gravadorJson, gravarPendentes } from "./lib/arquivo.js";
import { criarUsuarios, erro } from "./lib/usuarios.js";
import { criarBanco } from "./lib/banco.js";
import { criarEmail } from "./lib/email.js";
import { criarChamados } from "./lib/chamados.js";
import { criarRegistro, NOME_EVENTO } from "./lib/registro.js";
import qrcode from "qrcode-generator";
import { NIVEL_PRICER, NOME_PRICER, PERFIS_SERVICO, CHAVES_SERVICO, nivelPricer, perfilServico, podeServico, podeLerPricer, podeGravarPricer,
  visivel, paraEnvio, juntar } from "./lib/acesso.js";

// arquivo de dados corrompido (lib/arquivo.js): mensagem clara e saída, sem pilha de chamadas
process.on("uncaughtException", (e) => { if (e && e.code === "LSF_CORROMPIDO") { console.error("\n  ERRO: " + e.message + "\n"); process.exit(2); } console.error(e); process.exit(1); });
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
// Por padrão só atende a própria máquina (o Caddy do INSTALACAO-TI.md repassa para 127.0.0.1). Proxy em outra máquina: HOST=0.0.0.0.
const HOST = String(process.env.HOST || "127.0.0.1").trim();
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "data");
const PUBLIC_DIR = path.join(__dirname, "public");
const PRICER_HTML = path.join(__dirname, "app", "pricer.html");
// Token para exportar/backup por script: só no cabeçalho X-Admin-Token. O valor de exemplo e tokens curtos ficam desligados.
const TOKEN_CRU = String(process.env.ADMIN_TOKEN || "").trim();
const TOKEN_FRACO = !!TOKEN_CRU && (TOKEN_CRU.length < 32 || /troque|exemplo|change|token/i.test(TOKEN_CRU));
const ADMIN_TOKEN = TOKEN_FRACO ? "" : TOKEN_CRU;
const BACKUP_INTERVAL_HORAS = Number(process.env.BACKUP_INTERVAL_HORAS ?? 6);
const BACKUP_MANTER = Number(process.env.BACKUP_MANTER || 30);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 600);
const COOKIE = "lsf_sess";
const COOKIE_SECURE = process.env.COOKIE_SECURE === "0" ? false : process.env.COOKIE_SECURE === "1" ? true : null; // null = segue o protocolo
const SESSAO_DIAS = Number(process.env.SESSAO_DIAS || 30);

fs.mkdirSync(DATA_DIR, { recursive: true });
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const ASSET_DIR = path.join(DATA_DIR, "assets");
fs.mkdirSync(BACKUP_DIR, { recursive: true }); fs.mkdirSync(ASSET_DIR, { recursive: true });

const usuarios = criarUsuarios(DATA_DIR, { sessaoDias: SESSAO_DIAS, sessaoMaxDias: Number(process.env.SESSAO_MAX_DIAS || 90) });
setInterval(() => usuarios.limparSessoes(), 6 * 3600 * 1000).unref();
const banco = criarBanco(DATA_DIR);
const registro = criarRegistro(DATA_DIR);
// administrador entra sempre com as duas etapas (EXIGIR_2FA_ADMIN=0 desliga a exigência; só para teste ou emergência)
const EXIGIR_2FA_ADMIN = process.env.EXIGIR_2FA_ADMIN !== "0";
const precisaConfigurar2fa = (u) => !!(u && EXIGIR_2FA_ADMIN && u.pricer === "admin" && !(u.dois && u.dois.ativo));

// ---- dados do módulo de serviço: uma lista por chave + carimbo de cada registro (criado/alterado no servidor) ----
const STORE_FILE = path.join(DATA_DIR, "store.json");
const store = lerJson(STORE_FILE, {});           // { chave: { value: "<json da lista>", updatedAt } , _meta: { chave: { id: {cri, upd} } } }
store._meta = store._meta || {};
const gravaStore = gravadorJson(STORE_FILE, () => store, 150);
const lista = (k) => { try { const v = store[k] ? JSON.parse(store[k].value) : []; return Array.isArray(v) ? v : []; } catch { return []; } };
const guardaLista = (k, arr, agora) => { store[k] = { value: JSON.stringify(arr), updatedAt: agora }; gravaStore(); };

// ---- numeração do serviço (atendimento 700000…, contrato 200000…) ----
const SEQ_FILE = path.join(DATA_DIR, "seq_counters.json");
const seqCounters = Object.assign({ atendimento: 699999, contrato: 199999, chamado: 999 }, lerJson(SEQ_FILE, {}));
for (const [k, ini] of [["atendimento", 699999], ["contrato", 199999], ["chamado", 999]]) if (!Number.isSafeInteger(seqCounters[k]) || seqCounters[k] < ini) seqCounters[k] = ini; // conserta contador envenenado
const gravaSeq = gravadorJson(SEQ_FILE, () => seqCounters, 10);
// o maior número já usado só conta se for um inteiro dentro da faixa daquela numeração (um aparelho não consegue
// mandar referencia: 1e300 e travar a numeração de todos)
const FAIXA = { atendimento: [700000, 1699999], contrato: [200000, 1199999] };
const maiorNum = (arr, campos, [min, max]) => arr.reduce((m, it) => Math.max(m, ...campos.map((c) => { const n = Number(it && it[c]); return Number.isSafeInteger(n) && n >= min && n <= max ? n : 0; })), 0);
function realinharContadores() {
  const at = Math.max(seqCounters.atendimento, maiorNum(lista("visitas"), ["referencia", "codigoAtendimento"], FAIXA.atendimento), maiorNum(lista("relatorios"), ["referencia", "codigoAtendimento", "numero", "codigo"], FAIXA.atendimento));
  const ct = Math.max(seqCounters.contrato, maiorNum(lista("contratos"), ["codigo"], FAIXA.contrato));
  if (at !== seqCounters.atendimento || ct !== seqCounters.contrato) { seqCounters.atendimento = at; seqCounters.contrato = ct; gravaSeq(); }
}
realinharContadores();
const proximoNumero = (tipo) => { seqCounters[tipo] += 1; gravaSeq(); return String(seqCounters[tipo]); };

// ---- chamados (link público sem login) e e-mail ----
const email = criarEmail(DATA_DIR);
const chamados = criarChamados({ dataDir: DATA_DIR, lista, guardaLista, store, proximoNumero, usuarios, email, urlPublica: process.env.URL_PUBLICA });

// ---- arquivos anexados pelo Pricer (equivalente ao "assets" do claude.ai) ----
const TIPOS_OK = /^(image\/(png|jpe?g|gif|webp|svg\+xml)|application\/pdf|text\/(plain|csv|markdown)|application\/json|application\/vnd\.openxmlformats-officedocument\.[a-z.]+|application\/vnd\.ms-excel|application\/xml|text\/xml|application\/octet-stream)$/;

// ---- backup: copia todos os arquivos de dados para data/backups/<data>/ e guarda os N mais recentes ----
function fazerBackup(motivo = "agendado") {
  try {
    usuarios.gravarJa(); banco.gravarJa(); gravaStore.agora(); gravaSeq.agora(); chamados.gravarJa();
    const carimbo = new Date().toISOString().replace(/[:.]/g, "-");
    const dest = path.join(BACKUP_DIR, "backup-" + carimbo); fs.mkdirSync(dest, { recursive: true });
    for (const f of ["store.json", "pricer-db.json", "usuarios.json", "seq_counters.json", "auditoria-arquivo.jsonl", "chamados-links.json", "emails.jsonl", "acessos.jsonl"]) { const o = path.join(DATA_DIR, f); if (fs.existsSync(o)) fs.copyFileSync(o, path.join(dest, f)); }
    // anexos: só os que ainda não estão no backup anterior (são imutáveis; cada backup fica completo com links físicos quando dá)
    const destA = path.join(dest, "assets"); fs.mkdirSync(destA, { recursive: true });
    const anterior = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith("backup-") && f !== path.basename(dest)).sort().pop();
    for (const f of fs.readdirSync(ASSET_DIR)) {
      const o = path.join(ASSET_DIR, f), d = path.join(destA, f), prev = anterior ? path.join(BACKUP_DIR, anterior, "assets", f) : null;
      try { if (prev && fs.existsSync(prev)) fs.linkSync(prev, d); else fs.copyFileSync(o, d); } catch { try { fs.copyFileSync(o, d); } catch {} }
    }
    // fotos dos chamados (também imutáveis)
    const destF = path.join(dest, "chamados-fotos"); fs.mkdirSync(destF, { recursive: true });
    for (const f of fs.readdirSync(chamados.FOTO_DIR)) {
      const o = path.join(chamados.FOTO_DIR, f), d = path.join(destF, f), prev = anterior ? path.join(BACKUP_DIR, anterior, "chamados-fotos", f) : null;
      try { if (prev && fs.existsSync(prev)) fs.linkSync(prev, d); else fs.copyFileSync(o, d); } catch { try { fs.copyFileSync(o, d); } catch {} }
    }
    // só roda a rotação se a cópia nova abre (um banco estragado não empurra para fora as cópias boas)
    for (const f of ["store.json", "pricer-db.json", "usuarios.json"]) { const c = path.join(dest, f); if (fs.existsSync(c)) JSON.parse(fs.readFileSync(c, "utf-8")); }
    const pastas = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith("backup-")).sort();
    // guarda os BACKUP_MANTER mais recentes e, além deles, o último de cada dia dos 14 dias anteriores
    const recentes = new Set(pastas.slice(-BACKUP_MANTER)); const porDia = new Map();
    for (const f of pastas) porDia.set(f.slice(7, 17), f);
    const diarios = new Set([...porDia.values()].slice(-14));
    for (const f of pastas) if (!recentes.has(f) && !diarios.has(f)) fs.rmSync(path.join(BACKUP_DIR, f), { recursive: true, force: true });
    console.log(`  [backup ${motivo}] ${path.basename(dest)}`); return dest;
  } catch (e) { console.error("  [backup] falhou:", e.message); return null; }
}
if (BACKUP_INTERVAL_HORAS > 0) { setTimeout(() => fazerBackup("inicial"), 10000).unref(); setInterval(() => fazerBackup("agendado"), BACKUP_INTERVAL_HORAS * 3600 * 1000).unref(); }

// ---- app ----
const app = express();
app.disable("x-powered-by");
// Endereço de quem chama: só se confia no X-Forwarded-For quando quem repassa é o proxy desta mesma máquina (o Caddy do
// INSTALACAO-TI.md). Exposto direto, o cabeçalho é ignorado e o limite por IP não pode ser burlado. Proxy em outra máquina:
// TRUST_PROXY=<ip do proxy>. TRUST_PROXY=0 desliga.
const TP = String(process.env.TRUST_PROXY ?? "").trim();
app.set("trust proxy", TP === "0" ? false : TP ? TP.split(",").map((x) => x.trim()) : "loopback");
// ---- política de conteúdo (CSP): o navegador só roda o código do próprio app ----
// Cada página diz de onde pode vir script, estilo, imagem e conexão. Os scripts que ficam dentro da página entram pela
// impressão digital (SHA-256) de cada um, calculada aqui: um script injetado por um dado malicioso não tem a impressão
// certa e não roda. As bibliotecas que o Pricer baixa sob demanda (PDF, Excel, leitura de imagem) vêm de dois CDNs
// conhecidos; a consulta de CNPJ vai a dois serviços públicos. Violações são avisadas em /api/csp (data/csp.jsonl).
const CDNS = "https://cdnjs.cloudflare.com https://cdn.jsdelivr.net";
function hashesScripts(html) {
  const out = new Set();
  for (const m of html.matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)) out.add("'sha256-" + crypto.createHash("sha256").update(m[1], "utf8").digest("base64") + "'");
  return [...out];
}
function csp(tipo, hashes = []) {
  const base = ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'", "report-uri /api/csp"];
  if (tipo === "pricer") return base.concat([`script-src 'self' ${hashes.join(" ")} ${CDNS} 'wasm-unsafe-eval'`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
    `connect-src 'self' https://brasilapi.com.br https://publica.cnpj.ws ${CDNS} data: blob:`, `worker-src 'self' blob: ${CDNS}`, "frame-src 'self' blob: data:", "manifest-src 'self'"]).join("; ");
  if (tipo === "servico") return base.concat(["script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "frame-src 'self' blob: data:"]).join("; ");
  return base.concat([`script-src 'self' ${hashes.join(" ")}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'"]).join("; ");
}
// páginas pequenas (login, chamado): lidas uma vez e servidas com a CSP certa (relidas se o arquivo mudar)
const cachePag = new Map();
function paginaComCsp(arq) {
  const st = fs.statSync(arq); let c = cachePag.get(arq);
  if (!c || c.mtime !== st.mtimeMs) { const html = fs.readFileSync(arq, "utf-8"); c = { mtime: st.mtimeMs, html, csp: csp("pagina", hashesScripts(html)) }; cachePag.set(arq, c); }
  return c;
}
function enviaPagina(res, arq) { const c = paginaComCsp(arq); res.setHeader("Content-Security-Policy", c.csp); res.type("html").send(c.html); }
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN"); // o Pricer mostra o serviço numa moldura do mesmo endereço; outros sites não
  // respostas da API (JSON) nunca rodam nada, mesmo se abertas direto no navegador
  if (req.path.startsWith("/api/")) res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=(self), payment=()");
  if (req.secure) res.setHeader("Strict-Transport-Security", "max-age=15552000");
  next();
});

// limite de requisições por IP (proteção básica; não substitui o do proxy)
const baldes = new Map();
function limite(max) {
  return (req, res, next) => {
    const ip = req.ip || "?"; const agora = Date.now(); const k = ip + "|" + max;
    let b = baldes.get(k); if (!b || agora - b.ini > 60000) { b = { ini: agora, n: 0 }; baldes.set(k, b); }
    if (++b.n > max) return res.status(429).json({ error: "Muitas requisições. Tente de novo em instantes." });
    next();
  };
}
setInterval(() => { const a = Date.now(); for (const [k, b] of baldes) if (a - b.ini > 300000) baldes.delete(k); }, 300000).unref();
// janela mais longa (link público de chamados): no máximo `max` em `ms` por IP, e um teto geral para todos os IPs juntos.
// Com `soSucesso`, só conta o pedido que deu certo (quem erra o formulário algumas vezes não fica bloqueado).
const janelas = new Map();
function limiteJanela(nome, max, ms, maxGeral, soSucesso = false) {
  return (req, res, next) => {
    const agora = Date.now(); const chaves = [[nome + "|" + (req.ip || "?"), max], [nome + "|*", maxGeral]];
    for (const [k, m] of chaves) {
      const l = (janelas.get(k) || []).filter((t) => agora - t < ms); janelas.set(k, l);
      if (l.length >= m) return res.status(429).json({ error: "Muitos pedidos seguidos. Tente de novo mais tarde ou ligue para a LS Fire." });
    }
    const conta = () => { for (const [k] of chaves) janelas.get(k).push(agora); };
    if (soSucesso) res.on("finish", () => { if (res.statusCode < 400) conta(); }); else conta();
    next();
  };
}
setInterval(() => { const a = Date.now(); for (const [k, l] of janelas) if (!l.length || a - l[l.length - 1] > 86400000) janelas.delete(k); }, 3600000).unref();

// sessão pelo cookie
function lerCookie(req, nome) { const c = req.headers.cookie || ""; for (const p of c.split(";")) { const [k, ...v] = p.trim().split("="); if (k === nome) { try { return decodeURIComponent(v.join("=")); } catch { return ""; } } } return ""; }
app.use((req, _res, next) => { req.token = lerCookie(req, COOKIE); req.user = usuarios.sessao(req.token); next(); });
// senha provisória (primeiro acesso ou redefinida pelo administrador): só deixa trocar a senha, ver quem é e sair
const LIVRE_TROCA = new Set(["/api/me", "/api/senha", "/api/logout", "/api/login", "/api/login/2fa", "/api/health", "/api/csp", "/login", "/login.html", "/favicon.ico", "/chamado", "/chamado/acompanhar"]);
// administrador ainda sem as duas etapas: só configura (depois de trocar a senha provisória), vê quem é e sai
const LIVRE_2FA = new Set(["/api/2fa", "/api/2fa/iniciar", "/api/2fa/ativar"]);
app.use((req, res, next) => {
  if (req.path.startsWith("/api/publico/")) return next();
  const estatico = /\.(css|js|png|ico|webmanifest)$/.test(req.path) && !req.path.startsWith("/_blob");
  if (!req.user || LIVRE_TROCA.has(req.path) || estatico) return next();
  if (req.user.trocarSenha) {
    if (req.path.startsWith("/api/") || req.path.startsWith("/_blob")) return res.status(403).json({ error: "Troque a senha provisória antes de continuar.", trocarSenha: true });
    return res.redirect(302, "/login?troca=1");
  }
  if (precisaConfigurar2fa(req.user) && !LIVRE_2FA.has(req.path)) {
    if (req.path.startsWith("/api/") || req.path.startsWith("/_blob")) return res.status(403).json({ error: "Ative a verificação em duas etapas antes de continuar (obrigatória para administrador).", configurar2fa: true });
    return res.redirect(302, "/login?duasetapas=1");
  }
  next();
});
const seguro = (req) => (COOKIE_SECURE === null ? req.secure : COOKIE_SECURE);
function poeCookie(req, res, token) { res.setHeader("Set-Cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSAO_DIAS * 86400}${seguro(req) ? "; Secure" : ""}`); }
function tiraCookie(req, res) { res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro(req) ? "; Secure" : ""}`); }

// proteção contra requisição forjada (CSRF): toda gravação na API precisa do cabeçalho X-LSF (outro site não consegue mandar)
// aviso de violação da CSP: o navegador manda sozinho, sem o cabeçalho do app; só grava (com limite), não muda nada
const ARQ_CSP = path.join(DATA_DIR, "csp.jsonl"); let cspHoje = { dia: "", n: 0 };
app.post("/api/csp", limite(30), express.json({ limit: "16kb", type: ["application/csp-report", "application/json", "application/reports+json"] }), (req, res) => {
  const dia = new Date().toISOString().slice(0, 10); if (cspHoje.dia !== dia) cspHoje = { dia, n: 0 };
  if (++cspHoje.n <= 500) {
    const r = (req.body && (req.body["csp-report"] || (Array.isArray(req.body) ? (req.body[0] || {}).body : req.body))) || {};
    const t = (v) => String(v == null ? "" : v).slice(0, 300);
    const lin = { em: new Date().toISOString(), pagina: t(r["document-uri"] || r.documentURL), bloqueado: t(r["blocked-uri"] || r.blockedURL), regra: t(r["violated-directive"] || r.effectiveDirective), trecho: t(r["script-sample"] || r.sample), ip: req.ip };
    try { fs.appendFileSync(ARQ_CSP, JSON.stringify(lin) + "\n", { mode: 0o600 }); } catch { /* sem disco */ }
    if (cspHoje.n <= 20) console.warn("  [csp] bloqueado:", lin.bloqueado, "em", lin.pagina, "(" + lin.regra + ")");
  }
  res.status(204).end();
});
app.use("/api", (req, res, next) => { if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-lsf"] !== "1") return res.status(403).json({ error: "Requisição sem o cabeçalho do app." }); next(); });
app.use("/api", limite(RATE_LIMIT_MAX));

const exige = (teste, msg) => (req, res, next) => { if (!req.user) return res.status(401).json({ error: "Entre com seu login." }); if (!teste(req.user)) return res.status(403).json({ error: msg || "Sem permissão." }); next(); };
const exigeLogin = exige(() => true);
const exigePricer = (n) => exige((u) => nivelPricer(u) >= n, "Seu usuário não tem acesso a esta parte do Pricer.");
const exigeAdmin0 = exige((u) => u.pricer === "admin", "Só o administrador.");
// quem não é administrador e tenta uma rota de administrador fica no registro de acessos
const exigeAdmin = (req, res, next) => { if (req.user && req.user.pricer !== "admin") registro.registrar("acesso_negado", { login: req.user.login, userId: req.user.id, detalhe: req.method + " " + req.path }, req); exigeAdmin0(req, res, next); };
const exigeServico = exige((u) => !!perfilServico(u), "Seu usuário não tem acesso ao módulo de serviço.");
const trata = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : "Erro no servidor." }); if (!e.status) console.error(e); } };
const json = express.json({ limit: "40mb" });

const meDe = (u) => ({ id: u.id, login: u.login, nome: u.nome, email: u.email || "", pricer: u.pricer, servico: perfilServico(u) || "nenhum", tecnicoId: u.tecnicoId ?? null, clienteId: u.clienteId ?? null,
  trocarSenha: !!u.trocarSenha, nivelPricer: nivelPricer(u), permissoesServico: PERFIS_SERVICO[perfilServico(u)] || null,
  doisFatores: !!(u.dois && u.dois.ativo), configurar2fa: precisaConfigurar2fa(u), doisObrigatorio: EXIGIR_2FA_ADMIN && u.pricer === "admin" });

// ---------------- autenticação ----------------
app.get("/api/health", (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
const loginTxt = (v) => String(v || "").trim().toLowerCase().slice(0, 60);
app.post("/api/login", limite(20), express.json({ limit: "10kb" }), trata(async (req, res) => {
  const { login, senha } = req.body || {}; let r;
  try { r = await usuarios.entrar(login, senha, req.ip); }
  catch (e) {
    if (e.status === 429) registro.registrar("login_bloqueado", { login: loginTxt(login) }, req);
    else if (e.status === 401) registro.registrar(e.motivo === "inativo" ? "login_inativo" : "login_falhou", { login: loginTxt(login), detalhe: e.bloqueou ? "atingiu o limite: login travado por 15 minutos" : undefined }, req);
    throw e;
  }
  if (r.precisa2fa) { registro.registrar("2fa_pedido", { login: r.usuario.login, userId: r.usuario.id }, req); return res.json({ ok: true, precisa2fa: true, desafio: r.desafio }); }
  poeCookie(req, res, r.token); registro.registrar("login_ok", { login: r.usuario.login, userId: r.usuario.id }, req);
  res.json({ ok: true, me: meDe(usuarios.porId(r.usuario.id)) });
}));
app.post("/api/login/2fa", limite(20), express.json({ limit: "10kb" }), trata(async (req, res) => {
  const { desafio, codigo } = req.body || {}; let r;
  try { r = await usuarios.confirmarCodigo(desafio, codigo, req.ip); }
  catch (e) { if (e.usuario || e.bloqueou) registro.registrar(e.status === 429 ? "login_bloqueado" : "2fa_falhou", { login: e.usuario && e.usuario.login, userId: e.usuario && e.usuario.id, detalhe: e.bloqueou ? "atingiu o limite: login travado por 15 minutos" : undefined }, req); throw e; }
  poeCookie(req, res, r.token);
  registro.registrar(r.recuperacao ? "2fa_recuperacao" : "2fa_ok", { login: r.usuario.login, userId: r.usuario.id, detalhe: r.recuperacao ? "restam " + r.restantes + " código(s) de recuperação" : undefined }, req);
  res.json({ ok: true, me: meDe(usuarios.porId(r.usuario.id)), recuperacao: r.recuperacao, restantes: r.restantes });
}));
app.post("/api/logout", (req, res) => { if (req.user) registro.registrar("logout", { login: req.user.login, userId: req.user.id }, req); usuarios.sair(req.token); tiraCookie(req, res); res.json({ ok: true }); });
app.get("/api/me", exigeLogin, (req, res) => res.json(meDe(req.user)));
app.post("/api/senha", exigeLogin, express.json({ limit: "10kb" }), trata(async (req, res) => {
  try { await usuarios.trocarSenha(req.user.id, (req.body || {}).atual, (req.body || {}).nova, req.token); }
  catch (e) { if (e.status === 400 && /atual incorreta/.test(e.message) || e.status === 429) registro.registrar("senha_troca_falhou", { login: req.user.login, userId: req.user.id }, req); throw e; }
  registro.registrar("senha_trocada", { login: req.user.login, userId: req.user.id }, req); res.json({ ok: true });
}));
// ---------------- verificação em duas etapas (código do aplicativo autenticador) ----------------
app.get("/api/2fa", exigeLogin, (req, res) => res.json(Object.assign(usuarios.estadoDois(req.user.id), { obrigatorio: EXIGIR_2FA_ADMIN && req.user.pricer === "admin" })));
app.post("/api/2fa/iniciar", exigeLogin, (req, res) => {
  try {
    const r = usuarios.iniciarDois(req.user.id);
    const q = qrcode(0, "M"); q.addData(r.uri); q.make();
    res.setHeader("Cache-Control", "no-store");
    res.json({ segredo: r.segredo.replace(/(.{4})/g, "$1 ").trim(), uri: r.uri, qr: q.createSvgTag({ cellSize: 4, margin: 3, scalable: true }) });
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : "Erro no servidor." }); }
});
app.post("/api/2fa/ativar", exigeLogin, limite(20), express.json({ limit: "2kb" }), trata(async (req, res) => {
  const r = usuarios.ativarDois(req.user.id, (req.body || {}).codigo); registro.registrar("2fa_ativado", { login: req.user.login, userId: req.user.id }, req);
  res.setHeader("Cache-Control", "no-store"); res.json({ ok: true, codigos: r.codigos });
}));
app.post("/api/2fa/desligar", exigeLogin, limite(20), express.json({ limit: "2kb" }), trata(async (req, res) => {
  if (EXIGIR_2FA_ADMIN && req.user.pricer === "admin") throw erro(400, "Para administrador as duas etapas são obrigatórias. Para trocar de celular, peça a outro administrador para desligar e configure de novo.");
  await usuarios.desligarDois(req.user.id, (req.body || {}).senha, (req.body || {}).codigo); registro.registrar("2fa_desativado", { login: req.user.login, userId: req.user.id }, req); res.json({ ok: true });
}));
app.post("/api/2fa/codigos", exigeLogin, limite(20), express.json({ limit: "2kb" }), trata(async (req, res) => {
  const r = usuarios.novosCodigos(req.user.id, (req.body || {}).codigo); registro.registrar("2fa_codigos", { login: req.user.login, userId: req.user.id }, req);
  res.setHeader("Cache-Control", "no-store"); res.json({ ok: true, codigos: r.codigos });
}));
app.get("/api/perfis", exigeLogin, (_req, res) => res.json({ pricer: NOME_PRICER, servico: Object.fromEntries(Object.entries(PERFIS_SERVICO).filter(([k]) => k !== "admin").map(([k, v]) => [k, v])) }));

// ---------------- usuários (administrador) ----------------
app.get("/api/usuarios", exigeAdmin, (_req, res) => res.json({ usuarios: usuarios.lista() }));
// o que mudou em um usuário, para o registro (nunca o valor da senha)
function mudancasUsuario(antes, d) {
  const m = [];
  for (const k of ["nome", "email", "pricer", "servico", "tecnicoId", "clienteId", "ativo"]) if (d[k] !== undefined && String(d[k]) !== String(antes[k] ?? "")) m.push(k + ": " + (antes[k] ?? "—") + " → " + d[k]);
  if (d.senha) m.push("senha redefinida (provisória)"); if (d.desligar2fa === true) m.push("duas etapas desligadas");
  return m.join("; ");
}
app.post("/api/usuarios", exigeAdmin, json, trata(async (req, res) => {
  const u = usuarios.criar(req.body || {}, req.user.id);
  registro.registrar("usuario_criado", { login: u.login, userId: u.id, por: req.user.login, detalhe: "Pricer: " + u.pricer + "; serviço: " + u.servico }, req);
  res.json({ usuario: u });
}));
app.patch("/api/usuarios/:id", exigeAdmin, json, trata(async (req, res) => {
  const d = Object.assign({}, req.body || {}); if (req.params.id === req.user.id && d.ativo === false) throw erro(400, "Você não pode desativar o próprio usuário.");
  if (req.params.id === req.user.id && d.desligar2fa === true && EXIGIR_2FA_ADMIN) throw erro(400, "Você não pode desligar as suas próprias duas etapas: peça a outro administrador.");
  const antes = Object.assign({}, usuarios.porId(req.params.id) || {});
  const u = usuarios.alterar(req.params.id, d, req.user.id);
  registro.registrar(d.desligar2fa === true ? "2fa_desligado_admin" : "usuario_alterado", { login: u.login, userId: u.id, por: req.user.login, detalhe: mudancasUsuario(antes, d) || "sem mudança" }, req);
  res.json({ usuario: u });
}));
// registro de acessos (administrador): os mais recentes primeiro, com filtro por tipo, login, endereço e período
app.get("/api/admin/acessos", exigeAdmin, (req, res) => {
  const q = req.query || {};
  res.setHeader("Cache-Control", "no-store");
  res.json({ eventos: registro.ler({ limite: q.limite, tipo: q.tipo, login: q.login, ip: q.ip, desde: q.desde, ate: q.ate }), nomes: NOME_EVENTO });
});

// ---------------- banco do Pricer ----------------
// nomes da equipe (para "quem fez"): só para quem usa o Pricer
app.post("/api/pessoas", exigePricer(1), json, (req, res) => { const ids = (req.body || {}).ids; res.json({ pessoas: usuarios.nomes(Array.isArray(ids) ? ids.slice(0, 500) : []) }); });
app.get("/api/pessoas", exigePricer(1), (req, res) => {
  const q = String(req.query.q || "").toLowerCase();
  res.json({ pessoas: usuarios.lista().filter((u) => u.ativo && nivelPricer(u) >= 1 && (!q || (u.nome + " " + u.login).toLowerCase().includes(q))).slice(0, 30).map((u) => ({ id: u.id, name: u.nome || u.login })) });
});
const caminho = (req) => String((req.body || {}).path || "");
app.post("/api/db/get", exigePricer(1), json, (req, res) => { const p = caminho(req); if (!podeLerPricer(req.user, p)) return res.status(400).json({ error: "Caminho inválido." }); res.json(banco.get(p)); });
app.post("/api/db/query", exigePricer(1), json, trata(async (req, res) => {
  const p = caminho(req); if (!podeLerPricer(req.user, p)) throw erro(400, "Caminho inválido.");
  const b = req.body || {}; res.json({ docs: banco.query(p, { where: b.where || [], orderBy: b.orderBy || [], limit: Math.min(Number(b.limit) || 0, 5000) }) });
}));
// Histórico e aprovações: regras que o servidor confere (o app não decide sozinho).
// - histórico: só recebe registros novos, assinados por quem está gravando; o que já foi gravado não muda nem some;
// - aprovações: cada decisão (Diretoria/Financeiro) só pode ser escrita pela própria pessoa (by = quem está logado),
//   com a hora de agora; ninguém apaga o pedido de aprovação. O administrador pode tudo.
const MIN = 60 * 1000;
// Responsáveis por área (Configurações → Usuários e permissões → Responsáveis por área, gravado em meta/acessos):
// quando há alguém definido em alguma área, cada parte do cadastro só é gravada por quem é daquela área (o administrador
// grava tudo). A mesma regra que o app mostra, agora conferida aqui. Sem ninguém definido, vale o nível (Editor grava).
const AREAS_TABELA = {
  "cadastro": ["custos"], "custos-cfg": ["custos"], "kit-motores-diesel": ["custos", "engenharia"], "kit-bomba": ["custos", "engenharia"],
  "kit-hidraulica": ["custos", "engenharia"], "kit-valvula-alivio": ["custos", "engenharia"],
  "estr-rascunho": ["engenharia"], "crit-mobase": ["engenharia"], "regras-cfg": ["engenharia"], "fam-campos": ["engenharia"], "codificacao": ["engenharia"], "montador": ["engenharia"],
  "fiscal-fam": ["fiscal"], "cen-trib": ["fiscal"], "fci": ["fiscal"], "fci-extracao": ["fiscal"],
  "politica": ["precificacao"], "equipe-com": ["precificacao"], "parametros": ["custos", "fiscal", "precificacao", "geral"],
  "spv": ["servicos"],
  "familias": ["engenharia", "geral"], "sinonimos": ["geral"], "proposta-modelo": ["geral"], "marca": ["geral"], "escopo-proposta": ["geral"], "renomes": ["geral", "engenharia"], "avisos": ["geral"],
};
function areasDoCaminho(p) {
  const seg = p.split("/");
  if (seg[0] === "cadastro") return ["custos", "engenharia", "geral"];
  if (seg[0] === "kits") return ["custos", "engenharia"];
  if (p === "meta/cadastro") return ["custos", "engenharia", "geral"];
  if (seg[0] === "tabelas") { const t = seg[1] || ""; if (/^item-\d\d$/.test(t)) return ["engenharia"]; return AREAS_TABELA[t] || []; }
  return null; // não é do cadastro
}
function areasDoUsuario(user) {
  const areas = ((banco.get("meta/acessos").data || {}).areas) || {};
  const configurado = Object.entries(areas).some(([k, l]) => !/^(ap|svc)_/.test(k) && Array.isArray(l) && l.length);
  return { configurado, minhas: Object.entries(areas).filter(([k, l]) => !/^(ap|svc)_/.test(k) && Array.isArray(l) && l.includes(user.id)).map(([k]) => k) };
}
const NOME_AREA = { custos: "Custos", engenharia: "Engenharia", fiscal: "Fiscal", precificacao: "Precificação", servicos: "Serviços", geral: "Cadastro geral", sistema: "Sistema" };
function conferirAreas(user, p, antes, depois) {
  const { configurado, minhas } = areasDoUsuario(user); if (!configurado) return;
  const seg = p.split("/");
  // custo real da obra (baixa): só Custos ou Engenharia lançam
  if (seg[0] === "fechamentos" && JSON.stringify((antes || {}).real || {}) !== JSON.stringify((depois || {}).real || {})) {
    if (!minhas.some((a) => a === "custos" || a === "engenharia" || a === "sistema")) throw erro(403, "O custo real é lançado por Custos ou Engenharia (responsáveis por área).");
  }
  const req = areasDoCaminho(p); if (!req) return;
  const ok = minhas.includes("sistema") || req.some((a) => minhas.includes(a));
  if (!ok) throw erro(403, "Esta parte do cadastro é da área " + (req.length ? req.map((a) => NOME_AREA[a] || a).join(" ou ") : "Sistema") + ". Peça a quem é responsável (Configurações → Usuários e permissões → Responsáveis por área).");
}
function conferirRegrasPricer(user, p, op, d) {
  if (nivelPricer(user) >= 4) return;
  const seg = p.split("/"); const atual = banco.get(p); const antes = (atual.data || {});
  const depois = op === "delete" ? null : op === "update" ? Object.assign({}, antes, d) : d;
  conferirAreas(user, p, antes, depois);
  if (seg[0] === "historico") {
    if (!depois) throw erro(403, "O histórico não pode ser apagado.");
    const novos = new Set((Array.isArray(depois.itens) ? depois.itens : []).map((x) => JSON.stringify(x)));
    const velhos = Array.isArray(antes.itens) ? antes.itens : [];
    if (velhos.some((x) => !novos.has(JSON.stringify(x)))) throw erro(403, "O histórico só recebe registros novos: o que já foi gravado não muda.");
    const jaTinha = new Set(velhos.map((x) => JSON.stringify(x)));
    for (const it of depois.itens || []) if (!jaTinha.has(JSON.stringify(it)) && it && it.by != null && it.by !== user.id) throw erro(403, "Registro do histórico em nome de outra pessoa.");
  }
  if (seg[0] === "aprovacoes" && seg.length === 2) {
    if (!depois) { if (atual.exists) throw erro(403, "Pedido de aprovação não pode ser apagado."); return; }
    const a = antes.decisoes || {}, b = (depois.decisoes && typeof depois.decisoes === "object") ? depois.decisoes : {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[k]) === JSON.stringify(b[k]) || b[k] == null) continue; // igual, ou decisão retirada (pedir de novo)
      const x = b[k]; const t = Date.parse(x.at);
      if (x.by !== user.id) throw erro(403, "A decisão só pode ser gravada pela própria pessoa que decide.");
      // a hora vem do computador de quem decide: aceita relógio um pouco errado, não uma data inventada (ex.: anterior à REV22)
      if (!Number.isFinite(t) || Math.abs(Date.now() - t) > 12 * 60 * MIN) throw erro(403, "Decisão com data fora da hora atual. Confira o relógio do computador.");
    }
  }
}
for (const op of ["set", "update", "delete"]) {
  app.post("/api/db/" + op, exigePricer(2), json, trata(async (req, res) => {
    const p = caminho(req); if (!podeGravarPricer(req.user, p)) throw erro(403, "Seu nível de acesso não grava aqui (" + p.split("/")[0] + ").");
    const d = (req.body || {}).data;
    if (op !== "delete" && (!d || typeof d !== "object" || Array.isArray(d))) throw erro(400, "Documento inválido.");
    conferirRegrasPricer(req.user, p, op, d);
    res.json(op === "delete" ? banco.delete(p) : banco[op](p, d, req.user.id));
  }));
}
app.post("/api/db/acquire", exigePricer(2), json, trata(async (req, res) => {
  const p = caminho(req); if (!podeGravarPricer(req.user, p)) throw erro(403, "Sem permissão para travar " + p.split("/")[0] + ".");
  res.json(banco.acquire(p, String((req.body || {}).holder || req.user.id).slice(0, 120), (req.body || {}).ttlMs));
}));
app.get("/api/db/changes", exigePricer(1), (req, res) => res.json(banco.mudancasDesde(req.query.since)));

// anexos do Pricer
app.post("/api/assets", exigePricer(2), express.raw({ type: () => true, limit: "20mb" }), trata(async (req, res) => {
  const tipo = String(req.headers["content-type"] || "application/octet-stream").split(";")[0].trim().toLowerCase();
  if (!TIPOS_OK.test(tipo)) throw erro(415, "Tipo de arquivo não aceito: " + tipo);
  if (!req.body || !req.body.length) throw erro(400, "Arquivo vazio.");
  const id = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(path.join(ASSET_DIR, id), req.body); fs.writeFileSync(path.join(ASSET_DIR, id + ".json"), JSON.stringify({ tipo, tam: req.body.length, por: req.user.id, at: new Date().toISOString(), nome: String(req.headers["x-filename"] || "").slice(0, 200) }));
  res.json({ id, url: "/_blob/" + id, sizeBytes: req.body.length, contentType: tipo });
}));
app.get("/api/assets", exigePricer(1), (_req, res) => {
  const out = fs.readdirSync(ASSET_DIR).filter((f) => f.endsWith(".json")).map((f) => Object.assign({ id: f.slice(0, -5), url: "/_blob/" + f.slice(0, -5) }, lerJson(path.join(ASSET_DIR, f), {})));
  res.json({ assets: out, usage: { bytes: out.reduce((t, x) => t + (x.tam || 0), 0) } });
});
app.delete("/api/assets/:id", exigePricer(3), (req, res) => { const id = req.params.id; if (!/^[a-f0-9]{32}$/.test(id)) return res.status(400).json({ error: "id inválido" }); for (const f of [id, id + ".json"]) try { fs.unlinkSync(path.join(ASSET_DIR, f)); } catch {} res.json({ ok: true }); });
app.get("/_blob/:id", exigePricer(1), (req, res) => {
  const id = req.params.id; if (!/^[a-f0-9]{32}$/.test(id)) return res.status(404).end();
  const m = lerJson(path.join(ASSET_DIR, id + ".json"), null); if (!m) return res.status(404).end();
  res.setHeader("Content-Type", m.tipo); res.setHeader("Cache-Control", "private, max-age=3600");
  // Anexo nunca roda script no endereço do servidor: imagens comuns e PDF abrem no navegador; o resto (SVG, XML, texto,
  // planilhas…) vai como download e, se mesmo assim for aberto, numa caixa isolada (sandbox) sem script.
  if (/^image\/(png|jpe?g|gif|webp)$/.test(m.tipo)) res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
  else if (m.tipo !== "application/pdf") { // PDF abre no leitor do navegador, que não roda script na página do servidor
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    const nome = String(m.nome || id).replace(/[^\w.\- ]+/g, "_").slice(0, 120) || id;
    res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  }
  res.sendFile(path.join(ASSET_DIR, id));
});

// ---------------- módulo de serviço ----------------
app.post("/api/allocate-number", exigeServico, json, trata(async (req, res) => {
  const { tipo } = req.body || {};
  if (tipo !== "atendimento" && tipo !== "contrato") throw erro(400, 'Campo "tipo" deve ser "atendimento" ou "contrato".');
  if (tipo === "contrato" && !podeServico(req.user, "gerenciarContratos")) throw erro(403, "Seu perfil não cria contratos.");
  if (perfilServico(req.user) === "cliente") throw erro(403, "Sem permissão.");
  res.json({ numero: proximoNumero(tipo) });
}));

const AUD_ARQ = path.join(DATA_DIR, "auditoria-arquivo.jsonl");
function arquivarAuditoria(recs) { try { fs.appendFileSync(AUD_ARQ, recs.map((r) => JSON.stringify(r)).join("\n") + "\n", { mode: 0o600 }); } catch (e) { console.error("  [auditoria] não arquivou:", e.message); } }
function dadosPara(u) {
  const data = {};
  for (const k of CHAVES_SERVICO) {
    if (!store[k]) continue;
    const arr = lista(k).filter((r) => r && visivel(k, r, u)).map((r) => paraEnvio(k, r, u));
    data[k] = { value: JSON.stringify(arr), updatedAt: store[k].updatedAt };
  }
  return data;
}
app.post("/api/sync", exigeServico, json, trata(async (req, res) => {
  const { changes, lastSync } = req.body || {};
  const agora = new Date().toISOString(); let ignorados = 0, conflitos = 0;
  if (Array.isArray(changes) && perfilServico(req.user) !== "cliente") {
    for (const ch of changes) {
      if (!ch || !CHAVES_SERVICO.includes(ch.key) || ch.action === "delete") continue; // apagar uma chave inteira não é aceito
      let recebidos; try { recebidos = JSON.parse(ch.value); } catch { continue; }
      const meta = (store._meta[ch.key] = store._meta[ch.key] || {});
      const antes = lista(ch.key);
      const r = juntar(ch.key, antes, recebidos, req.user, meta, { ultimaSinc: typeof lastSync === "string" ? lastSync : null, agora, numerar: () => proximoNumero("chamado") });
      if (ch.key === "chamados" && r.mudou) chamados.aposSincronizar(antes, r.lista, req);
      ignorados += r.ignorados; conflitos += r.conflitos || 0;
      if (r.mudou) {
        let arr = r.lista;
        // auditoria: os mais antigos saem da lista ativa mas vão para um arquivo (nada se perde)
        if (ch.key === "auditoria" && arr.length > 3000) { arquivarAuditoria(arr.slice(0, arr.length - 3000)); arr = arr.slice(-3000); }
        if (ch.key === "notificacoes") arr = arr.slice(-1000);
        guardaLista(ch.key, arr, agora);
      }
    }
    realinharContadores();
  }
  res.json({ data: dadosPara(req.user), serverTime: agora, ignorados, conflitos });
}));

// ligação com o Pricer: contrato a partir de uma proposta ganha (SPV de inspeção/contrato)
app.post("/api/svc/contratos", exige((u) => nivelPricer(u) >= 2 && (u.pricer === "admin" || podeServico(u, "gerenciarContratos")), "Para criar o contrato é preciso acesso Comercial no Pricer e perfil Gestor no serviço."), json, trata(async (req, res) => {
  const d = req.body || {}; const uid = String(d.propostaUid || ""); if (!uid) throw erro(400, "Falta a proposta de origem.");
  const arr = lista("contratos"); const ja = arr.find((c) => c.propostaUid === uid);
  if (ja) return res.json({ contrato: ja, existia: true });
  const agora = new Date().toISOString(); const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const c = { id: Date.now(), codigo: proximoNumero("contrato"), cliente: String(d.cliente || "").slice(0, 160), cnpj: String(d.cnpj || "").slice(0, 30), endereco: String(d.endereco || "").slice(0, 300),
    contato: String(d.contato || "").slice(0, 120), telefone: String(d.telefone || "").slice(0, 40), email: String(d.email || "").slice(0, 120), tecnicoId: d.tecnicoId ?? null,
    duracaoMeses: num(d.duracaoMeses) || 12, valorMensal: num(d.valorMensal), dataInicio: String(d.dataInicio || agora.slice(0, 10)), validade: String(d.validade || ""), proximaVisita: String(d.proximaVisita || ""),
    visitasAno: num(d.visitasAno) || null, equipamentos: Array.isArray(d.equipamentos) ? d.equipamentos.slice(0, 50) : [],
    propostaUid: uid, propostaId: String(d.propostaId || ""), propostaNumero: String(d.propostaNumero || ""), origem: "pricer", criadoPor: req.user.nome || req.user.login, criadoEm: agora };
  arr.push(c); guardaLista("contratos", arr, agora); (store._meta.contratos = store._meta.contratos || {})[String(c.id)] = { cri: agora, upd: agora };
  res.json({ contrato: c, existia: false });
}));
app.get("/api/svc/contratos", exige((u) => nivelPricer(u) >= 1 && !!perfilServico(u), "Sem acesso ao serviço."), (req, res) => {
  const uid = String(req.query.propostaUid || ""); res.json({ contratos: lista("contratos").filter((c) => !uid || c.propostaUid === uid).map((c) => paraEnvio("contratos", c, req.user)) });
});
// resumo para o painel inicial do Pricer: visitas de hoje, atrasadas, da semana, relatórios para aprovar e contratos.
// Só números, já filtrados pelo que o perfil enxerga (o técnico vê só as dele). "hoje" vem do aparelho (fuso de quem usa).
app.get("/api/svc/resumo", exigeServico, (req, res) => {
  const u = req.user; const q = String(req.query.hoje || "");
  const hoje = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : new Date().toISOString().slice(0, 10);
  const d7 = new Date(hoje + "T12:00:00Z"); d7.setUTCDate(d7.getUTCDate() + 7); const em7 = d7.toISOString().slice(0, 10);
  const tec = perfilServico(u) === "tecnico" ? u.tecnicoId : null;
  const V = lista("visitas").filter((v) => v && visivel("visitas", v, u) && (tec == null || String(v.tecnicoId) === String(tec)));
  const st = (v) => String(((v.relatorio || {}).aprovacao || {}).status || "").toLowerCase();
  const aberta = (v) => v.status !== "concluida" && st(v) !== "aprovado" && st(v) !== "pendente";
  const CH = lista("chamados").filter((c) => c && visivel("chamados", c, u));
  res.json({ hoje: V.filter((v) => aberta(v) && v.data === hoje).length, atrasadas: V.filter((v) => aberta(v) && v.data && v.data < hoje).length,
    semana: V.filter((v) => aberta(v) && v.data > hoje && v.data <= em7).length, aprovacao: podeServico(u, "aprovarRelatorios") || tec != null ? V.filter((v) => st(v) === "pendente").length : 0,
    devolvidos: V.filter((v) => st(v) === "devolvido").length, contratos: lista("contratos").filter((c) => c && visivel("contratos", c, u)).length,
    chamados: CH.filter((c) => !["resolvido", "fechado", "cancelado"].includes(c.status)).length, chamadosAtrasados: CH.filter((c) => c.status === "aberto" && !c.respondidoEm && Date.parse(c.prazoResposta) < Date.now()).length });
});
// para a tela de usuários (administrador): técnicos e contratos que um usuário pode representar
app.get("/api/svc/vinculos", exigeAdmin, (_req, res) => res.json({
  tecnicos: lista("tecnicos").map((t) => ({ id: t.id, nome: t.nome || String(t.id) })),
  contratos: lista("contratos").map((c) => ({ id: c.id, codigo: c.codigo || String(c.id), cliente: c.cliente || "" })),
}));
// relatório → orçamento no Pricer: o que não está conforme vira o escopo de uma SPV
app.get("/api/svc/relatorios/:id", exige((u) => nivelPricer(u) >= 2 && podeServico(u, "verRelatorios"), "Para orçar é preciso acesso Comercial no Pricer e acesso ao serviço."), (req, res) => {
  const r = lista("relatorios").find((x) => String(x.id) === req.params.id || String(x.codigo) === req.params.id);
  if (!r) return res.status(404).json({ error: "Relatório não encontrado." });
  const ct = lista("contratos").find((c) => c.id === r.contratoId) || null;
  const nok = []; const anda = (o, onde) => { if (Array.isArray(o)) o.forEach((x) => anda(x, onde)); else if (o && typeof o === "object") {
    if ((o.status === "nok" || o.status === "NOK" || o.conforme === false) && (o.texto || o.item || o.descricao)) nok.push({ item: String(o.texto || o.item || o.descricao), obs: String(o.obs || o.observacao || ""), onde });
    for (const [k, v] of Object.entries(o)) if (v && typeof v === "object") anda(v, o.nome || o.titulo || onde); } };
  anda(r, "");
  res.json({ relatorio: { id: r.id, codigo: r.codigo || r.referencia, tipo: r.tipo, data: r.data || r.dataExecucao || r.criadoEm, cliente: r.cliente || (ct && ct.cliente) || "", endereco: r.endereco || (ct && ct.endereco) || "",
    contato: (ct && ct.contato) || r.contato || "", contratoCodigo: ct ? ct.codigo : "", contratoId: r.contratoId ?? null, tecnico: r.tecnico || r.tecnicoNome || "", naoConformidades: nok.slice(0, 200) } });
});

// ---------------- chamados ----------------
// Público (sem login): abrir pelo link geral ou pelo link do contrato, e acompanhar pelo código que vai no e-mail.
const jsonPublico = express.json({ limit: "30mb" });
app.get("/api/publico/chamados/contrato", limite(30), (req, res) => {
  const ct = chamados.contratoDoLink(String(req.query.c || "")); if (!ct) return res.status(404).json({ error: "Link do contrato inválido ou trocado." });
  res.json({ cliente: ct.cliente || "", endereco: ct.endereco || "", codigo: ct.codigo || "" });
});
app.post("/api/publico/chamados", limiteJanela("chamado-tentativa", 30, 15 * 60000, 1000), limiteJanela("chamado", 5, 15 * 60000, 120, true), jsonPublico, trata(async (req, res) => {
  const { c, link, conf } = chamados.abrirPublico(req.body || {}, req);
  const r = await Promise.race([conf, new Promise((ok) => setTimeout(() => ok({ enviado: false, motivo: "demorou" }), 8000))]);
  res.json({ numero: c.numero, link, prazoResposta: c.prazoResposta, emailEnviado: !!(r && r.enviado) });
}));
app.get("/api/publico/chamados/:numero", limite(60), (req, res) => {
  const c = chamados.porCodigo(req.params.numero, String(req.query.t || "")); if (!c) return res.status(404).json({ error: "Chamado não encontrado. Confira o link do e-mail." });
  res.json({ chamado: chamados.vistaPublica(c) });
});
app.post("/api/publico/chamados/:numero/mensagem", limiteJanela("chamado-msg", 20, 60 * 60000, 600), express.json({ limit: "20kb" }), trata(async (req, res) => {
  const c = chamados.porCodigo(req.params.numero, String((req.body || {}).t || "")); if (!c) throw erro(404, "Chamado não encontrado. Confira o link do e-mail.");
  res.json({ chamado: chamados.mensagemPublica(c, (req.body || {}).texto) });
}));
// equipe
app.get("/api/svc/chamados/config", exigeServico, (req, res) => res.json({ email: email.ligado, linkGeral: chamados.base(req) + "/chamado", prazoHoras: 24, avisosPara: podeServico(req.user, "gerenciarContratos") ? chamados.emailsEquipe() : undefined }));
app.post("/api/svc/chamados/link", exige((u) => podeServico(u, "gerenciarContratos"), "Só quem gerencia contratos cria o link do contrato."), express.json({ limit: "10kb" }), trata(async (req, res) => {
  const id = (req.body || {}).contratoId; const ct = lista("contratos").find((c) => String(c.id) === String(id)); if (!ct) throw erro(404, "Contrato não encontrado (sincronize antes).");
  const link = chamados.base(req) + "/chamado?c=" + encodeURIComponent(chamados.linkDoContrato(ct.id, { novo: !!(req.body || {}).novo }));
  if ((req.body || {}).novo) registro.registrar("link_chamado", { login: req.user.login, userId: req.user.id, detalhe: "contrato " + (ct.codigo || ct.id) + " (link novo; o anterior parou de valer)" }, req);
  res.json({ link });
}));
app.get("/api/svc/chamados/foto/:id", exigeServico, (req, res) => {
  const f = chamados.foto(req.params.id); if (!f) return res.status(404).end();
  const c = lista("chamados").find((x) => x.id === f.chamadoId); if (!c || !visivel("chamados", c, req.user)) return res.status(404).end();
  res.setHeader("Content-Type", f.tipo); res.setHeader("Cache-Control", "private, max-age=86400");
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
  res.sendFile(f.arquivo);
});
// prazo de resposta: confere a cada 5 minutos (e logo ao subir). CHAMADOS_VERIFICAR_MS só para o teste automático.
const VERIFICAR_MS = Math.max(200, Number(process.env.CHAMADOS_VERIFICAR_MS || 5 * 60000));
setTimeout(() => chamados.verificarPrazos(), Math.min(15000, VERIFICAR_MS)).unref();
setInterval(() => chamados.verificarPrazos(), VERIFICAR_MS).unref();

// ---------------- migração: backup completo do Pricer (claude.ai ou arquivo) → banco do servidor ----------------
// O backup do Pricer (Configurações → Backup e restauração → Baixar backup completo) traz as coleções (propostas, revisões,
// aprovações, baixas, pedidos, documentos, pendências, modelos), o cadastro (insumos, kits, tabelas) e o histórico.
// Aqui ele vira os mesmos documentos que o Pricer grava. Os responsáveis por área não vêm: as pessoas do claude.ai não
// existem no servidor (defina de novo em Configurações → Usuários e permissões).
const famCode = (fam) => { const m = /^(\d+)\./.exec(fam || ""); return m ? +m[1] : 99; };
const slugTab = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").toLowerCase();
app.post("/api/admin/importar-pricer", exigeAdmin, express.json({ limit: "120mb" }), trata(async (req, res) => {
  registro.registrar("importacao", { login: req.user.login, userId: req.user.id, detalhe: "backup de " + String((req.body || {}).criadoEm || "?").slice(0, 30) }, req);
  const b = req.body || {}; if (b.app !== "ls-pricer" || !b.colecoes) throw erro(400, "Este arquivo não é um backup completo do LS Pricer.");
  const quem = req.user.id; const cont = { colecoes: 0, insumos: 0, kits: 0, tabelas: 0, historico: 0 };
  fazerBackup("antes da importação");
  for (const [k, docs] of Object.entries(b.colecoes || {})) {
    if (!/^[a-z]+$/.test(k) || !docs || typeof docs !== "object") continue;
    for (const [id, body] of Object.entries(docs)) { const p = k + "/" + id; if (body && typeof body === "object" && !Array.isArray(body) && podeGravarPricer(req.user, p)) { banco.set(p, body, quem); cont.colecoes++; } }
  }
  const cad = b.cadastro || {};
  if (Array.isArray(cad.insumos) && cad.insumos.length) {
    const porFam = {};
    for (const it of cad.insumos) { if (!it || it.id == null) continue; const { id, ...resto } = it; const d = "cadastro/f" + String(famCode(it.fam)).padStart(2, "0"); (porFam[d] = porFam[d] || {})[id] = resto; cont.insumos++; }
    for (const [p, itens] of Object.entries(porFam)) banco.set(p, { itens }, quem);
  }
  for (const [kind, arr] of [["motor", cad.kitMotor], ["bomba", cad.kitBomba]]) if (Array.isArray(arr)) { const itens = {}; for (const it of arr) { if (!it || it.id == null) continue; const { id, ...r } = it; itens[id] = r; cont.kits++; } banco.set("kits/" + kind, { itens }, quem); }
  for (const [sheet, cells] of Object.entries(cad.tabelas || {})) { banco.set("tabelas/" + slugTab(sheet), { sheet, cells: cells || {} }, quem); cont.tabelas++; }
  if (Array.isArray(b.historico) && b.historico.length) {
    const porDia = {}; for (const it of b.historico) { const d = String(it && it.at || "").slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) (porDia[d] = porDia[d] || []).push(it); }
    for (const [dia, itens] of Object.entries(porDia)) { const atual = banco.get("historico/" + dia); const ja = new Set(((atual.data || {}).itens || []).map((x) => JSON.stringify(x))); banco.set("historico/" + dia, { dia, itens: ((atual.data || {}).itens || []).concat(itens.filter((x) => !ja.has(JSON.stringify(x)))) }, quem); cont.historico += itens.length; }
  }
  if (cont.insumos) banco.set("meta/cadastro", { seeded: true, importadoEm: new Date().toISOString(), backupDe: b.criadoEm || null, por: quem }, quem);
  banco.gravarJa(); fazerBackup("depois da importação");
  res.json({ ok: true, ...cont });
}));

// ---------------- administração do servidor ----------------
const tokenAdminOk = (req) => {
  const t = req.headers["x-admin-token"]; if (!ADMIN_TOKEN || typeof t !== "string") return false;
  const a = crypto.createHash("sha256").update(t).digest(), b = crypto.createHash("sha256").update(ADMIN_TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
};
const adminOuToken = (req, res, next) => (tokenAdminOk(req) || (req.user && req.user.pricer === "admin") ? next() : res.status(req.user ? 403 : 401).json({ error: "Só o administrador." }));
app.get("/api/export", adminOuToken, (req, res) => {
  registro.registrar("exportacao", { login: req.user ? req.user.login : "(token de script)" }, req);
  const servico = {}; for (const k of CHAVES_SERVICO) servico[k] = lista(k);
  res.setHeader("Content-Disposition", `attachment; filename="lsfire-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exportadoEm: new Date().toISOString(), servico, pricer: banco.exportar(), usuarios: usuarios.lista() });
});
app.get("/api/backups", adminOuToken, (_req, res) => {
  const b = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith("backup-")).sort().reverse();
  res.json({ intervaloHoras: BACKUP_INTERVAL_HORAS, manter: BACKUP_MANTER, total: b.length, backups: b });
});
app.post("/api/backup", adminOuToken, (req, res) => { registro.registrar("backup_manual", { login: req.user ? req.user.login : "(token de script)" }, req); const d = fazerBackup("manual"); d ? res.json({ ok: true, pasta: path.basename(d) }) : res.status(500).json({ ok: false }); });

// ---------------- páginas ----------------
const SHIM = '<script src="/lsf-shim.js"></script>';
// O Pricer tem ~9 MB. Vai comprimido (gzip, ~1/5 do tamanho) e com ETag: o navegador guarda a cópia e, a cada visita,
// só pergunta se mudou (304 sem corpo). Como o acesso é conferido antes, quem não tem nível no Pricer continua sem recebê-lo.
let cachePricer = { mtime: 0, html: "", gz: null, etag: "" };
function htmlPricer() {
  const st = fs.statSync(PRICER_HTML);
  if (st.mtimeMs !== cachePricer.mtime) { const h = fs.readFileSync(PRICER_HTML, "utf-8"); const i = h.search(/<head[^>]*>/i);
    const html = i >= 0 ? h.replace(/<head[^>]*>/i, (m) => m + SHIM) : SHIM + h;
    cachePricer = { mtime: st.mtimeMs, html, gz: zlib.gzipSync(Buffer.from(html, "utf-8"), { level: 6 }), etag: '"' + crypto.createHash("sha1").update(html).digest("hex").slice(0, 20) + '"', csp: csp("pricer", hashesScripts(html)) }; }
  return cachePricer;
}
app.get(["/", "/index.html"], (req, res) => {
  if (!req.user) return res.redirect(302, "/login");
  if (nivelPricer(req.user) < 1) return res.redirect(302, perfilServico(req.user) ? "/servico/" : "/login?semacesso=1");
  if (!fs.existsSync(PRICER_HTML)) return res.status(503).send("O arquivo do Pricer ainda não foi copiado para servidor/app/pricer.html (veja INSTALACAO-TI.md).");
  const pc = htmlPricer();
  res.setHeader("Cache-Control", "private, no-cache"); res.setHeader("ETag", pc.etag); res.setHeader("Vary", "Accept-Encoding, Cookie"); res.setHeader("Content-Security-Policy", pc.csp);
  if (String(req.headers["if-none-match"] || "").split(/\s*,\s*/).includes(pc.etag)) return res.status(304).end();
  res.type("html");
  if (/\bgzip\b/.test(String(req.headers["accept-encoding"] || ""))) { res.setHeader("Content-Encoding", "gzip"); return res.send(pc.gz); }
  res.send(pc.html);
});
app.get(["/chamado", "/chamado/acompanhar"], (_req, res) => { res.setHeader("Cache-Control", "no-cache"); res.setHeader("Referrer-Policy", "no-referrer"); enviaPagina(res, path.join(PUBLIC_DIR, "chamado.html")); });
app.get("/login", (_req, res) => { res.setHeader("Cache-Control", "no-store"); enviaPagina(res, path.join(PUBLIC_DIR, "login.html")); });
const CSP_SERVICO = csp("servico");
app.use("/servico", express.static(path.join(PUBLIC_DIR, "servico"), { index: "index.html", maxAge: 0, setHeaders: (res, p) => { if (/sw\.js$|index\.html$|manifest/.test(p)) res.setHeader("Cache-Control", "no-cache"); if (/\.html$/.test(p)) res.setHeader("Content-Security-Policy", CSP_SERVICO); } }));
app.get("/servico/*", (req, res, next) => { const f = path.join(PUBLIC_DIR, "servico", "index.html"); if (!fs.existsSync(f)) return next(); res.setHeader("Content-Security-Policy", CSP_SERVICO); res.sendFile(f); });
// qualquer outra página HTML da pasta pública (ex.: /login.html direto) também sai com a CSP dela
app.use(express.static(PUBLIC_DIR, { index: false, maxAge: "1h", setHeaders: (res, p) => { if (/\.html$/.test(p)) res.setHeader("Content-Security-Policy", paginaComCsp(p).csp); } }));
app.use("/api", (_req, res) => res.status(404).json({ error: "Endereço não encontrado." }));
// erro não tratado (JSON malformado, corpo grande demais…): resposta curta, sem caminhos nem pilha de chamadas
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const st = err.status || err.statusCode || 500;
  if (st >= 500) console.error(err);
  const msg = err.type === "entity.parse.failed" ? "JSON inválido." : err.type === "entity.too.large" ? "Conteúdo grande demais." : st < 500 ? (err.expose ? err.message : "Requisição inválida.") : "Erro no servidor.";
  if (res.headersSent) return;
  res.status(st).json({ error: msg });
});

export { app };
if (process.env.LSF_SEM_LISTEN !== "1") {
  const adm = usuarios.garantirAdmin();
  const srv = app.listen(PORT, HOST, () => {
    console.log(`\n  LS Fire (Pricer + Serviço) em http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}${HOST === "127.0.0.1" ? " (só esta máquina; o proxy HTTPS repassa)" : ""}`);
    if (TOKEN_FRACO) console.log("  ATENÇÃO: ADMIN_TOKEN é o valor de exemplo ou tem menos de 32 caracteres. A exportação por token ficou DESLIGADA.");
    console.log(`  Dados: ${DATA_DIR}`);
    if (adm) console.log(`\n  PRIMEIRO ACESSO → login: ${adm.login}   senha: ${adm.senha}\n  (também gravada em data/SENHA-INICIAL.txt; troque no primeiro acesso e apague o arquivo)\n`);
    console.log(`  Backup: ${BACKUP_INTERVAL_HORAS > 0 ? "a cada " + BACKUP_INTERVAL_HORAS + "h, guarda " + BACKUP_MANTER : "DESLIGADO"} · limite ${RATE_LIMIT_MAX} req/min por IP`);
    console.log(`  Pricer: ${fs.existsSync(PRICER_HTML) ? "ok" : "FALTA app/pricer.html"} · Serviço: ${fs.existsSync(path.join(PUBLIC_DIR, "servico", "index.html")) ? "ok" : "FALTA public/servico (rode npm run build em servico-web)"}\n`);
  });
  // desligamento (systemctl restart/stop, Ctrl+C): grava o que ainda está na fila antes de sair
  let saindo = false;
  for (const sinal of ["SIGTERM", "SIGINT"]) process.on(sinal, () => {
    if (saindo) return; saindo = true;
    try { gravarPendentes(); } catch (e) { console.error("  [saída] falha ao gravar:", e.message); }
    srv.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref();
  });
}
export { usuarios, banco, chamados };
