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
  if (t.includes(',')) {
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (/\.\d{1,2}$/.test(t)) {
    t = t.replace(/\.(?=.*\.)/g, '');
  } else {
    t = t.replace(/\./g, '');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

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
  const l4 = cardLine.match(/\*+\s*(\d{4})/);
  if (!l4) return [];
  const last4 = l4[1];

  let type = null;
  const t = cardLine.match(/HUMO|UZCARD/i);
  if (t) type = t[0].toUpperCase();
  else if (marker === '💵') type = 'UZCARD';

  return [{ type, last4, balance }];
}

// UZCARD "balans" javobi: ko'p karta bitta xabarda
function parseUzcardOverview(text) {
  const out = [];
  const blocks = text.split(/💳\s*Karta:/i).slice(1);
  for (const b of blocks) {
    const c = b.match(/\d*[*•]+(\d{4})/); // faqat oxirgi 4 raqam kerak, karta boshi emas
    const raw = amountAfter('💸', b);
    if (!c || raw === null) continue;
    const balance = parseAmount(raw);
    if (balance === null) continue;
    out.push({ type: null, last4: c[1], balance });
  }
  return out;
}

// HUMO "balans" javobi: ko'p karta bitta xabarda
function parseHumoOverview(text) {
  const out = [];
  const blocks = text.split('🔹').slice(1);
  for (const b of blocks) {
    const c = b.match(/(HUMO|UZCARD)[A-Z]*\s*\*+\s*(\d{4})/i);
    const raw = amountAfter('💵', b);
    if (!c || raw === null) continue;
    const balance = parseAmount(raw);
    if (balance === null) continue;
    out.push({ type: c[1].toUpperCase(), last4: c[2], balance });
  }
  return out;
}

// Xabardagi hamma balanslar ro'yxati
function parseAll(text) {
  if (!text) return [];
  if (/💳\s*Karta:/i.test(text)) return parseUzcardOverview(text);
  if (text.includes('🔹')) {
    const r = parseHumoOverview(text);
    if (r.length) return r;
  }
  return parseSingle(text);
}

module.exports = { parseAll, parseAmount };
