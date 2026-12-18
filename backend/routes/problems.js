// "Muammolar" bo'limi: kartalar va Telegram botlari orasidagi nomuvofiqliklar (faqat super admin)
const express = require('express');
const router = express.Router();
const Card = require('../models/Card');
const TgAccount = require('../models/TgAccount');
const { auth, superAdmin } = require('../middleware/auth');

const last4Of = (n) => String(n || '').replace(/\D/g, '').slice(-4);

const cardView = (c) => ({
  _id: c._id,
  type: c.type,
  number: c.number,
  bankName: c.bankName,
  cardHolderName: c.cardHolderName,
  cardHolderPhone: c.cardHolderPhone,
  assignedAdmin: c.assignedAdmin ? c.assignedAdmin.username : null,
  taken: c.taken,
  blocked: Boolean(c.blocked),
  blockedAt: c.blockedAt || null,
  createdAt: c.createdAt,
});

router.get('/', auth, superAdmin, async (req, res) => {
  try {
    const [cards, accounts] = await Promise.all([
      Card.find({}).populate('assignedAdmin', 'username').sort({ createdAt: -1 }).lean(),
      TgAccount.find({}, 'name status enabled lastRunAt lastResult lastError').sort({ createdAt: 1 }).lean(),
    ]);

    // 1) Saytga qo'shilgan, lekin HUMO/UZCARD botlarida hali birorta ham balansi kelmagan kartalar
    const notInBots = { HUMO: [], UZCARD: [] };
    for (const c of cards) {
      if (c.blocked || c.balanceMessageAt) continue;
      const t = String(c.type || '').toUpperCase();
      if (notInBots[t]) notInBots[t].push(cardView(c));
    }

    // 2) Botlarda bor, saytda yo'q kartalar va 3) oxirgi 4 raqami bir xil bo'lib, ajratib bo'lmagan kartalar
    const collect = (field) => {
      const map = new Map();
      for (const a of accounts) {
        for (const label of (a.lastResult && a.lastResult[field]) || []) {
          const e = map.get(label) || { label, accounts: [] };
          if (!e.accounts.includes(a.name)) e.accounts.push(a.name);
          map.set(label, e);
        }
      }
      return [...map.values()];
    };
    // Oxirgi tekshiruvdan keyin saytga qo'shilgan kartalar darhol ro'yxatdan chiqadi
    const siteLast4 = new Set(cards.map((c) => last4Of(c.number)));
    const notOnSite = collect('unmatched').filter((e) => {
      const l4 = (e.label.match(/(\d{4})$/) || [])[1];
      return !(l4 && siteLast4.has(l4));
    });
    const ambiguous = collect('ambiguous').map((e) => {
      const l4 = (e.label.match(/(\d{4})$/) || [])[1];
      return { ...e, cards: l4 ? cards.filter((c) => last4Of(c.number) === l4).map(cardView) : [] };
    });

    // 4) Bloklangan kartalar
    const blocked = cards
      .filter((c) => c.blocked)
      .sort((a, b) => new Date(b.blockedAt || 0) - new Date(a.blockedAt || 0))
      .map(cardView);

    // 5) Telegram akkauntlaridagi xatolar
    const tgErrors = accounts
      .filter((a) => a.status !== 'active' || a.lastError || a.enabled === false)
      .map((a) => ({
        _id: a._id,
        name: a.name,
        status: a.status,
        enabled: a.enabled !== false,
        error: a.lastError || '',
        lastRunAt: a.lastRunAt || null,
      }));

    res.json({ generatedAt: new Date(), notOnSite, notInBots, ambiguous, blocked, tgErrors });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// "Yangilash" tugmasi: hamma Telegram akkauntlarni qayta o'qishni fonda boshlaydi (botlarga hech narsa yuborilmaydi)
router.post('/recheck', auth, superAdmin, (req, res) => {
  res.json(require('../services/telegram').startReadAll());
});

// Tekshiruv holati: nechta akkaunt tekshirildi
router.get('/recheck', auth, superAdmin, (req, res) => {
  res.json(require('../services/telegram').readAllStatus());
});

module.exports = router;
