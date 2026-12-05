// Karta rasmidan ma'lumotlarni o'qish (Claude Vision).
// Rasm hech qayerda saqlanmaydi, bazaga hech narsa yozilmaydi - faqat o'qilgan maydonlar qaytariladi.
// Kalit: Railway Variables -> ANTHROPIC_API_KEY.
const sdk = require('@anthropic-ai/sdk');

const Anthropic = sdk.default || sdk.Anthropic || sdk;
const MODEL = process.env.CARD_OCR_MODEL || 'claude-opus-5-5';
const TYPES = ['HUMO', 'UZCARD', 'KZT', 'VISA', 'MASTERCARD'];
const FIELDS = ['type', 'bankName', 'number', 'expiryDate', 'cardHolderName'];

let client = null;
const getClient = () => {
  if (!process.env.ANTHROPIC_API_KEY) {
    const e = new Error('ANTHROPIC_API_KEY sozlanmagan (Railway Variables ga qo\'shing)');
    e.status = 503;
    throw e;
  }
  if (!client) client = new Anthropic({ maxRetries: 2, timeout: 90 * 1000 });
  return client;
};

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cards'],
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'bankName', 'number', 'expiryDate', 'cardHolderName', 'uncertain'],
        properties: {
          type: { type: 'string', enum: [...TYPES, ''] },
          bankName: { type: 'string' },
          number: { type: 'string' },
          expiryDate: { type: 'string' },
          cardHolderName: { type: 'string' },
          uncertain: { type: 'array', items: { type: 'string', enum: FIELDS } },
        },
      },
    },
  },
};

const systemPrompt = (banks) => `You read bank payment cards from photos for an internal card registry in Uzbekistan.
The photo may contain one card or several cards. Return every card whose front side is visible, in reading order (left to right, top to bottom).

For each card:
- number: all digits of the card number exactly as printed or embossed, digits only, no spaces. Read each digit carefully; embossed digits with glare are easy to confuse (1/7, 3/8, 5/6, 0/8). Never guess a digit you cannot see - if any digit is unreadable, still return the digits you can read and add "number" to uncertain.
- expiryDate: the validity date as MM/YY (for example 09/28). If the card prints MM/YYYY, convert it. Not the "member since" or issue date.
- cardHolderName: the holder's name exactly as printed in Latin letters, keeping its word order. Empty string if the card has no printed name.
- type: the payment network from the logo or number: HUMO (numbers starting 9860), UZCARD (8600 or 5614), VISA (4...), MASTERCARD (5... or 2...), KZT for Kazakh tenge cards. Empty string if unknown.
- bankName: the issuing bank. If it matches one of these names, return that name exactly as written here: ${banks.join('; ')}. Otherwise return the bank name as printed, or an empty string.
- uncertain: names of fields you are not fully sure about.

Ignore the back side of cards: never return a CVV/CVC code, a signature, or anything from the magnetic stripe side. If the image has no card front, return an empty cards list.`;

// Luhn tekshiruvi: karta raqamidagi bitta xato raqamni ham ushlaydi
const luhnOk = (digits) => {
  if (!/^\d{12,19}$/.test(digits)) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = Number(digits[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
};

// BIN (birinchi raqamlar) bo'yicha karta turi
const typeFromBin = (digits) => {
  if (/^9860/.test(digits)) return 'HUMO';
  if (/^(8600|5614)/.test(digits)) return 'UZCARD';
  if (/^4/.test(digits)) return 'VISA';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'MASTERCARD';
  return '';
};

const groupDigits = (digits) => digits.replace(/(\d{4})(?=\d)/g, '$1 ');

const normalizeExpiry = (raw) => {
  const d = String(raw || '').replace(/\D/g, '');
  let mm;
  let yy;
  if (d.length === 4) [mm, yy] = [d.slice(0, 2), d.slice(2)];
  else if (d.length === 6) [mm, yy] = [d.slice(0, 2), d.slice(4)];
  else return { value: '', ok: false };
  const ok = Number(mm) >= 1 && Number(mm) <= 12;
  return { value: `${mm}/${yy}`, ok };
};

const normalizeCard = (c) => {
  const digits = String(c.number || '').replace(/\D/g, '');
  const uncertain = new Set((c.uncertain || []).filter((f) => FIELDS.includes(f)));
  const ok = luhnOk(digits);
  if (!ok) uncertain.add('number');
  const exp = normalizeExpiry(c.expiryDate);
  if (!exp.ok) uncertain.add('expiryDate');
  const binType = typeFromBin(digits);
  let type = TYPES.includes(c.type) ? c.type : '';
  if (binType && type && binType !== type && type !== 'KZT') {
    // Logotip va raqam boshqa-boshqa turni ko'rsatsa, raqamga ishonamiz, lekin belgilab qo'yamiz
    uncertain.add('type');
    type = binType;
  }
  if (!type) type = binType;
  return {
    type,
    bankName: String(c.bankName || '').trim(),
    number: groupDigits(digits),
    digits,
    expiryDate: exp.value,
    cardHolderName: String(c.cardHolderName || '').replace(/\s+/g, ' ').trim().toUpperCase(),
    luhnOk: ok,
    uncertain: [...uncertain],
  };
};

async function ask(image, mediaType, banks, effort) {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort, format: { type: 'json_schema', schema: SCHEMA } },
    system: systemPrompt(banks),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: 'Read every card front in this photo.' },
        ],
      },
    ],
  });
  if (response.stop_reason === 'refusal') {
    const e = new Error('Rasmni o\'qib bo\'lmadi (model rad etdi)');
    e.status = 422;
    throw e;
  }
  if (response.stop_reason === 'max_tokens') {
    const e = new Error('Rasmda kartalar juda ko\'p, kamroq karta bilan qayta urinib ko\'ring');
    e.status = 422;
    throw e;
  }
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const parsed = JSON.parse(text);
  return (parsed.cards || []).map(normalizeCard).filter((c) => c.digits.length >= 4);
}

// Rasmdagi barcha kartalarni o'qiydi. Shubhali raqam bo'lsa, bir marta chuqurroq qayta o'qiydi.
async function readCards({ image, mediaType, banks }) {
  let cards = await ask(image, mediaType, banks, 'high');
  if (cards.some((c) => !c.luhnOk || c.uncertain.includes('number'))) {
    const again = await ask(image, mediaType, banks, 'xhigh');
    // Qayta o'qishda Luhn to'g'ri chiqqan kartalarni olamiz
    if (again.length >= cards.length && again.filter((c) => c.luhnOk).length >= cards.filter((c) => c.luhnOk).length) {
      cards = again;
    }
  }
  return cards;
}

const masked = (digits) => `**** ${String(digits).slice(-4)}`;

module.exports = { readCards, luhnOk, typeFromBin, masked, Anthropic };
