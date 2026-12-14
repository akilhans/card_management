// Bot xabaridan karta turi, oxirgi 4 raqam va balansni ajratib oladi.
// Balans yo'q xabar bo'lsa bo'sh ro'yxat qaytaradi (eski balans o'zgarmaydi).
//
// Xabar ko'rinishlari:
//   1) HUMO tranzaksiya:   💳 HUMOCARD *3127   va   💰 250.901,52 UZS
//   2) UZCARD tranzaksiya: 💳 ***2449          va   💵 283 022.76 UZS
//   3) UZCARD "balans" javobi: har karta "💳 Karta: 561468******5183" va "💸 290.92 so'm"
//   4) HUMO "balans" javobi:   har karta "🔹 HUMOCARD *8153" va "💵 1'188.08 UZS"

// Summa belgilaridan keyingi raqam qismi (probel, nuqta, vergul, apostrof bo'lishi mumkin)
const AMOUNT = "(\\d[\\d .,'’\\u00a0]*)";
const amountAfter = (marker, text) => {
  const m = text.match(new RegExp(marker + '[ \\t]*' + AMOUNT));
  return m ? m[1] : null;
};

function parseAmount(s) {
  let t = String(s).replace(/[\s\u00a0'’]/g, '');
  // Oxirgi ajratgichdan keyin 1-2 raqam bo'lsa - u kasr qismi, qolganlari minglik ajratgich:
  // "250.901,52" "283022.76" "1188.08" "1,234.56" "290.92." "250.901"
  t = t.replace(/[.,]+$/, '');
  if (!/^\d/.test(t)) return null;
  const m = t.match(/^(.*?)[.,](\d{1,2})$/);
  const whole = (m ? m[1] : t).replace(/[.,]/g, '');
  const n = Number(m ? `${whole}.${m[2]}` : whole);
  return Number.isFinite(n) ? n : null;
}

// Bot o'zbek (lotin) yoki rus tilida yozishi mumkin: HUMO/ХУМО, UZCARD/УЗКАРД, Karta/Карта
const TYPE_WORD = 'HUMO|UZCARD|ХУМО|УЗКАРД';
const normType = (w) => (/^(HUMO|ХУМО)/i.test(w) ? 'HUMO' : 'UZCARD');
const CARD_LABEL = /💳\s*(?:Karta|Карта|Card)\s*:/i;

// Karta boshidagi raqamlardan turini aniqlaydi
const typeFromPrefix = (p) => {
  const d = String(p || '');
  if (/^9860/.test(d)) return 'HUMO';
  if (/^(8600|5614)/.test(d)) return 'UZCARD';
  return null;
};

// Bitta tranzaksiya xabari
function parseSingle(text) {
  let marker = '💰';
  let raw = amountAfter('💰', text);
  if (raw === null) {
    marker = '💵';
    raw = amountAfter('💵', text);
  }
  if (raw === null) return [];
  const balance = parseAmount(raw);
  if (balance === null) return [];

  const cardLine = (text.match(/💳[^\n]*/) || [text])[0];
  const l4 = cardLine.match(/(\d*)\*+\s*(\d{4})/);
  if (!l4) return [];
  const last4 = l4[2];

  let type = null;
  const t = cardLine.match(new RegExp(TYPE_WORD, 'i'));
  if (t) type = normType(t[0]);
  else type = typeFromPrefix(l4[1]) || (marker === '💵' ? 'UZCARD' : null);

  return [{ type, last4, balance, kind: 'tx' }];
}

// UZCARD "balans" javobi: ko'p karta bitta xabarda
function parseUzcardOverview(text) {
  const out = [];
  const blocks = text.split(CARD_LABEL).slice(1);
  for (const b of blocks) {
    const c = b.match(/(\d*)[*•]+(\d{4})/); // karta boshi (bo'lsa) faqat turini aniqlash uchun
    const raw = amountAfter('💸', b);
    if (!c || raw === null) continue;
    const balance = parseAmount(raw);
    if (balance === null) continue;
    out.push({ type: typeFromPrefix(c[1]), last4: c[2], balance, kind: 'overview' });
  }
  return out;
}

// HUMO "balans" javobi: ko'p karta bitta xabarda
function parseHumoOverview(text) {
  const out = [];
  const blocks = text.split('🔹').slice(1);
  for (const b of blocks) {
    const c = b.match(new RegExp(`(${TYPE_WORD})[A-ZА-Я]*\\s*\\*+\\s*(\\d{4})`, 'i'));
    const raw = amountAfter('💵', b);
    if (!c || raw === null) continue;
    const balance = parseAmount(raw);
    if (balance === null) continue;
    out.push({ type: normType(c[1]), last4: c[2], balance, kind: 'overview' });
  }
  return out;
}

// Xabardagi hamma balanslar ro'yxati
function parseAll(text) {
  if (!text) return [];
  if (CARD_LABEL.test(text)) return parseUzcardOverview(text);
  if (text.includes('🔹')) {
    const r = parseHumoOverview(text);
    if (r.length) return r;
  }
  return parseSingle(text);
}

module.exports = { parseAll, parseAmount, typeFromPrefix };
