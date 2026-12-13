// Usuários e sessões do servidor LS Fire (Pricer + módulo de serviço).
// - Senha: scrypt (node:crypto) com salt aleatório por usuário; comparação em tempo constante.
// - Sessão: token aleatório de 32 bytes no cookie HttpOnly; no disco só fica o SHA-256 do token.
// - Bloqueio: 5 senhas erradas seguidas para o mesmo login travam esse login por 15 minutos.
// - Duas etapas (opcional; obrigatória para administrador, ver server.js): depois da senha certa, um código de 6 dígitos
//   do aplicativo autenticador. Errar o código conta como errar a senha (mesmo bloqueio).
import crypto from "crypto";
import { novoSegredo, verificar, uriOtp, novosCodigosRecuperacao, hashRecuperacao } from "./totp.js";
import fs from "fs";
import path from "path";
import { lerJson, gravadorJson } from "./arquivo.js";
import { NIVEL_PRICER, PERFIS_SERVICO } from "./acesso.js";

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
// bloqueio por senha errada: 5 erros do mesmo endereço travam aquele login só para aquele endereço (quem erra a senha de
// outra pessoa não a tranca para fora); 25 erros somando todos os endereços travam o login para todos (ataque espalhado).
const MAX_FALHAS = 5, MAX_FALHAS_TOTAL = 25, BLOQUEIO_MS = 15 * 60 * 1000;

export function criarUsuarios(dataDir, { sessaoDias = 30, sessaoMaxDias = 90 } = {}) {
  const ARQ_US = path.join(dataDir, "usuarios.json");
  const ARQ_SS = path.join(dataDir, "sessoes.json");
  const db = lerJson(ARQ_US, { usuarios: [] });
  const ss = lerJson(ARQ_SS, { sessoes: {} });
  const gravaUs = gravadorJson(ARQ_US, () => db, 50);
  const gravaSs = gravadorJson(ARQ_SS, () => ss, 1000);
  const falhas = new Map(); // login -> { n, ate }
  const SESSAO_MS = sessaoDias * 24 * 3600 * 1000;
  const SESSAO_MAX_MS = Math.max(sessaoDias, sessaoMaxDias) * 24 * 3600 * 1000; // prazo absoluto: mesmo usada todo dia, a sessão acaba
  const falhasTroca = new Map(); // userId -> { n, ate }: senha atual errada na troca de senha
  const desafios = new Map(); // sha(desafio) -> { userId, ip, ate, n }: senha certa, falta o código (5 minutos, 5 tentativas)
  const DESAFIO_MS = 5 * 60 * 1000, MAX_TENTATIVAS_CODIGO = 5;

  const MAX_SENHA = 256;
  const hashSenha = (senha, salt) => crypto.scryptSync(String(senha).slice(0, MAX_SENHA), Buffer.from(salt, "hex"), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }).toString("hex");
  // no login e na troca de senha a conta roda fora da linha principal (o servidor continua atendendo os outros)
  const hashSenhaAsync = (senha, salt) => new Promise((ok, falha) => crypto.scrypt(String(senha).slice(0, MAX_SENHA), Buffer.from(salt, "hex"), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, (e, k) => (e ? falha(e) : ok(k.toString("hex")))));
  const credencial = (senha) => { const salt = crypto.randomBytes(16).toString("hex"); return { alg: "scrypt", salt, hash: hashSenha(senha, salt) }; };
  const confere = async (u, senha) => {
    if (!u || !u.senha || u.senha.alg !== "scrypt" || typeof senha !== "string") return false;
    const a = Buffer.from(await hashSenhaAsync(senha, u.senha.salt), "hex"), b = Buffer.from(u.senha.hash, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
  const normLogin = (l) => String(l || "").trim().toLowerCase();

  function validarSenha(s) {
    s = String(s || "");
    if (s.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
    if (s.length > MAX_SENHA) return "A senha pode ter no máximo " + MAX_SENHA + " caracteres.";
    if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return "A senha precisa ter letras e números.";
    return "";
  }
  // o que sai do servidor sobre um usuário: nunca senha, segredo das duas etapas nem códigos de recuperação
  function limpo(u) {
    if (!u) return null;
    const { senha, dois, doisPendente, ...resto } = u; return Object.assign(resto, { doisFatores: !!(dois && dois.ativo) });
  }
  const contaFalha = (agora, login, kIp) => {
    const conta = (x, max, k) => { const n = (x && !(x.ate && x.ate <= agora) ? x.n : 0) + 1; falhas.set(k, { n, ate: n >= max ? agora + BLOQUEIO_MS : 0 }); return n >= max; };
    const b1 = conta(falhas.get(kIp), MAX_FALHAS, kIp), b2 = conta(falhas.get(login), MAX_FALHAS_TOTAL, login);
    if (falhas.size > 20000) for (const [k, v] of falhas) if (!v.ate || v.ate <= agora) falhas.delete(k); // não cresce sem fim
    return b1 || b2;
  };
  const novaSessao = (u, agora) => {
    const token = crypto.randomBytes(32).toString("hex");
    ss.sessoes[sha(token)] = { userId: u.id, criada: agora, vista: agora };
    u.ultimoLogin = new Date(agora).toISOString(); gravaUs(); gravaSs();
    return token;
  };
  function validarCampos(d, atual) {
    // tipos conferidos aqui: null, texto no lugar de booleano etc. não passam (ex.: pricer:null tiraria o último administrador)
    if ("pricer" in d && !(typeof d.pricer === "string" && Object.prototype.hasOwnProperty.call(NIVEL_PRICER, d.pricer))) return "Nível do Pricer inválido.";
    if ("servico" in d && !(typeof d.servico === "string" && (d.servico === "nenhum" || (d.servico !== "admin" && Object.prototype.hasOwnProperty.call(PERFIS_SERVICO, d.servico))))) return "Perfil de serviço inválido.";
    if ("ativo" in d && typeof d.ativo !== "boolean") return "Situação inválida.";
    if ("desligar2fa" in d && typeof d.desligar2fa !== "boolean") return "Campo inválido.";
    for (const k of ["nome", "email"]) if (k in d && d[k] != null && typeof d[k] !== "string") return "Campo " + k + " inválido.";
    for (const k of ["tecnicoId", "clienteId"]) if (k in d && d[k] != null && !["string", "number"].includes(typeof d[k])) return "Vínculo inválido.";
    const pricer = d.pricer ?? atual?.pricer ?? "nenhum";
    const servico = d.servico ?? atual?.servico ?? "nenhum";
    if (!(pricer in NIVEL_PRICER)) return "Nível do Pricer inválido.";
    if (servico !== "nenhum" && (servico === "admin" || !PERFIS_SERVICO[servico])) return "Perfil de serviço inválido.";
    if (servico === "cliente" && pricer !== "nenhum") return "Usuário Cliente não pode ter acesso ao Pricer.";
    if (servico === "cliente" && !(d.clienteId ?? atual?.clienteId)) return "Usuário Cliente precisa estar ligado a um contrato.";
    if (pricer === "nenhum" && servico === "nenhum") return "O usuário precisa de acesso a pelo menos um módulo.";
    return "";
  }
  const nAdmins = () => db.usuarios.filter((u) => u.ativo && u.pricer === "admin").length;

  const api = {
    vazio: () => db.usuarios.length === 0,
    lista: () => db.usuarios.map(limpo),
    porId: (id) => db.usuarios.find((u) => u.id === id) || null,
    nomes(ids) { const out = {}; for (const id of ids || []) { const u = api.porId(id); if (u) out[id] = { name: u.nome || u.login }; } return out; },
    validarSenha,
    criar(d, por) {
      const login = normLogin(d.login);
      if (!/^[a-z0-9._-]{3,40}$/.test(login)) throw erro(400, "Login: 3 a 40 caracteres (letras, números, ponto, hífen, sublinhado).");
      if (db.usuarios.some((u) => u.login === login)) throw erro(409, "Já existe um usuário com este login.");
      const e = validarCampos(d) || (typeof d.senha === "string" ? validarSenha(d.senha) : "Informe a senha provisória."); if (e) throw erro(400, e);
      const u = { id: "u" + crypto.randomBytes(6).toString("hex"), login, nome: String(d.nome || login).slice(0, 80), email: String(d.email || "").slice(0, 120),
        pricer: d.pricer || "nenhum", servico: d.servico || "nenhum", tecnicoId: d.tecnicoId ?? null, clienteId: d.clienteId ?? null,
        ativo: true, trocarSenha: d.trocarSenha !== false, senha: credencial(d.senha), criadoEm: new Date().toISOString(), criadoPor: por || null };
      db.usuarios.push(u); gravaUs(); return limpo(u);
    },
    alterar(id, d, por) {
      const u = api.porId(id); if (!u) throw erro(404, "Usuário não encontrado.");
      const e = validarCampos(d, u); if (e) throw erro(400, e);
      const eraAdmin = u.ativo && u.pricer === "admin";
      const vaiSerAdmin = (d.ativo ?? u.ativo) && (d.pricer ?? u.pricer) === "admin";
      if (eraAdmin && !vaiSerAdmin && nAdmins() <= 1) throw erro(400, "Este é o último administrador ativo: crie outro antes de tirar o acesso.");
      for (const k of ["nome", "email", "pricer", "servico", "tecnicoId", "clienteId", "ativo"]) if (d[k] !== undefined) u[k] = d[k];
      // o administrador desliga as duas etapas de alguém que perdeu o celular e os códigos (a pessoa configura de novo)
      if (d.desligar2fa === true && (u.dois || u.doisPendente)) { delete u.dois; delete u.doisPendente; api.encerrarSessoes(u.id); }
      if (d.senha != null && d.senha !== "") { const es = typeof d.senha === "string" ? validarSenha(d.senha) : "Senha inválida."; if (es) throw erro(400, es); u.senha = credencial(d.senha); u.trocarSenha = true; api.encerrarSessoes(u.id); }
      if (d.ativo === false) api.encerrarSessoes(u.id);
      u.alteradoEm = new Date().toISOString(); u.alteradoPor = por || null; gravaUs(); return limpo(u);
    },
    // troca da própria senha: encerra as outras sessões (fica só esta) e conta as tentativas com a senha atual errada
    async trocarSenha(id, atual, nova, tokenAtual) {
      const u = api.porId(id); if (!u) throw erro(404, "Usuário não encontrado.");
      const agora = Date.now(); const f = falhasTroca.get(id);
      if (f && f.ate > agora) throw erro(429, "Muitas tentativas com a senha atual errada. Tente de novo em alguns minutos.");
      if (!(await confere(u, atual))) {
        const n = (f && !(f.ate && f.ate <= agora) ? f.n : 0) + 1; falhasTroca.set(id, { n, ate: n >= MAX_FALHAS ? agora + BLOQUEIO_MS : 0 });
        throw erro(400, "Senha atual incorreta.");
      }
      falhasTroca.delete(id);
      const e = validarSenha(nova); if (e) throw erro(400, e);
      if (atual === nova) throw erro(400, "A senha nova precisa ser diferente da atual.");
      u.senha = credencial(nova); u.trocarSenha = false; u.senhaTrocadaEm = new Date().toISOString(); gravaUs();
      const manter = tokenAtual ? sha(tokenAtual) : null;
      for (const [k, s] of Object.entries(ss.sessoes)) if (s.userId === id && k !== manter) delete ss.sessoes[k];
      gravaSs();
      // a senha inicial deixou de valer: o arquivo com ela não precisa mais existir
      if (u.login === "admin") try { fs.unlinkSync(path.join(dataDir, "SENHA-INICIAL.txt")); } catch { /* já não existia */ }
      return limpo(u);
    },
    async entrar(login, senha, ip) {
      login = normLogin(login); const agora = Date.now();
      if (typeof senha !== "string") senha = "";
      const kIp = login + "|" + String(ip || "?");
      const f = falhas.get(kIp), ft = falhas.get(login);
      if ((f && f.ate > agora) || (ft && ft.ate > agora)) throw erro(429, "Muitas tentativas. Tente de novo em alguns minutos.");
      const u = db.usuarios.find((x) => x.login === login);
      // compara mesmo sem usuário, para não revelar quais logins existem pelo tempo de resposta
      const ok = u ? await confere(u, senha) : (await hashSenhaAsync(senha, "00".repeat(16)), false);
      if (!ok || !u.ativo) {
        const bloqueou = contaFalha(agora, login, kIp);
        throw Object.assign(erro(401, "Login ou senha incorretos."), { motivo: ok && u && !u.ativo ? "inativo" : "senha", bloqueou });
      }
      // com as duas etapas: ainda não entra; devolve um desafio para o código (o bloqueio só zera depois do código certo)
      if (u.dois && u.dois.ativo) {
        const desafio = crypto.randomBytes(24).toString("hex");
        for (const [k, d] of desafios) if (d.ate <= agora) desafios.delete(k);
        desafios.set(sha(desafio), { userId: u.id, ip: String(ip || "?"), ate: agora + DESAFIO_MS, n: 0 });
        return { precisa2fa: true, desafio, usuario: limpo(u) };
      }
      falhas.delete(kIp);
      return { token: novaSessao(u, agora), usuario: limpo(u) };
    },
    // segunda etapa do login: código do aplicativo ou um código de recuperação (que deixa de valer)
    async confirmarCodigo(desafio, digitado, ip) {
      const agora = Date.now(); const k = sha(String(desafio || "")); const d = desafios.get(k);
      if (d && d.ate <= agora) desafios.delete(k);
      // de outro endereço: recusa sem apagar (quem tentasse de fora não derruba o login de quem está entrando)
      if (!d || d.ate <= agora || d.ip !== String(ip || "?")) throw erro(401, "A verificação expirou. Entre de novo com login e senha.");
      const u = api.porId(d.userId); if (!u || !u.ativo || !u.dois || !u.dois.ativo) { desafios.delete(k); throw erro(401, "Entre de novo com login e senha."); }
      const kIp = u.login + "|" + String(ip || "?"); const f = falhas.get(kIp), ft = falhas.get(u.login);
      if ((f && f.ate > agora) || (ft && ft.ate > agora)) { desafios.delete(k); throw Object.assign(erro(429, "Muitas tentativas. Tente de novo em alguns minutos."), { bloqueou: true }); }
      let recuperacao = false;
      const passo = verificar(u.dois.segredo, digitado, agora, u.dois.ultimoPasso ?? -1);
      if (passo != null) u.dois.ultimoPasso = passo;
      else {
        const h = hashRecuperacao(digitado); const i = (u.dois.recuperacao || []).indexOf(h);
        if (String(digitado || "").replace(/[^0-9a-z]/gi, "").length === 10 && i >= 0) { u.dois.recuperacao.splice(i, 1); recuperacao = true; }
        else {
          d.n++; if (d.n >= MAX_TENTATIVAS_CODIGO) desafios.delete(k);
          const bloqueou = contaFalha(agora, u.login, kIp);
          throw Object.assign(erro(401, d.n >= MAX_TENTATIVAS_CODIGO ? "Código incorreto. Entre de novo com login e senha." : "Código incorreto."), { bloqueou, usuario: limpo(u) });
        }
      }
      desafios.delete(k); falhas.delete(kIp);
      return { token: novaSessao(u, agora), usuario: limpo(u), recuperacao, restantes: (u.dois.recuperacao || []).length };
    },
    // ativação: 1) gera o segredo (ainda não vale); 2) a pessoa confirma com um código do aplicativo
    iniciarDois(id) {
      const u = api.porId(id); if (!u) throw erro(404, "Usuário não encontrado.");
      if (u.dois && u.dois.ativo) throw erro(409, "A verificação em duas etapas já está ativa.");
      u.doisPendente = { segredo: novoSegredo(), criado: new Date().toISOString() }; gravaUs();
      return { segredo: u.doisPendente.segredo, uri: uriOtp(u.doisPendente.segredo, u.login) };
    },
    ativarDois(id, digitado) {
      const u = api.porId(id); if (!u || !u.doisPendente) throw erro(400, "Comece de novo a ativação.");
      if (Date.now() - Date.parse(u.doisPendente.criado) > 30 * 60 * 1000) { delete u.doisPendente; gravaUs(); throw erro(400, "A ativação expirou (30 minutos). Comece de novo."); }
      const passo = verificar(u.doisPendente.segredo, digitado);
      if (passo == null) throw erro(400, "Código incorreto. Confira se o relógio do celular está certo e digite o código que aparece agora.");
      const codigos = novosCodigosRecuperacao();
      u.dois = { ativo: true, segredo: u.doisPendente.segredo, desde: new Date().toISOString(), ultimoPasso: passo, recuperacao: codigos.map(hashRecuperacao) };
      delete u.doisPendente; gravaUs();
      return { codigos };
    },
    // desligar a própria: pede a senha e um código (quem pegou a sessão aberta não desliga)
    async desligarDois(id, senha, digitado) {
      const u = api.porId(id); if (!u || !u.dois || !u.dois.ativo) throw erro(400, "A verificação em duas etapas não está ativa.");
      if (!(await confere(u, senha))) throw erro(400, "Senha incorreta.");
      if (verificar(u.dois.segredo, digitado, Date.now(), u.dois.ultimoPasso ?? -1) == null) throw erro(400, "Código incorreto.");
      delete u.dois; gravaUs(); return true;
    },
    novosCodigos(id, digitado) {
      const u = api.porId(id); if (!u || !u.dois || !u.dois.ativo) throw erro(400, "A verificação em duas etapas não está ativa.");
      const passo = verificar(u.dois.segredo, digitado, Date.now(), u.dois.ultimoPasso ?? -1); if (passo == null) throw erro(400, "Código incorreto.");
      const codigos = novosCodigosRecuperacao(); u.dois.recuperacao = codigos.map(hashRecuperacao); u.dois.ultimoPasso = passo; gravaUs();
      return { codigos };
    },
    estadoDois(id) { const u = api.porId(id); return { ativo: !!(u && u.dois && u.dois.ativo), desde: u && u.dois ? u.dois.desde : null, restantes: u && u.dois ? (u.dois.recuperacao || []).length : 0 }; },
    sessao(token) {
      if (!token) return null; const k = sha(token); const s = ss.sessoes[k]; if (!s) return null;
      const agora = Date.now();
      if (agora - s.vista > SESSAO_MS || agora - (s.criada || s.vista) > SESSAO_MAX_MS) { delete ss.sessoes[k]; gravaSs(); return null; }
      const u = api.porId(s.userId); if (!u || !u.ativo) { delete ss.sessoes[k]; gravaSs(); return null; }
      if (agora - s.vista > 60000) { s.vista = agora; gravaSs(); }
      return u;
    },
    sair(token) { if (token) { delete ss.sessoes[sha(token)]; gravaSs(); } },
    encerrarSessoes(userId) { for (const [k, s] of Object.entries(ss.sessoes)) if (s.userId === userId) delete ss.sessoes[k]; gravaSs(); },
    // primeiro uso: cria o administrador com senha aleatória (mostrada uma vez no console e gravada em data/SENHA-INICIAL.txt)
    garantirAdmin() {
      if (db.usuarios.length) return null;
      const senha = process.env.ADMIN_SENHA_INICIAL || (crypto.randomBytes(9).toString("base64url") + "7a");
      const u = api.criar({ login: "admin", nome: "Administrador", pricer: "admin", servico: "nenhum", senha, trocarSenha: true }, "instalação");
      try { fs.writeFileSync(path.join(dataDir, "SENHA-INICIAL.txt"), `login: admin\nsenha: ${senha}\n(troque no primeiro acesso e apague este arquivo)\n`, { mode: 0o600 }); } catch {}
      return { login: u.login, senha };
    },
    gravarJa() { gravaUs.agora(); gravaSs.agora(); },
    // sessões vencidas que ninguém voltou a usar (o arquivo não cresce sem fim)
    limparSessoes() {
      const agora = Date.now(); let n = 0;
      for (const [k, s] of Object.entries(ss.sessoes)) if (!s || agora - s.vista > SESSAO_MS || agora - (s.criada || s.vista) > SESSAO_MAX_MS || !api.porId(s.userId)) { delete ss.sessoes[k]; n++; }
      if (n) gravaSs(); return n;
    },
  };
  return api;
}

export function erro(status, msg) { const e = new Error(msg); e.status = status; return e; }
