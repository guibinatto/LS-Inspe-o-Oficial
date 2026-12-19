// Navegador (Playwright) com a política de conteúdo (CSP) ligada: nada do app pode ser bloqueado.
// - administrador: entra, troca a senha, ativa as duas etapas pela tela (QR code + código) e guarda os códigos;
// - Pricer: proposta de exemplo, PDF da proposta, memorial em PDF e em Excel, leitura de PDF (pdf.js) e de imagem (OCR,
//   tesseract com WebAssembly), com as bibliotecas servidas no lugar do CDN a partir de pricer/tools/testes/libs;
// - Serviço de campo dentro do Pricer; página pública de chamado com foto;
// - sai e entra de novo pedindo o código.
// Conta as violações de três jeitos: evento no navegador, mensagem no console e aviso recebido pelo servidor (/api/csp).
import { spawn, execSync } from "child_process";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { codigo, PASSO_MS } from "../lib/totp.js";

const require = createRequire(import.meta.url);
const { chromium } = require(execSync("npm root -g").toString().trim() + "/playwright");
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const L = path.join(AQUI, "..", "..", "pricer", "tools", "testes", "libs") + "/";
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "lsf-csp-"));
const PORTA = 19000 + Math.floor(Math.random() * 1000), BASE = "http://127.0.0.1:" + PORTA;
const OUT = process.env.CAPTURAS || "";
const ok = [], falha = []; const confere = (n, c, d) => (c ? ok : falha).push(n + (d !== undefined ? " (" + d + ")" : ""));
const srv = spawn(process.execPath, [path.join(AQUI, "..", "server.js")], { env: Object.assign({}, process.env, { DATA_DIR: DIR, PORT: String(PORTA), ADMIN_SENHA_INICIAL: "Inicial123", BACKUP_INTERVAL_HORAS: "0", COOKIE_SECURE: "0" }), stdio: "ignore" });
const espera = async () => { for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + "/api/health")).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); } throw new Error("servidor não subiu"); };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");

const b = await chromium.launch(); const errs = [], cspConsole = [];
try {
  await espera();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  // bibliotecas do CDN servidas da pasta de testes (o endereço continua o do CDN: é ele que a CSP confere)
  await ctx.route("https://cdnjs.cloudflare.com/**", (r) => { const u = r.request().url(); const f = u.endsWith("pdf.min.js") ? "pdfjs-dist-3.11.174/build/pdf.min.js" : u.endsWith("pdf.worker.min.js") ? "pdfjs-dist-3.11.174/build/pdf.worker.min.js" : /jspdf\.umd/.test(u) ? "jspdf-2.5.1/dist/jspdf.umd.min.js" : /autotable/.test(u) ? "jspdf-autotable-3.8.2/dist/jspdf.plugin.autotable.min.js" : /exceljs/.test(u) ? "exceljs-4.4.0/dist/exceljs.min.js" : null;
    return f && fs.existsSync(L + f) ? r.fulfill({ path: L + f, contentType: "text/javascript", headers: { "Access-Control-Allow-Origin": "*" } }) : r.abort(); });
  await ctx.route("https://cdn.jsdelivr.net/npm/**", (r) => { const u = r.request().url().replace("https://cdn.jsdelivr.net/npm/", ""); const f = u.replace(/^tesseract\.js@5\.1\.1\//, "tesseract.js-5.1.1/").replace(/^tesseract\.js-core@5\.1\.1\//, "tesseract.js-core-5.1.1/").replace(/^@tesseract\.js-data\/([a-z]+)@1\.0\.0\//, "tesseract.js-data-$1-1.0.0/");
    if (!fs.existsSync(L + f)) return r.abort(); return r.fulfill({ path: L + f, contentType: /\.wasm$/.test(f) ? "application/wasm" : /\.gz$/.test(f) ? "application/gzip" : "text/javascript", headers: { "Access-Control-Allow-Origin": "*" } }); });
  await ctx.route(/brasilapi|cnpj\.ws|fonts\.googleapis/, (r) => r.abort());
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI + " " + (e.sample || ""))); });
  const p = await ctx.newPage(); p.on("dialog", (d) => d.accept());
  const ouve = (pg, nome) => { pg.on("pageerror", (e) => errs.push(nome + ": " + e.message)); pg.on("console", (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) cspConsole.push(nome + ": " + m.text().slice(0, 200)); }); };
  ouve(p, "pricer");

  // ---------- entrada + duas etapas pela tela ----------
  await p.goto(BASE + "/login"); await p.fill("#login", "admin"); await p.fill("#senha", "Inicial123"); await p.click("#bEntrar");
  await p.waitForSelector("#fTroca:not([hidden])"); await p.fill("#nova", "AdminForte99"); await p.fill("#nova2", "AdminForte99"); await p.click("#bTroca");
  await p.waitForSelector("#fAtivar:not([hidden])"); await p.waitForSelector("#qr svg", { timeout: 10000 });
  const box = await (await p.$("#qr svg")).boundingBox();
  confere("tela de ativação mostra o QR code", box && box.width > 100 && box.height > 100);
  const chave = (await p.textContent("#chave")).replace(/\s+/g, "");
  confere("tela de ativação mostra a chave", /^[A-Z2-7]{32}$/.test(chave), chave.length);
  if (OUT) await p.screenshot({ path: path.join(OUT, "dois_ativar.png") });
  const p0 = Math.floor(Date.now() / PASSO_MS);
  await p.fill("#codigoAtivar", codigo(chave, p0)); await p.click("#bAtivar");
  await p.waitForSelector("#fCodigos:not([hidden])");
  const cods = await p.$$eval("#listaCodigos span", (x) => x.map((e) => e.textContent));
  confere("depois de ativar: 10 códigos de recuperação na tela", cods.length === 10);
  confere("Continuar só depois de marcar 'Guardei'", await p.isDisabled("#bContinuar"));
  if (OUT) await p.screenshot({ path: path.join(OUT, "dois_codigos.png") });
  await p.check("#guardei"); await p.click("#bContinuar");
  await p.waitForFunction(() => document.querySelector("#nav"), null, { timeout: 30000 });
  confere("entrou no Pricer com as duas etapas ativas", new URL(p.url()).pathname === "/");

  // ---------- Pricer: proposta, PDF, memorial em PDF e Excel ----------
  await p.click("#bNew"); await p.click("#mExample"); await p.waitForTimeout(800); await p.click("#bSave"); await p.waitForTimeout(800);
  await p.click('[data-view="proposta"]'); await p.click('[data-step="6"]'); await p.waitForTimeout(600);
  let d = p.waitForEvent("download", { timeout: 120000 }); await p.click("[data-pcgerar]"); const pdfProposta = await d.catch(() => null);
  confere("PDF da proposta gerado (jsPDF do CDN)", !!pdfProposta);
  const ARQ_PDF = path.join(DIR, "proposta.pdf"); if (pdfProposta) await pdfProposta.saveAs(ARQ_PDF);
  d = p.waitForEvent("download", { timeout: 120000 }); await p.click('[data-doc="memorial"]'); confere("memorial em PDF", !!(await d.catch(() => null)));
  d = p.waitForEvent("download", { timeout: 120000 }); await p.click('[data-doc="memorialxlsx"]'); confere("memorial em Excel (ExcelJS do CDN)", !!(await d.catch(() => null)));
  // ---------- leitura de PDF (pdf.js com worker) e de imagem (OCR com WebAssembly) ----------
  if (fs.existsSync(ARQ_PDF)) {
    const b64 = fs.readFileSync(ARQ_PDF).toString("base64");
    const r = await p.evaluate(async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      try { const x = await window.PricerLeitor.ler(new File([u], "proposta.pdf", { type: "application/pdf" })); return "ok " + JSON.stringify(x).length; } catch (e) { return "erro " + e.message; } }, b64);
    confere("leitura de PDF (pdf.js do CDN)", /^ok/.test(r), r.slice(0, 120));
  }
  const ocr = await p.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 900; c.height = 220; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#000"; g.font = "bold 64px Arial"; g.fillText("BOMBA 1250 GPM", 40, 130);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    try { const x = await Promise.race([window.PricerLeitor.ler(new File([blob], "foto.png", { type: "image/png" })), new Promise((_, rej) => setTimeout(() => rej(new Error("passou de 4 min")), 240000))]); return "ok " + JSON.stringify(x).slice(0, 200); }
    catch (e) { return "erro " + e.message; }
  });
  confere("leitura de imagem (OCR: tesseract + WebAssembly)", /^ok/.test(ocr), ocr.slice(0, 200));

  // ---------- Serviço de campo dentro do Pricer ----------
  await p.evaluate(() => { const b = document.querySelector('#navServico [data-view="servico"]'); if (b) b.click(); });
  const fr = await (await p.waitForSelector("#svcHost iframe", { timeout: 20000 })).contentFrame();
  await fr.waitForFunction(() => /Painel|Chamados/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  confere("Serviço de campo abre dentro do Pricer com a CSP", /Painel|Chamados/.test(await fr.evaluate(() => document.body.innerText)));
  await fr.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /Chamados/.test(x.innerText)); if (b) b.click(); }); await p.waitForTimeout(600);

  // ---------- página pública de chamado ----------
  const c = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage();
  await c.context().addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI)); });
  ouve(c, "chamado");
  await c.goto(BASE + "/chamado"); await c.waitForSelector("#f");
  await c.fill("#nome", "Ana"); await c.fill("#telefone", "47 99999-0000"); await c.fill("#empresa", "Fábrica X"); await c.fill("#descricao", "Bomba não parte no teste semanal.");
  await c.setInputFiles("#arq", { name: "foto.png", mimeType: "image/png", buffer: PNG }); await c.waitForSelector("#fotos img");
  await c.click("#enviar"); await c.waitForSelector("text=Chamado aberto", { timeout: 15000 });
  confere("chamado público com foto funciona com a CSP", true);
  const vC = await c.evaluate(() => window.__csp); confere("página de chamado sem violação", vC.length === 0, vC.join(" | "));

  // ---------- sai e entra de novo: pede o código ----------
  const vP = await p.evaluate(() => window.__csp); const vF = await fr.evaluate(() => window.__csp || []);
  confere("Pricer sem violação de CSP", vP.length === 0, vP.slice(0, 3).join(" | "));
  confere("Serviço de campo sem violação de CSP", vF.length === 0, vF.slice(0, 3).join(" | "));
  await p.evaluate(() => window.LSF.sair()); await p.waitForURL(/\/login/);
  await p.fill("#login", "admin"); await p.fill("#senha", "AdminForte99"); await p.click("#bEntrar");
  await p.waitForSelector("#fCodigo:not([hidden])");
  confere("com as duas etapas, o login pede o código", true);
  if (OUT) await p.screenshot({ path: path.join(OUT, "dois_codigo.png") });
  await p.fill("#codigo", "000000"); await p.click("#bCodigo"); await p.waitForTimeout(400);
  confere("código errado: mensagem na tela", /incorreto/i.test(await p.textContent("#eCodigo")));
  await p.fill("#codigo", codigo(chave, Math.floor(Date.now() / PASSO_MS) + 1)); await p.click("#bCodigo");
  await p.waitForFunction(() => document.querySelector("#nav"), null, { timeout: 30000 }).catch(() => {});
  confere("código certo: entra no Pricer", new URL(p.url()).pathname === "/");
  // o administrador vê o registro de acessos
  const reg = await p.evaluate(() => fetch("/api/admin/acessos?limite=50").then((r) => r.json()));
  confere("registro com a ativação, as entradas e o código errado", ["2fa_ativado", "2fa_ok", "2fa_falhou", "logout"].every((t) => reg.eventos.some((e) => e.tipo === t)));
  await p.evaluate(() => { const b = document.querySelector('[data-go="config"][data-gv="acessos"]'); if (b) b.click(); }); await p.waitForTimeout(1500);
  const txtReg = await p.evaluate(() => (document.getElementById("rgBody") || {}).innerText || "");
  confere("tela de Configurações mostra o registro de acessos", /Ativou as duas etapas/.test(txtReg) && /Código errado/.test(txtReg), txtReg.slice(0, 120));
  if (OUT) { const el = await p.$("#lsfReg"); if (el) { await el.scrollIntoViewIfNeeded(); await el.screenshot({ path: path.join(OUT, "registro.png") }); } }
  await new Promise((r) => setTimeout(r, 800));
  const cspSrv = fs.existsSync(path.join(DIR, "csp.jsonl")) ? fs.readFileSync(path.join(DIR, "csp.jsonl"), "utf8").trim() : "";
  confere("servidor não recebeu aviso de violação", !cspSrv, cspSrv.slice(0, 300));
  confere("console sem bloqueio de CSP", !cspConsole.length, cspConsole.slice(0, 3).join(" | "));
  confere("sem erro de JavaScript", !errs.length, errs.slice(0, 3).join(" | "));
} catch (e) { falha.push("erro: " + (e.stack || e)); }
await b.close(); srv.kill(); fs.rmSync(DIR, { recursive: true, force: true });
console.log("CSP e duas etapas no navegador: " + ok.length + " ok, " + falha.length + " falha(s)"); ok.forEach((x) => console.log("  ok  " + x)); falha.forEach((x) => console.log("  FALHA  " + x));
process.exit(falha.length ? 1 : 0);
