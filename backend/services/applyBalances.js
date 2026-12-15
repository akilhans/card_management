const Card = require('../models/Card');
const Setting = require('../models/Setting');
const UnannouncedReceipt = require('../models/UnannouncedReceipt');

const last4Of = (n) => String(n || '').replace(/\D/g, '').slice(-4);
// Telefon raqamini solishtirish uchun oxirgi 9 raqam (+998 bo'lsa ham, bo'lmasa ham bir xil)
const phone9 = (p) => String(p || '').replace(/\D/g, '').slice(-9);

// Topilgan balanslarni kartalarga yozadi (Telegram o'quvchi ham, tashqi reader ham shuni ishlatadi).
// items: [{ type: 'HUMO'|'UZCARD'|null, last4: '1234', balance: 123.45, messageDate: ISO,
//           kind: 'tx'|'overview', prevTxAt: ISO (to'liq o'qishda: shu kartaning oxirgi o'tkazma xabari) }]
// opts.ownerPhone: xabar kelgan Telegram akkaunt egasining telefoni. Oxirgi 4 raqami bir xil
// bir nechta karta bo'lsa, shu egasiga tegishli kartasi tanlanadi.
// Faqat xabar sanasi saqlangandan YANGI bo'lsagina yozadi, eski balans yangisini bosib ketmaydi.
//
// XABARSIZ TUSHUM: bot balans so'rovi javobida (kind: 'overview') balans oldingisidan oshgan,
// lekin bu orada o'tkazma haqida xabar (kind: 'tx') kelmagan bo'lsa, farq xabarsiz tushum hisoblanadi.
// Ular bazaga yoziladi va opts.onReceipts ga beriladi (Telegram kanalga yuborish uchun).
async function applyBalances(items, opts = {}) {
  const list = Array.isArray(items) ? items : [];
  const owner = phone9(opts.ownerPhone);
  const cards = await Card.find(
    {},
    'type number limitReachedAt status cardHolderPhone balance balanceMessageAt bankName cardHolderName'
  ).lean();
  const setting = await Setting.findOne().lean();
  const limit = setting ? Number(setting.globalLimit) || 0 : 0;
  const minAlert = Math.max(0.01, Number(setting && setting.alertMinAmount) || 0);

  const byKey = new Map();
  const byLast4 = new Map();
  for (const c of cards) {
    const l4 = last4Of(c.number);
    const k = `${c.type}:${l4}`;
    byKey.set(k, [...(byKey.get(k) || []), c]);
    byLast4.set(l4, [...(byLast4.get(l4) || []), c]);
  }

  const ops = [];
  let updated = 0;
  const unmatched = [];
  const ambiguous = [];
  const limitHit = [];
  const limitIds = [];
  const receipts = [];

  for (const it of list) {
    const last4 = String(it.last4 || '');
    const balance = Number(it.balance);
    const date = new Date(it.messageDate);
    if (!/^\d{4}$/.test(last4) || !Number.isFinite(balance) || isNaN(date)) continue;

    const type = it.type === 'HUMO' || it.type === 'UZCARD' ? it.type : null;
    // Tur + oxirgi 4 raqam bo'yicha topilmasa, faqat oxirgi 4 raqam bo'yicha qidiriladi
    let candidates = type ? byKey.get(`${type}:${last4}`) || [] : [];
    if (!candidates.length) candidates = byLast4.get(last4) || [];
    // Bir nechta karta mos kelsa: Telegram akkaunt egasining telefoni bo'yicha ajratamiz
    if (candidates.length > 1 && owner.length === 9) {
      const own = candidates.filter((c) => phone9(c.cardHolderPhone) === owner);
      if (own.length) candidates = own;
    }

    if (candidates.length === 0) {
      unmatched.push(`${type || '?'} *${last4}`);
      continue;
    }
    if (candidates.length > 1) {
      ambiguous.push(`${type || '?'} *${last4}`);
      continue;
    }
    const card = candidates[0];
    // Balans belgilangan limitga yetgan bo'lsa, karta "limit yetdi" holatiga o'tadi.
    const reached = limit > 0 && balance >= limit;
    const fields = { balance, balanceMessageAt: date, balanceUpdatedAt: new Date() };
    if (reached) {
      fields.status = 'LIMIT_REACHED';
      fields.limitReachedAt = card.limitReachedAt || new Date();
      if (card.status !== 'LIMIT_REACHED') {
        limitHit.push(`${card.type} *${last4}`);
        limitIds.push(card._id);
      }
    }
    const filter = {
      _id: card._id,
      $or: [
        { balanceMessageAt: null },
        { balanceMessageAt: { $exists: false } },
        { balanceMessageAt: { $lt: date } },
      ],
    };

    // Xabarsiz tushummi?
    const prevAt = card.balanceMessageAt ? new Date(card.balanceMessageAt) : null;
    // Oxirgi yozilgan balansdan keyin o'tkazma xabari bo'lgan (hali yozilmagan) - bu tushum xabarli
    const txAfter = Boolean(it.prevTxAt && prevAt && new Date(it.prevTxAt) > prevAt);
    const amount = Math.round((balance - Number(card.balance)) * 100) / 100;
    if (it.kind === 'overview' && card.balance != null && prevAt && date > prevAt && !txAfter && amount >= minAlert) {
      // Alohida yoziladi: faqat shu jarayon kartani yangilagan bo'lsa tushum qayd qilinadi (ikki marta yuborilmaydi)
      const r = await Card.updateOne({ ...filter, balance: card.balance }, { $set: fields });
      if (r.modifiedCount) {
        updated += 1;
        receipts.push(
          await UnannouncedReceipt.create({
            card: card._id,
            type: card.type,
            last4,
            bankName: card.bankName || '',
            cardHolderName: card.cardHolderName || '',
            amount,
            balanceBefore: Number(card.balance),
            balanceAfter: balance,
            messageAt: date,
            account: opts.accountName || '',
            accountId: opts.accountId || null,
          })
        );
      }
      continue;
    }
    ops.push({ updateOne: { filter, update: { $set: fields } } });
  }

  if (ops.length) {
    const r = await Card.bulkWrite(ops, { ordered: true });
    updated += r.modifiedCount;
  }
  if (updated && limitHit.length) {
    console.log(`[limit] balans limitga (${limit}) yetdi: ${limitHit.join(', ')}`);
  }
  // Limit botga xabar (faqat haqiqatan limitga o'tgan kartalar uchun yuboriladi)
  if (limitIds.length) require('./limitBot').notifySoon(limitIds);
  if (receipts.length) {
    console.log(`[xabarsiz] ${receipts.map((x) => `${x.type} *${x.last4} +${x.amount}`).join(', ')}`);
    if (typeof opts.onReceipts === 'function') {
      Promise.resolve()
        .then(() => opts.onReceipts(receipts))
        .catch((e) => console.warn('[xabarsiz] kanalga yuborishda xato:', e.message));
    }
  }
  return { updated, unmatched, ambiguous, unannounced: receipts.length };
}

module.exports = { applyBalances, last4Of };
