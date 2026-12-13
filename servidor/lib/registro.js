// Registro de acessos: quem entrou, quem errou a senha, bloqueios, saídas, troca de senha, verificação em duas etapas e
// o que o administrador fez. Uma linha JSON por evento em data/acessos.jsonl (permissão 600). Passando de 5 MB o arquivo
// vira acessos-<data>.jsonl e começa outro; ficam os 24 mais recentes. Nunca grava senha, código nem token.
import fs from "fs";
import path from "path";

const MAX_BYTES = 5 * 1024 * 1024, MANTER = 24;
export const NOME_EVENTO = {
  login_ok: "Entrou", login_falhou: "Senha errada ou login inexistente", login_bloqueado: "Bloqueado por tentativas", login_inativo: "Usuário desativado tentou entrar",
  "2fa_pedido": "Senha certa, pediu o código", "2fa_ok": "Código certo", "2fa_falhou": "Código errado", "2fa_recuperacao": "Entrou com código de recuperação",
  "2fa_ativado": "Ativou as duas etapas", "2fa_desativado": "Desativou as duas etapas", "2fa_codigos": "Gerou novos códigos de recuperação",
  "2fa_desligado_admin": "Administrador desligou as duas etapas", "2fa_redefinido_ti": "TI redefiniu as duas etapas no servidor",
  logout: "Saiu", senha_trocada: "Trocou a senha", senha_troca_falhou: "Errou a senha atual ao trocar",
  usuario_criado: "Usuário criado", usuario_alterado: "Usuário alterado", backup_manual: "Backup manual", exportacao: "Exportação completa",
  importacao: "Backup do Pricer importado", link_chamado: "Link de chamado do contrato gerado", acesso_negado: "Tentou área de administrador",
};

export function criarRegistro(dataDir) {
  const ARQ = path.join(dataDir, "acessos.jsonl");
  function gira() {
    try {
      if (fs.statSync(ARQ).size < MAX_BYTES) return;
      fs.renameSync(ARQ, path.join(dataDir, "acessos-" + new Date().toISOString().replace(/[:.]/g, "-") + ".jsonl"));
      const velhos = fs.readdirSync(dataDir).filter((f) => /^acessos-.*\.jsonl$/.test(f)).sort();
      for (const f of velhos.slice(0, Math.max(0, velhos.length - MANTER))) fs.rmSync(path.join(dataDir, f), { force: true });
    } catch { /* ainda não existe */ }
  }
  const txt = (v, n) => (v == null ? undefined : String(v).replace(/[\r\n]+/g, " ").slice(0, n));
  // req (opcional): de onde e de qual navegador
  function registrar(tipo, dados = {}, req) {
    const r = { em: new Date().toISOString(), tipo };
    for (const [k, n] of [["login", 60], ["userId", 40], ["nome", 80], ["por", 80], ["detalhe", 300]]) { const v = txt(dados[k], n); if (v) r[k] = v; }
    if (req) { r.ip = txt(req.ip, 64); const ua = txt(req.headers && req.headers["user-agent"], 160); if (ua) r.ua = ua; }
    try { gira(); fs.appendFileSync(ARQ, JSON.stringify(r) + "\n", { mode: 0o600 }); } catch (e) { console.error("  [registro] não gravou:", e.message); }
  }
  // os mais recentes primeiro, com filtro; lê o arquivo atual e, se precisar, os anteriores
  function ler({ limite = 300, tipo = "", login = "", ip = "", desde = "", ate = "" } = {}) {
    const arquivos = [ARQ].concat(fs.readdirSync(dataDir).filter((f) => /^acessos-.*\.jsonl$/.test(f)).sort().reverse().map((f) => path.join(dataDir, f)));
    const out = []; const L = Math.min(Math.max(Number(limite) || 300, 1), 5000);
    const tipos = String(tipo || "").split(",").filter(Boolean);
    for (const a of arquivos) {
      let linhas; try { linhas = fs.readFileSync(a, "utf-8").split("\n"); } catch { continue; }
      for (let i = linhas.length - 1; i >= 0 && out.length < L; i--) {
        if (!linhas[i]) continue; let r; try { r = JSON.parse(linhas[i]); } catch { continue; }
        if (tipos.length && !tipos.includes(r.tipo)) continue;
        if (login && !String(r.login || "").toLowerCase().includes(String(login).toLowerCase()) && !String(r.por || "").toLowerCase().includes(String(login).toLowerCase())) continue;
        if (ip && !String(r.ip || "").includes(ip)) continue;
        if (desde && r.em < desde) continue; if (ate && r.em > ate) continue;
        out.push(r);
      }
      if (out.length >= L) break;
    }
    return out;
  }
  return { registrar, ler, ARQ };
}
