// Emergência: o (único) administrador perdeu o celular e os códigos de recuperação.
// Rode NA MÁQUINA DO SERVIDOR, com o serviço PARADO (senão ele grava por cima):
//   systemctl stop lsfire
//   node tools/redefinir-2fa.mjs <login>            (DATA_DIR=/caminho/data se os dados não estiverem em ./data)
//   systemctl start lsfire
// Desliga as duas etapas desse login e encerra as sessões dele. No próximo acesso, se for administrador, o sistema pede
// para configurar de novo. Fica no registro de acessos (data/acessos.jsonl) como "TI redefiniu as duas etapas".
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(AQUI, "..", "data");
const login = String(process.argv[2] || "").trim().toLowerCase();
if (!login) { console.error("Uso: node tools/redefinir-2fa.mjs <login>"); process.exit(1); }
const ARQ = path.join(DATA_DIR, "usuarios.json"), ARQ_SS = path.join(DATA_DIR, "sessoes.json");
let db; try { db = JSON.parse(fs.readFileSync(ARQ, "utf-8")); } catch (e) { console.error("Não consegui ler " + ARQ + ": " + e.message); process.exit(1); }
const u = (db.usuarios || []).find((x) => x.login === login);
if (!u) { console.error('Login "' + login + '" não existe em ' + ARQ); process.exit(1); }
if (!u.dois && !u.doisPendente) { console.log('O login "' + login + '" já está sem as duas etapas. Nada a fazer.'); process.exit(0); }
delete u.dois; delete u.doisPendente; u.alteradoEm = new Date().toISOString(); u.alteradoPor = "TI (redefinir-2fa)";
const tmp = ARQ + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 }); fs.renameSync(tmp, ARQ);
try { const ss = JSON.parse(fs.readFileSync(ARQ_SS, "utf-8")); for (const [k, s] of Object.entries(ss.sessoes || {})) if (s && s.userId === u.id) delete ss.sessoes[k]; fs.writeFileSync(ARQ_SS, JSON.stringify(ss), { mode: 0o600 }); } catch { /* sem sessões */ }
fs.appendFileSync(path.join(DATA_DIR, "acessos.jsonl"), JSON.stringify({ em: new Date().toISOString(), tipo: "2fa_redefinido_ti", login, userId: u.id, por: "TI no servidor (" + os.userInfo().username + ")" }) + "\n", { mode: 0o600 });
console.log('Duas etapas desligadas para "' + login + '". Inicie o serviço de novo; no próximo acesso a pessoa configura outra vez.');
