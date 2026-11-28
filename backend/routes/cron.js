const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const autoReactivateCards = require('../jobs/autoReactivateCards');
const { readAllAccounts } = require('../services/telegram');

// Vercel har kuni shu manzilga so'rov yuboradi (vercel.json dagi "crons").
// So'rov faqat CRON_SECRET maxfiy kaliti bilan qabul qilinadi.
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();

const cronAuth = (req, res, next) => {
  const secret = process.env.CRON_SECRET || '';
  const got = (req.header('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!secret || !crypto.timingSafeEqual(sha(got), sha(secret))) {
    return res.status(401).json({ message: "Ruxsat yo'q" });
  }
  next();
};

router.get('/reactivate', cronAuth, async (req, res) => {
  try {
    const result = await autoReactivateCards();
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Saytga ulangan Telegram akkauntlardan balanslarni o'qish.
// Vercel'da GitHub (yoki boshqa xizmat) shu manzilni har soatda chaqiradi.
router.get('/balances', cronAuth, async (req, res) => {
  try {
    res.json({ success: true, accounts: await readAllAccounts() });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
