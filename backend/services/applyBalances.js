const Card = require('../models/Card');
const Setting = require('../models/Setting');
const UnannouncedReceipt = require('../models/UnannouncedReceipt');

const last4Of = (n) => String(n || '').replace(/\D/g, '').slice(-4);
const DAY = 24 * 60 * 60 * 1000;

// Balans tarixidan (bot xabarlari) "since" dan keyin kartaga tushgan pul: ketma-ket ikki balans
// orasidagi o'sishlar yig'indisi (pul yechilsa balans kamayadi, u hisoblanmaydi).
function sumIncoming(points, since) {
  const list = (points || [])
    .map((p) => ({ at: new Date(p.at).getTime(), balance: Number(p.balance) }))
    .filter((p) => Number.isFinite(p.at) && Number.isFinite(p.balance))
    .sort((a, b) => a.at - b.at);
  let sum = 0;
  for (let i = 1; i < list.length; i++) {
    const d = list[i].balance - list[i - 1].balance;
    if (d > 0 && list[i].at >= since) sum += d;
  }
  return Math.round(sum * 100) / 100;
}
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
    'type number limitReachedAt status cardHolderPhone balance balanceMessageAt bankName cardHolderName incomingTotal incomingSince'
  ).lean();
  const setting = await Setting.findOne().lean();
  const limit = setting ? Number(setting.globalLimit) || 0 : 0;
  const periodMs = Math.max(1, Number(setting && setting.limitResetDays) || 30) * DAY;
  const now = Date.now();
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
  const incomeOps = []; // faqat tushum hisobini saqlash (yangilangan kartalar soniga qo'shilmaydi)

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

    // Joriy limit davrida kartaga tushgan pul
    const since = card.incomingSince ? new Date(card.incomingSince).getTime() : null;
    // Davr tugagan (va karta limitda emas) - yangi davr boshlanadi, hisob noldan
    const newPeriod = since !== null && now - since > periodMs && card.status !== 'LIMIT_REACHED';
    // Birinchi marta: o'tgan davr (limitResetDays kun) ichidagi tushumlar ham bot tarixidan hisoblanadi
    // (yangi davr shu xabardan boshlanadi, shu xabardagi tushum ham hisoblanadi)
    const periodStart = Math.min(now, date.getTime());
    const countFrom = newPeriod ? periodStart : since !== null ? since : now - periodMs;
    let incoming = newPeriod ? 0 : Number(card.incomingTotal) || 0;
    const prevBalAt = card.balanceMessageAt ? new Date(card.balanceMessageAt).getTime() : null;
    // Real vaqtdagi bitta xabar: oldingi balansdan o'sgan bo'lsa, farq tushum
    if (card.balance != null && prevBalAt !== null && date.getTime() > prevBalAt && date.getTime() >= countFrom && balance > card.balance) {
      incoming += balance - Number(card.balance);
    }
    // To'liq o'qish: bot tarixidan hisoblangan tushum (real vaqtda o'tkazib yuborilganlari ham)
    // (saytda saqlangan oxirgi balans ham tarixga qo'shiladi: undan keyingi birinchi tushum ham hisoblanadi)
    if (Array.isArray(it.points) && it.points.length) {
      const known = card.balance != null && prevBalAt !== null ? [{ at: card.balanceMessageAt, balance: card.balance }] : [];
      incoming = Math.max(incoming, sumIncoming([...known, ...it.points], countFrom));
    }
    incoming = Math.round(incoming * 100) / 100;
    const incomingFields = { incomingTotal: incoming, incomingSince: new Date(newPeriod || since === null ? periodStart : since) };

    // Balans YOKI davr ichida tushgan pul belgilangan limitga yetsa, karta "limit yetdi" holatiga o'tadi.
    const reached = limit > 0 && (balance >= limit || incoming >= limit);
    const fields = { balance, balanceMessageAt: date, balanceUpdatedAt: new Date(), ...incomingFields };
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

    // Xabar allaqachon yozilgan bo'lsa ham (sana filtri o'tkazmaydi), tarixdan topilgan tushum saqlanadi
    if (incoming > (Number(card.incomingTotal) || 0) || newPeriod || since === null) {
      const extra = { ...incomingFields };
      if (reached && card.status !== 'LIMIT_REACHED') {
        extra.status = 'LIMIT_REACHED';
        extra.limitReachedAt = card.limitReachedAt || new Date();
      }
      incomeOps.push({ updateOne: { filter: { _id: card._id, balanceMessageAt: { $gte: date } }, update: { $set: extra } } });
    }
  }

  if (ops.length) {
    const r = await Card.bulkWrite(ops, { ordered: true });
    updated += r.modifiedCount;
  }
  if (incomeOps.length) await Card.bulkWrite(incomeOps, { ordered: true });
  if (limitHit.length) {
    console.log(`[limit] balans yoki tushgan pul limitga (${limit}) yetdi: ${limitHit.join(', ')}`);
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

module.exports = { applyBalances, last4Of, sumIncoming };
