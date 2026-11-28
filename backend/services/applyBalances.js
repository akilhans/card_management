const Card = require('../models/Card');
const Setting = require('../models/Setting');

const last4Of = (n) => String(n || '').replace(/\D/g, '').slice(-4);

// Topilgan balanslarni kartalarga yozadi (Telegram o'quvchi ham, tashqi reader ham shuni ishlatadi).
// items: [{ type: 'HUMO'|'UZCARD'|null, last4: '1234', balance: 123.45, messageDate: ISO }]
// Faqat xabar sanasi saqlangandan YANGI bo'lsagina yozadi, eski balans yangisini bosib ketmaydi.
async function applyBalances(items) {
  const list = Array.isArray(items) ? items : [];
  const cards = await Card.find({}, 'type number limitReachedAt').lean();
  const setting = await Setting.findOne().lean();
  const limit = setting ? Number(setting.globalLimit) || 0 : 0;

  const byKey = new Map();
  const byLast4 = new Map();
  for (const c of cards) {
    const l4 = last4Of(c.number);
    const k = `${c.type}:${l4}`;
    byKey.set(k, [...(byKey.get(k) || []), c]);
    byLast4.set(l4, [...(byLast4.get(l4) || []), c]);
  }

  const ops = [];
  const unmatched = [];
  const ambiguous = [];

  for (const it of list) {
    const last4 = String(it.last4 || '');
    const balance = Number(it.balance);
    const date = new Date(it.messageDate);
    if (!/^\d{4}$/.test(last4) || !Number.isFinite(balance) || isNaN(date)) continue;

    const type = it.type === 'HUMO' || it.type === 'UZCARD' ? it.type : null;
    // Tur + oxirgi 4 raqam bo'yicha topilmasa, faqat oxirgi 4 raqam bo'yicha qidiriladi
    let candidates = type ? byKey.get(`${type}:${last4}`) || [] : [];
    if (!candidates.length) candidates = byLast4.get(last4) || [];

    if (candidates.length === 0) {
      unmatched.push(`${type || '?'} *${last4}`);
      continue;
    }
    if (candidates.length > 1) {
      ambiguous.push(`${type || '?'} *${last4}`);
      continue;
    }
    // Balans belgilangan limitga yetgan bo'lsa, karta "limit yetdi" holatiga o'tadi.
    const reached = limit > 0 && balance >= limit;
    const fields = { balance, balanceMessageAt: date, balanceUpdatedAt: new Date() };
    if (reached) {
      fields.status = 'LIMIT_REACHED';
      fields.limitReachedAt = candidates[0].limitReachedAt || new Date();
    }
    ops.push({
      updateOne: {
        filter: {
          _id: candidates[0]._id,
          $or: [
            { balanceMessageAt: null },
            { balanceMessageAt: { $exists: false } },
            { balanceMessageAt: { $lt: date } },
          ],
        },
        update: { $set: fields },
      },
    });
  }

  let updated = 0;
  if (ops.length) {
    const r = await Card.bulkWrite(ops, { ordered: true });
    updated = r.modifiedCount;
  }
  return { updated, unmatched, ambiguous };
}

module.exports = { applyBalances, last4Of };
