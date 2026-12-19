// E-mail do servidor (chamados): SMTP configurado no .env. Sem SMTP_HOST o envio fica desligado e cada tentativa fica
// registrada como "não enviado" em data/emails.jsonl, para o TI e o gestor saberem o que deixou de sair.
import fs from "fs";
import path from "path";
import nodemailer from "nodemailer";

const EMAIL_OK = /^[^\s@<>,;"']{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/;
export const emailValido = (e) => typeof e === "string" && EMAIL_OK.test(e.trim());
// lista "a@x.com, b@y.com" → só os endereços válidos, sem repetir
export const listaEmails = (s) => [...new Set(String(s || "").split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(emailValido))];

export function criarEmail(dataDir, env = process.env) {
  const host = String(env.SMTP_HOST || "").trim();
  const porta = Number(env.SMTP_PORT || 587);
  const seguro = env.SMTP_SECURE === "1" || (env.SMTP_SECURE == null && porta === 465);
  const remetente = String(env.SMTP_FROM || env.SMTP_USER || "").trim();
  const ligado = !!host && emailValido(remetente.replace(/^.*<([^>]+)>\s*$/, "$1"));
  const LOG = path.join(dataDir, "emails.jsonl");
  const transporte = ligado ? nodemailer.createTransport({
    host, port: porta, secure: seguro,
    auth: env.SMTP_USER ? { user: String(env.SMTP_USER), pass: String(env.SMTP_PASS || "") } : undefined,
    // só para o teste com servidor SMTP falso na própria máquina; em produção o certificado é sempre conferido
    tls: env.SMTP_TLS_INSEGURO === "1" ? { rejectUnauthorized: false } : undefined,
    ignoreTLS: env.SMTP_SEM_TLS === "1",
    disableFileAccess: true, disableUrlAccess: true,
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  }) : null;
  const registra = (r) => { try { fs.appendFileSync(LOG, JSON.stringify(r) + "\n", { mode: 0o600 }); } catch { /* sem disco: segue */ } };

  // envia sem travar quem chamou; devolve { enviado, motivo }
  async function enviar({ para, assunto, texto, html, responderPara }) {
    const dest = (Array.isArray(para) ? para : [para]).filter(emailValido);
    const base = { em: new Date().toISOString(), para: dest, assunto: String(assunto || "").slice(0, 200) };
    if (!dest.length) { registra({ ...base, enviado: false, motivo: "sem destinatário válido" }); return { enviado: false, motivo: "sem destinatário" }; }
    if (!ligado) { registra({ ...base, enviado: false, motivo: "SMTP não configurado" }); return { enviado: false, motivo: "SMTP não configurado no servidor" }; }
    try {
      await transporte.sendMail({ from: remetente, to: dest.join(", "), subject: base.assunto, text: texto, html, replyTo: emailValido(responderPara) ? responderPara : undefined });
      registra({ ...base, enviado: true }); return { enviado: true };
    } catch (e) {
      registra({ ...base, enviado: false, motivo: String(e && e.message || e).slice(0, 200) });
      console.error("  [e-mail] não enviou:", e && e.message);
      return { enviado: false, motivo: "falha no envio" };
    }
  }
  return { ligado, remetente: ligado ? remetente : "", enviar };
}
