const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const Card = require('../models/Card');
const { applyBalances, last4Of } = require('../services/applyBalances');

// Faqat maxfiy kalit (BALANCE_SYNC_KEY) bilan kirish mumkin
const syncKey = (req, res, next) => {
  const expected = process.env.BALANCE_SYNC_KEY || '';
  const got = String(req.header('x-sync-key') || '');
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  if (!expected || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ message: 'Kalit noto\'g\'ri' });
  }
  next();
};

// Reader dasturi qaysi kartalar kerakligini bilishi uchun.
// Faqat tur, oxirgi 4 raqam va balans bor-yo'qligi qaytadi (to'liq raqam yoki ism qaytmaydi).
router.get('/targets', syncKey, async (req, res) => {
  try {
    const cards = await Card.find({}, 'type number balance').lean();
    res.json(
      cards.map((c) => ({
        type: c.type,
        last4: last4Of(c.number),
        hasBalance: c.balance !== null && c.balance !== undefined,
      }))
    );
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Tashqi reader dasturi topgan balanslarni qabul qiladi.
router.post('/sync', syncKey, async (req, res) => {
  try {
    res.json(await applyBalances(req.body.items));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
