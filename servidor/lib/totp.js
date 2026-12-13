// Verificação em duas etapas: código de 6 dígitos que muda a cada 30 s (TOTP, RFC 6238), o mesmo do Google Authenticator,
// Microsoft Authenticator e similares. Só node:crypto, sem dependência.
import crypto from "crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf) {
  let bits = 0, valor = 0, out = "";
  for (const b of buf) { valor = (valor << 8) | b; bits += 8; while (bits >= 5) { out += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(valor << (5 - bits)) & 31];
  return out;
}
export function deBase32(s) {
  const limpo = String(s || "").toUpperCase().replace(/[^A-Z2-7]/g, ""); let bits = 0, valor = 0; const out = [];
  for (const c of limpo) { valor = (valor << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const novoSegredo = () => base32(crypto.randomBytes(20)); // 160 bits, o recomendado para SHA-1
export const PASSO_MS = 30000;
export function codigo(segredo, passo) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(passo));
  const h = crypto.createHmac("sha1", deBase32(segredo)).update(c).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, "0");
}
// confere o código aceitando 30 s de relógio adiantado ou atrasado; um código já usado não vale de novo
// (ultimoPasso). Devolve o passo usado ou null.
export function verificar(segredo, digitado, agoraMs = Date.now(), ultimoPasso = -1) {
  const d = String(digitado || "").replace(/\D/g, ""); if (d.length !== 6 || !segredo) return null;
  const p = Math.floor(agoraMs / PASSO_MS);
  for (const k of [p, p - 1, p + 1]) {
    if (k <= ultimoPasso) continue;
    const a = Buffer.from(codigo(segredo, k)), b = Buffer.from(d);
    if (crypto.timingSafeEqual(a, b)) return k;
  }
  return null;
}
export const uriOtp = (segredo, conta, emissor = "LS Fire") =>
  `otpauth://totp/${encodeURIComponent(emissor)}:${encodeURIComponent(conta)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=30`;
// códigos de recuperação: 10 de uso único, 10 caracteres (xxxxx-xxxxx). No disco só fica o SHA-256.
export const normalizaRecuperacao = (c) => String(c || "").toLowerCase().replace(/[^0-9a-z]/g, "");
export function novosCodigosRecuperacao(n = 10) {
  const lista = []; for (let i = 0; i < n; i++) { const h = crypto.randomBytes(5).toString("hex"); lista.push(h.slice(0, 5) + "-" + h.slice(5)); }
  return lista;
}
export const hashRecuperacao = (c) => crypto.createHash("sha256").update("lsf-rec:" + normalizaRecuperacao(c)).digest("hex");
