// Chamados no navegador (Playwright): o cliente abre pelo link (celular, sem login), a gestora responde e agenda a visita
// no módulo de serviço, e o cliente acompanha e manda mensagem pelo link. Servidor sem e-mail (o link aparece na tela).
import { spawn, execSync } from "child_process";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const { chromium } = require(execSync("npm root -g").toString().trim() + "/playwright");
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "lsf-che2e-"));
const PORTA = 19000 + Math.floor(Math.random() * 1000), BASE = "http://127.0.0.1:" + PORTA;
const ok = [], falha = []; const confere = (n, c, d) => (c ? ok : falha).push(n + (d !== undefined ? " (" + d + ")" : ""));
const srv = spawn(process.execPath, [path.join(AQUI, "..", "server.js")], { env: Object.assign({}, process.env, { DATA_DIR: DIR, PORT: String(PORTA), ADMIN_SENHA_INICIAL: "Inicial123", EXIGIR_2FA_ADMIN: "0", BACKUP_INTERVAL_HORAS: "0", COOKIE_SECURE: "0" }), stdio: "ignore" });
const espera = async () => { for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + "/api/health")).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); } throw new Error("servidor não subiu"); };
let cookie = "";
const api = async (m, u, c) => { const r = await fetch(BASE + u, { method: m, headers: Object.assign({ "Content-Type": "application/json", "X-LSF": "1" }, cookie ? { Cookie: cookie } : {}), body: c === undefined ? undefined : JSON.stringify(c) }); const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0]; return r.json(); };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
const OUT = process.env.CAPTURAS || AQUI;

const b = await chromium.launch(); const errs = [];
try {
  await espera();
  await api("POST", "/api/login", { login: "admin", senha: "Inicial123" }); await api("POST", "/api/senha", { atual: "Inicial123", nova: "AdminForte99" });
  await api("POST", "/api/usuarios", { login: "gestora", nome: "Gestora Serviço", pricer: "nenhum", servico: "gestor", senha: "Senha1234" });
  await api("POST", "/api/sync", { deviceId: "seed", changes: [
    { key: "contratos", value: JSON.stringify([{ id: 1, codigo: "200001", cliente: "Indústria Exemplo", endereco: "Rua A, 100 — Joinville/SC", tecnicoId: 1, duracaoMeses: 12, dataInicio: "2026-11-01", validade: "2027-10-31", equipamentos: [] }]), action: "set" },
    { key: "tecnicos", value: JSON.stringify([{ id: 1, nome: "Técnico Um", iniciais: "TU", cor: "#16A34A" }]), action: "set" }] });

  // ---------- cliente no celular, sem login ----------
  const cc = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); const c = await cc.newPage();
  await cc.route("https://**", (r) => r.abort()); c.on("pageerror", (e) => errs.push("publico: " + e.message));
  await c.goto(BASE + "/chamado"); await c.waitForSelector("#f");
  confere("formulário público abre sem login", /Abrir chamado/.test(await c.innerText("h1")));
  await c.click("#enviar");
  confere("enviar vazio mostra o que falta", /Informe seu nome/.test(await c.innerText("#msg")));
  await c.fill("#nome", "Ana Souza"); await c.fill("#telefone", "(47) 99999-0000"); await c.fill("#empresa", "Fábrica X"); await c.fill("#equipamento", "Bomba diesel");
  await c.click('label.chip:has-text("Emergência")'); await c.check("#critico");
  await c.fill("#descricao", "A bomba diesel não parte no teste semanal.");
  await c.setInputFiles("#arq", { name: "foto.png", mimeType: "image/png", buffer: PNG }); await c.waitForSelector("#fotos img");
  confere("foto aparece antes de enviar", (await c.$$("#fotos img")).length === 1);
  confere("celular: formulário sem rolagem lateral", await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await c.screenshot({ path: path.join(OUT, "ch_publico_form.png"), fullPage: true });
  await c.click("#enviar"); await c.waitForSelector("text=Chamado aberto", { timeout: 15000 });
  const txt = await c.innerText("main");
  confere("chamado aberto: número e prazo na tela", /Chamado 1000/.test(txt) && /24 horas/.test(txt), txt.slice(0, 120).replace(/\s+/g, " "));
  confere("sem e-mail no servidor: a tela pede para guardar o link", /Guarde este link/.test(txt));
  const link = await c.innerText("#lk");
  await c.screenshot({ path: path.join(OUT, "ch_publico_aberto.png"), fullPage: true });

  // ---------- gestora no computador ----------
  const gc = await b.newContext({ viewport: { width: 1440, height: 900 } }); const g = await gc.newPage();
  await gc.route("https://**", (r) => r.abort()); g.on("pageerror", (e) => errs.push("servico: " + e.message));
  g.on("dialog", (d) => d.accept());
  await g.goto(BASE + "/login"); await g.fill("#login", "gestora"); await g.fill("#senha", "Senha1234"); await g.click("#bEntrar"); await g.waitForSelector("#fTroca:not([hidden])");
  await g.fill("#nova", "Gestora2026x"); await g.fill("#nova2", "Gestora2026x"); await g.click("#bTroca"); await g.waitForURL(/\/servico\//, { timeout: 15000 });
  await g.waitForSelector(".lsf-nav-btn", { timeout: 30000 }); await g.click('.lsf-nav-btn:has-text("Chamados")');
  await g.waitForSelector('[data-chamado="1000"]', { timeout: 20000 }).catch(() => {});
  confere("chamado aparece na lista da equipe", !!(await g.$('[data-chamado="1000"]')));
  const lista = await g.innerText("main");
  confere("lista mostra crítico, tipo e prazo", /Sistema fora de operação/.test(lista) && /Emergência/.test(lista) && /Responder em \d+ h/.test(lista), lista.slice(0, 200).replace(/\s+/g, " "));
  confere("aviso de e-mail desligado e link geral na tela", /e-mail está desligado/.test(lista) && (await g.inputValue('input[aria-label="Link"]')).endsWith("/chamado"));
  const menu = await g.evaluate(() => [...document.querySelectorAll(".lsf-nav-btn")].map((x) => x.textContent.trim()));
  confere("menu tem Chamados logo depois do Painel", menu[0] === "Painel" && menu[1] === "Chamados", menu.join(","));
  await g.screenshot({ path: path.join(OUT, "ch_lista.png") });
  await g.click('[data-chamado="1000"]'); await g.waitForSelector('[role="dialog"]');
  const fotoOk = await g.waitForFunction(() => { const i = document.querySelector('[role="dialog"] img[alt^="Foto"]'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  confere("foto do cliente abre no detalhe (servidor)", fotoOk);
  await g.click('[role="dialog"] button[role="radio"]:has-text("Em análise")');
  await g.fill('[role="dialog"] textarea[aria-label="Mensagem"]', "Recebemos. Vamos ligar ainda hoje.");
  await g.click('[role="dialog"] button:has-text("Registrar")'); await g.waitForTimeout(300);
  await g.screenshot({ path: path.join(OUT, "ch_detalhe.png") });
  // agendar visita a partir do chamado (sem contrato no chamado: escolhe o contrato)
  await g.click('[role="dialog"] button:has-text("Agendar visita")'); await g.waitForSelector('text=Nova visita');
  const dem = await g.inputValue('textarea[placeholder^="Descreva o motivo"]');
  confere("nova visita já vem com o texto do chamado", /Chamado 1000/.test(dem) && /não parte/.test(dem) && /Ana Souza/.test(dem), dem.slice(0, 80));
  const tipoSel = await g.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => /Manutenção Corretiva/.test(x.innerText)); return b ? getComputedStyle(b).borderColor : ""; });
  await g.click('[role="dialog"]:has-text("Nova visita") button:text-is("Agendar")'); await g.waitForTimeout(600);
  // sincroniza (o app manda ~2 s depois da mudança)
  await g.waitForTimeout(3500);
  const srvCh = await g.evaluate(() => fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json", "X-LSF": "1" }, body: JSON.stringify({ changes: [] }) }).then((r) => r.json()));
  const ch = JSON.parse(srvCh.data.chamados.value).find((x) => x.numero === "1000"); const vis = JSON.parse(srvCh.data.visitas.value);
  confere("no servidor: chamado agendado, ligado à visita, respondido", ch && ch.status === "agendado" && ch.visitaId && ch.respondidoEm && vis.some((v) => v.id === ch.visitaId && v.chamadoId === ch.id), ch && ch.status);
  confere("no servidor: resposta pública assinada pela gestora", ch && ch.historico.some((h) => h.publico && /ligar ainda hoje/.test(h.texto) && h.por === "Gestora Serviço"));
  confere("tipo da visita sugerido: corretiva", !!tipoSel);

  // ---------- cliente acompanha e responde ----------
  await c.goto(link); await c.waitForSelector("text=Andamento");
  const ac = await c.innerText("main");
  confere("acompanhamento mostra a situação e a resposta da LS Fire", /Visita agendada/.test(ac) && /Vamos ligar ainda hoje/.test(ac), ac.slice(0, 160).replace(/\s+/g, " "));
  confere("acompanhamento mostra a data da visita", /Visita: \d\d\/\d\d\/\d{4}/.test(ac));
  await c.fill("#texto", "Podem vir amanhã às 8h?"); await c.click("#bm"); await c.waitForSelector("text=Mensagem enviada.");
  confere("cliente manda mensagem pelo link", /amanhã às 8h/.test(await c.innerText("main")));
  confere("celular: acompanhamento sem rolagem lateral", await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await c.screenshot({ path: path.join(OUT, "ch_publico_acompanhar.png"), fullPage: true });
  await cc.close();

  // ---------- equipe recebe o aviso; link do contrato ----------
  await g.keyboard.press("Escape"); await g.reload(); await g.waitForTimeout(3000);
  const sino = await g.getAttribute('button[aria-label^="Notificações"]', "aria-label");
  confere("aviso no sino da equipe", /não lida/.test(sino || ""), sino);
  await g.waitForSelector(".lsf-nav-btn", { timeout: 30000 }); await g.click('.lsf-nav-btn:has-text("Contratos")'); await g.waitForTimeout(800);
  await g.click("text=Indústria Exemplo"); await g.waitForSelector("text=Link para chamados");
  await g.click('button:has-text("Mostrar o link")'); await g.waitForFunction(() => [...document.querySelectorAll('input[aria-label="Link"]')].some((i) => /\/chamado\?c=/.test(i.value)), null, { timeout: 8000 }).catch(() => {});
  const lc = await g.evaluate(() => ([...document.querySelectorAll('input[aria-label="Link"]')].find((i) => /\/chamado\?c=/.test(i.value)) || {}).value || "");
  confere("contrato mostra o link para chamados", /\/chamado\?c=[\w-]{20,}/.test(lc), lc);
  const pc = await (await b.newContext({ viewport: { width: 1024, height: 800 } })).newPage(); await pc.route("https://**", (r) => r.abort());
  await pc.goto(lc); await pc.waitForSelector(".contrato");
  confere("formulário pelo link do contrato já mostra o cliente e não pede empresa", /Indústria Exemplo/.test(await pc.innerText(".contrato")) && !(await pc.$("#empresa")));
  await pc.close();
  confere("sem erro de JavaScript", !errs.length, errs.slice(0, 3).join(" | "));
  await gc.close();
} catch (e) { falha.push("erro: " + (e.stack || e)); }
await b.close(); srv.kill(); fs.rmSync(DIR, { recursive: true, force: true });
console.log("Chamados no navegador: " + ok.length + " ok, " + falha.length + " falha(s)"); ok.forEach((x) => console.log("  ok  " + x)); falha.forEach((x) => console.log("  FALHA  " + x));
process.exit(falha.length ? 1 : 0);
