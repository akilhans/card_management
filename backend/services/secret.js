const crypto = require('crypto');

// Telegram seans kaliti bazada SHIFRLANGAN holda saqlanadi (AES-256-GCM).
// Kalit: TG_SESSION_SECRET (bo'lmasa JWT_SECRET). Kalit o'zgarsa, akkauntlarni qayta ulash kerak bo'ladi.
const key = () => {
  const s = process.env.TG_SESSION_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error('TG_SESSION_SECRET (yoki JWT_SECRET) sozlanmagan');
  return crypto.createHash('sha256').update(String(s)).digest();
};

function encrypt(text) {
  if (text === null || text === undefined || text === '') return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

function decrypt(payload) {
  if (!payload) return '';
  const [iv, tag, data] = String(payload).split('.').map((p) => Buffer.from(p, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };
