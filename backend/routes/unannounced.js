// Xabarsiz tushumlar: ro'yxat va Telegram kanalga sinov xabari (faqat super admin)
const express = require('express');
const router = express.Router();
const UnannouncedReceipt = require('../models/UnannouncedReceipt');
const { auth, superAdmin } = require('../middleware/auth');
const { sendText, sendReceipts } = require('../services/alerts');

// Oxirgi xabarsiz tushumlar
router.get('/', auth, superAdmin, async (req, res) => {
  try {
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const items = await UnannouncedReceipt.find({}).sort({ messageAt: -1, createdAt: -1 }).limit(limit).lean();
    res.json(items);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Kanal to'g'ri sozlanganini tekshirish uchun sinov xabari
router.post('/test', auth, superAdmin, async (req, res) => {
  try {
    await sendText('✅ Card Management: xabarsiz tushumlar shu kanalga keladi (sinov xabari)', {});
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Kanalga yuborilmay qolganlarini qayta yuborish
router.post('/resend', auth, superAdmin, async (req, res) => {
  try {
    const pending = await UnannouncedReceipt.find({ sent: false }).sort({ messageAt: 1 }).limit(50);
    await sendReceipts(pending, null);
    const left = await UnannouncedReceipt.countDocuments({ sent: false });
    res.json({ tried: pending.length, left });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
