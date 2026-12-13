// Duas etapas (obrigatória para administrador), registro de acessos e política de conteúdo (CSP) do servidor.
// Sobe servidores de verdade em pastas temporárias; os códigos do "celular" são calculados com lib/totp.js.
import { spawn, execFileSync } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { codigo, PASSO_MS } from "../lib/totp.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(AQUI, "..", "server.js");
const ok = [], falha = [];
const confere = (n, c, d) => (c ? ok : falha).push(n + (d !== undefined ? " (" + d + ")" : ""));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "lsf-acesso-"));
const PORTA = 19000 + Math.floor(Math.random() * 900);
function sobe() {
  const p = spawn(process.execPath, [SERVER], { env: Object.assign({}, process.env, { DATA_DIR: DIR, PORT: String(PORTA), ADMIN_SENHA_INICIAL: "Inicial123", BACKUP_INTERVAL_HORAS: "0", COOKIE_SECURE: "0" }), stdio: ["ignore", "pipe", "pipe"] });
  const s = { p, base: "http://127.0.0.1:" + PORTA, log: "", saiu: null };
  p.stdout.on("data", (d) => (s.log += d)); p.stderr.on("data", (d) => (s.log += d)); p.on("exit", (c) => (s.saiu = c));
  return s;
}
async function espera(s) { for (let i = 0; i < 80; i++) { if (s.saiu !== null) return false; try { if ((await fetch(s.base + "/api/health")).ok) return true; } catch {} await dorme(100); } return false; }
const parar = (s) => new Promise((fim) => { if (s.saiu !== null) return fim(); s.p.on("exit", () => fim()); s.p.kill("SIGTERM"); setTimeout(() => { try { s.p.kill("SIGKILL"); } catch {} fim(); }, 4000); });
function cliente(base, ip) {
  let cookie = "";
  const req = async (metodo, url, corpo, extra = {}) => {
    const h = Object.assign({ "Content-Type": "application/json", "X-LSF": "1" }, cookie ? { Cookie: cookie } : {}, ip ? { "X-Forwarded-For": ip } : {}, extra.h || {});
    const r = await fetch(base + url, { method: metodo, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo), redirect: "manual" });
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    let j = null; const t = await r.text(); try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, j, t, h: r.headers };
  };
  return { get: (u, e) => req("GET", u, undefined, e), post: (u, c, e) => req("POST", u, c, e), patch: (u, c) => req("PATCH", u, c), get cookie() { return cookie; } };
}
const passoAgora = () => Math.floor(Date.now() / PASSO_MS);
const segredoDe = (s) => s.replace(/\s+/g, "");
const tipos = (evs) => evs.map((e) => e.tipo);

let S = sobe();
try {
  confere("servidor subiu (duas etapas obrigatórias para administrador, o padrão)", await espera(S), S.log.slice(-300));
  // ---------- administrador: senha provisória → troca → obrigado a ativar as duas etapas ----------
  const adm = cliente(S.base, "10.0.0.1");
  let r = await adm.post("/api/login", { login: "admin", senha: "Inicial123" });
  confere("administrador entra com a senha provisória", r.status === 200 && r.j.me.trocarSenha === true);
  r = await adm.post("/api/senha", { atual: "Inicial123", nova: "AdminForte99" });
  r = await adm.get("/api/me");
  confere("depois da troca: precisa ativar as duas etapas", r.j.configurar2fa === true && r.j.doisFatores === false && r.j.doisObrigatorio === true);
  r = await adm.get("/api/usuarios");
  confere("sem as duas etapas o administrador não usa a API", r.status === 403 && r.j.configurar2fa === true);
  r = await adm.get("/");
  confere("sem as duas etapas o Pricer manda para a ativação", r.status === 302 && /\/login\?duasetapas=1/.test(r.h.get("location") || ""));
  r = await adm.post("/api/2fa/iniciar", {});
  confere("ativação: chave e QR code", r.status === 200 && /^[A-Z2-7 ]{30,}$/.test(r.j.segredo) && /^<svg/.test(r.j.qr) && /^otpauth:\/\/totp\/LS%20Fire:admin\?/.test(r.j.uri));
  confere("ativação não fica em cache", /no-store/.test(r.h.get("cache-control") || ""));
  const segAdm = segredoDe(r.j.segredo);
  confere("código errado não ativa", (await adm.post("/api/2fa/ativar", { codigo: "000000" })).status === 400);
  const p0 = passoAgora();
  r = await adm.post("/api/2fa/ativar", { codigo: codigo(segAdm, p0) });
  confere("código certo ativa e devolve 10 códigos de recuperação", r.status === 200 && r.j.codigos.length === 10 && r.j.codigos.every((c) => /^[0-9a-f]{5}-[0-9a-f]{5}$/.test(c)));
  const recAdm = r.j.codigos;
  confere("depois de ativar, o administrador usa a API", (await adm.get("/api/usuarios")).status === 200);

  // ---------- login com as duas etapas ----------
  await adm.post("/api/logout", {});
  r = await adm.post("/api/login", { login: "admin", senha: "AdminForte99" });
  confere("senha certa não abre sessão: pede o código", r.status === 200 && r.j.precisa2fa === true && typeof r.j.desafio === "string" && !adm.cookie);
  confere("sem o código, nada da API", (await adm.get("/api/me")).status === 401);
  let desafio = r.j.desafio;
  r = await adm.post("/api/login/2fa", { desafio, codigo: codigo(segAdm, p0) });
  confere("código já usado (o da ativação) não vale de novo", r.status === 401);
  r = await adm.post("/api/login/2fa", { desafio, codigo: "123456" });
  confere("código errado: recusado", r.status === 401);
  const outroIp = cliente(S.base, "10.9.9.9");
  confere("desafio só vale no mesmo endereço", (await outroIp.post("/api/login/2fa", { desafio, codigo: codigo(segAdm, p0 + 1) })).status === 401);
  r = await adm.post("/api/login/2fa", { desafio, codigo: codigo(segAdm, p0 + 1) });
  confere("código certo abre a sessão", r.status === 200 && r.j.me.login === "admin" && !!adm.cookie, r.t.slice(0, 120));
  confere("com a sessão, a API responde", (await adm.get("/api/usuarios")).status === 200);
  // código de recuperação
  const rec = cliente(S.base, "10.0.0.2");
  r = await rec.post("/api/login", { login: "admin", senha: "AdminForte99" });
  r = await rec.post("/api/login/2fa", { desafio: r.j.desafio, codigo: recAdm[0].toUpperCase() });
  confere("código de recuperação entra (uma vez) e diz quantos restam", r.status === 200 && r.j.recuperacao === true && r.j.restantes === 9);
  const rec2 = cliente(S.base, "10.0.0.3");
  r = await rec2.post("/api/login", { login: "admin", senha: "AdminForte99" });
  confere("o mesmo código de recuperação não vale de novo", (await rec2.post("/api/login/2fa", { desafio: r.j.desafio, codigo: recAdm[0] })).status === 401);
  // força bruta no código: 5 erros invalidam o desafio; somados aos da senha, travam o login
  const fb = cliente(S.base, "10.0.0.4");
  r = await fb.post("/api/login", { login: "admin", senha: "AdminForte99" }); desafio = r.j.desafio; let ult;
  for (let i = 0; i < 5; i++) ult = await fb.post("/api/login/2fa", { desafio, codigo: String(100000 + i) });
  confere("5 códigos errados: o desafio deixa de valer", ult.status === 429 || /Entre de novo/.test(ult.j.error || ""), ult.j.error);
  confere("e o login fica travado naquele endereço", (await fb.post("/api/login", { login: "admin", senha: "AdminForte99" })).status === 429);

  // ---------- o administrador não desliga as próprias duas etapas ----------
  confere("administrador não desliga as próprias (obrigatórias)", (await adm.post("/api/2fa/desligar", { senha: "AdminForte99", codigo: codigo(segAdm, p0 + 2) })).status === 400);
  const meuId = (await adm.get("/api/me")).j.id;
  confere("nem pela tela de usuários", (await adm.patch("/api/usuarios/" + meuId, { desligar2fa: true })).status === 400);

  // ---------- usuário comum: duas etapas opcionais ----------
  r = await adm.post("/api/usuarios", { login: "comercial", nome: "Comercial Um", pricer: "comercial", servico: "nenhum", senha: "Senha1234", email: "c@x.test" });
  const idCom = r.j.usuario.id;
  const com = cliente(S.base, "10.0.1.1");
  await com.post("/api/login", { login: "comercial", senha: "Senha1234" }); await com.post("/api/senha", { atual: "Senha1234", nova: "Comercial2026" });
  r = await com.get("/api/me");
  confere("usuário comum entra sem as duas etapas (opcionais)", r.status === 200 && r.j.configurar2fa === false);
  confere("usuário comum não lê o registro de acessos", (await com.get("/api/admin/acessos")).status === 403);
  confere("nem a lista de usuários", (await com.get("/api/usuarios")).status === 403);
  r = await com.post("/api/2fa/iniciar", {}); const segCom = segredoDe(r.j.segredo);
  r = await com.post("/api/2fa/ativar", { codigo: codigo(segCom, passoAgora()) });
  confere("usuário comum ativa as duas etapas", r.status === 200);
  r = await com.get("/api/2fa");
  confere("estado das duas etapas: ativa, 10 códigos", r.j.ativo === true && r.j.restantes === 10 && r.j.obrigatorio === false);
  confere("desativar pede a senha certa", (await com.post("/api/2fa/desligar", { senha: "errada123", codigo: codigo(segCom, passoAgora() + 1) })).status === 400);
  // novos códigos de recuperação
  r = await com.post("/api/2fa/codigos", { codigo: codigo(segCom, passoAgora() + 1) });
  confere("gerar novos códigos de recuperação pede o código do aplicativo", r.status === 200 && r.j.codigos.length === 10);
  // administrador desliga para quem perdeu o celular: a sessão dele cai
  r = await adm.patch("/api/usuarios/" + idCom, { desligar2fa: true });
  confere("administrador desliga as duas etapas de outro usuário", r.status === 200 && r.j.usuario.doisFatores === false);
  confere("e a sessão dessa pessoa é encerrada", (await com.get("/api/me")).status === 401);
  r = await com.post("/api/login", { login: "comercial", senha: "Comercial2026" });
  confere("depois disso entra só com a senha", r.status === 200 && !r.j.precisa2fa);
  // um acesso negado (comercial tentando área de administrador) para o registro
  await com.get("/api/usuarios");

  // ---------- o segredo nunca sai do servidor; no disco, recuperação só em hash ----------
  const lista = (await adm.get("/api/usuarios")).t;
  confere("lista de usuários sem segredo nem códigos", !/segredo|recuperacao|"dois"|doisPendente/.test(lista) && /"doisFatores":true/.test(lista));
  const exp = (await adm.get("/api/export")).t;
  confere("exportação sem segredo nem códigos", !/segredo|recuperacao|doisPendente/.test(exp));
  await dorme(300);
  const disco = fs.readFileSync(path.join(DIR, "usuarios.json"), "utf8");
  confere("códigos de recuperação não ficam em texto no disco", !recAdm.some((c) => disco.includes(c) || disco.includes(c.replace("-", ""))));

  // ---------- registro de acessos ----------
  r = await adm.get("/api/admin/acessos?limite=500");
  const evs = r.j.eventos; const ts = tipos(evs);
  confere("registro responde ao administrador", r.status === 200 && evs.length > 10 && r.j.nomes.login_ok === "Entrou");
  for (const t of ["senha_trocada", "2fa_ativado", "2fa_pedido", "2fa_ok", "2fa_falhou", "2fa_recuperacao", "login_bloqueado", "logout", "usuario_criado", "2fa_desligado_admin", "acesso_negado", "exportacao", "login_ok"])
    confere("registro tem o evento " + t, ts.includes(t));
  const neg = evs.find((e) => e.tipo === "acesso_negado"); confere("acesso negado com login e rota", neg && neg.login === "comercial" && /\/api\/usuarios/.test(neg.detalhe || ""));
  const criado = evs.find((e) => e.tipo === "usuario_criado"); confere("ação de administrador diz quem fez", criado && criado.por === "admin" && criado.login === "comercial");
  const des = evs.find((e) => e.tipo === "2fa_desligado_admin"); confere("desligar duas etapas de outro fica registrado com quem fez", des && des.por === "admin" && des.login === "comercial");
  confere("registro guarda endereço e navegador", evs.some((e) => e.ip && e.ip.includes("10.0.0.") && e.ua));
  confere("registro mais recente primeiro", evs[0].em >= evs[evs.length - 1].em);
  r = await adm.get("/api/admin/acessos?tipo=2fa_falhou,login_bloqueado");
  confere("filtro por tipo", r.j.eventos.length > 0 && r.j.eventos.every((e) => ["2fa_falhou", "login_bloqueado"].includes(e.tipo)));
  r = await adm.get("/api/admin/acessos?login=comercial");
  confere("filtro por login", r.j.eventos.length > 0 && r.j.eventos.every((e) => /comercial/.test(e.login || "") || /comercial/.test(e.por || "")));
  const arq = fs.readFileSync(path.join(DIR, "acessos.jsonl"), "utf8");
  confere("registro nunca grava senha, código nem token", !/AdminForte99|Comercial2026|Inicial123|Senha1234/.test(arq) && !recAdm.some((c) => arq.includes(c)) && !arq.includes(segAdm) && !arq.includes(adm.cookie.split("=")[1]));
  confere("arquivo do registro só para o dono (600)", (fs.statSync(path.join(DIR, "acessos.jsonl")).mode & 0o777) === 0o600);
  r = await adm.post("/api/backup", {});
  confere("backup leva o registro de acessos", fs.existsSync(path.join(DIR, "backups", r.j.pasta, "acessos.jsonl")));

  // ---------- CSP ----------
  r = await adm.get("/");
  const cspP = r.h.get("content-security-policy") || "";
  const scriptSrc = (cspP.match(/script-src ([^;]+)/) || [])[1] || "";
  confere("Pricer com CSP, sem 'unsafe-inline' nem 'unsafe-eval' nos scripts", /default-src 'self'/.test(cspP) && scriptSrc && !/unsafe-inline|'unsafe-eval'/.test(scriptSrc) && /frame-ancestors 'self'/.test(cspP) && /object-src 'none'/.test(cspP));
  const html = r.t; const faltam = [];
  for (const m of html.matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)) { const h = "'sha256-" + crypto.createHash("sha256").update(m[1], "utf8").digest("base64") + "'"; if (!scriptSrc.includes(h)) faltam.push(h); }
  confere("cada script dentro do Pricer tem a impressão digital na CSP", faltam.length === 0 && (html.match(/<script>/g) || []).length > 5, faltam.length + " faltando");
  for (const [u, nome] of [["/login", "entrada"], ["/login.html", "entrada (arquivo direto)"], ["/chamado", "chamado"], ["/chamado/acompanhar", "acompanhamento"], ["/servico/", "Serviço de campo"], ["/servico/qualquer/coisa", "Serviço de campo (rota interna)"]]) {
    const x = await adm.get(u); const c = x.h.get("content-security-policy") || ""; const ss = (c.match(/script-src ([^;]+)/) || [])[1] || "";
    confere("CSP na página " + nome, x.status === 200 && /default-src 'self'/.test(c) && ss && !/unsafe-inline|'unsafe-eval'/.test(ss), x.status + " " + ss.slice(0, 60));
  }
  const api = (await adm.get("/api/me")).h.get("content-security-policy") || "";
  confere("respostas da API com CSP fechada", /default-src 'none'/.test(api));
  const pub = await fetch(S.base + "/api/csp", { method: "POST", headers: { "Content-Type": "application/csp-report" }, body: JSON.stringify({ "csp-report": { "document-uri": S.base + "/", "blocked-uri": "https://mal.exemplo/x.js", "violated-directive": "script-src-elem" } }) });
  await dorme(200);
  confere("aviso de violação aceito sem o cabeçalho do app e gravado", pub.status === 204 && /mal\.exemplo/.test(fs.readFileSync(path.join(DIR, "csp.jsonl"), "utf8")));

  // ---------- emergência: o TI redefine as duas etapas do administrador (serviço parado) ----------
  await parar(S);
  const saida = execFileSync(process.execPath, [path.join(AQUI, "..", "tools", "redefinir-2fa.mjs"), "admin"], { env: Object.assign({}, process.env, { DATA_DIR: DIR }) }).toString();
  confere("comando do TI desliga as duas etapas", /Duas etapas desligadas/.test(saida));
  S = sobe(); await espera(S);
  const adm2 = cliente(S.base, "10.0.0.8");
  r = await adm2.post("/api/login", { login: "admin", senha: "AdminForte99" });
  confere("depois do comando: entra com a senha e tem de configurar de novo", r.status === 200 && !r.j.precisa2fa && r.j.me.configurar2fa === true);
  confere("o comando do TI fica no registro", fs.readFileSync(path.join(DIR, "acessos.jsonl"), "utf8").includes('"2fa_redefinido_ti"'));
} catch (e) {
  falha.push("erro no teste: " + (e && e.stack || e));
} finally { await parar(S); fs.rmSync(DIR, { recursive: true, force: true }); }
for (const x of ok) console.log("  ok  " + x);
for (const x of falha) console.log("  FALHA  " + x);
console.log(`\nDuas etapas, registro e CSP: ${ok.length} ok, ${falha.length} falha(s)`);
process.exit(falha.length ? 1 : 0);
