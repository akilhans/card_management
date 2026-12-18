const express = require('express');
const router = express.Router();
const Setting = require('../models/Setting');
const Card = require('../models/Card');
const { auth, superAdmin } = require('../middleware/auth');

router.get('/', auth, async (req, res) => {
  try {
    let setting = await Setting.findOne();
    if (!setting) {
      setting = await Setting.create({ globalLimit: 0, limitResetDays: 30 });
    } else if (setting.limitResetDays == null) {
      setting = await Setting.findByIdAndUpdate(
        setting._id,
        { $set: { limitResetDays: 30 } },
        { new: true }
      );
    }
    res.json(setting);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/', auth, superAdmin, async (req, res) => {
  try {
    const { globalLimit: rawLimit, limitResetDays: rawResetDays } = req.body;
    const updates = {};

    if (rawLimit !== undefined) {
      const globalLimit = parseFloat(rawLimit);
      if (isNaN(globalLimit) || globalLimit < 0)
        return res.status(400).json({ message: 'To\'g\'ri limit kiritilishi shart' });
      updates.globalLimit = globalLimit;
    }

    if (rawResetDays !== undefined && rawResetDays !== '') {
      const limitResetDays = parseInt(rawResetDays, 10);
      if (isNaN(limitResetDays) || limitResetDays < 1)
        return res.status(400).json({ message: 'Qayta faollashtirish kunlari 1 yoki undan katta bo\'lishi kerak' });
      updates.limitResetDays = limitResetDays;
    }

    // Xabarsiz tushumlar kanali (bo'sh qoldirilsa kanalga yuborilmaydi) va eng kichik summa
    if (req.body.alertChannel !== undefined) {
      updates.alertChannel = String(req.body.alertChannel || '').trim().slice(0, 200);
    }
    if (req.body.alertMinAmount !== undefined && req.body.alertMinAmount !== '') {
      const alertMinAmount = parseFloat(req.body.alertMinAmount);
      if (isNaN(alertMinAmount) || alertMinAmount < 0)
        return res.status(400).json({ message: 'Eng kichik summa 0 yoki undan katta bo\'lishi kerak' });
      updates.alertMinAmount = alertMinAmount;
    }

    // Limit bot chati: botga /start yozgan chatlardan tanlanadi (bo'sh - yuborilmaydi)
    if (req.body.limitBotChatId !== undefined) {
      const id = String(req.body.limitBotChatId || '').trim();
      if (id && !/^-\d+$/.test(id)) return res.status(400).json({ message: "Guruh noto'g'ri" });
      const cur = await Setting.findOne().lean();
      const found = ((cur && cur.limitBotChats) || []).find((c) => c.id === id);
      updates.limitBotChatId = id;
      updates.limitBotChatTitle = id ? (found ? found.title : id) : '';
    }

    // Ruxsat berilgan Telegram ID'lar: vergul, probel yoki yangi qator bilan
    if (req.body.limitBotAllowedIds !== undefined) {
      const raw = Array.isArray(req.body.limitBotAllowedIds) ? req.body.limitBotAllowedIds.join(',') : String(req.body.limitBotAllowedIds || '');
      const parts = raw.split(/[\s,;]+/).filter(Boolean);
      const bad = parts.find((p) => !/^\d{3,15}$/.test(p));
      if (bad) return res.status(400).json({ message: `Telegram ID noto'g'ri: ${bad}` });
      updates.limitBotAllowedIds = [...new Set(parts)].slice(0, 50);
    }

    if (Object.keys(updates).length === 0)
      return res.status(400).json({ message: 'Yangilash uchun ma\'lumot yuborilmadi' });

    const setting = await Setting.findOneAndUpdate(
      {},
      { $set: updates },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    // Limit o'zgarganda balansi yoki tushgan puli shu limitga yetgan faol kartalar limit holatiga o'tadi
    if (updates.globalLimit !== undefined && updates.globalLimit > 0) {
      const q = {
        status: 'ACTIVE',
        $or: [{ balance: { $gte: updates.globalLimit } }, { incomingTotal: { $gte: updates.globalLimit } }],
      };
      const ids = (await Card.find(q, '_id').lean()).map((c) => c._id);
      if (ids.length) {
        await Card.updateMany({ ...q, _id: { $in: ids } }, { $set: { status: 'LIMIT_REACHED', limitReachedAt: new Date() } });
        require('../services/limitBot').notifySoon(ids);
      }
    }

    res.json(setting);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Limit bot holati va botga yozgan chatlar
router.get('/limit-bot', auth, superAdmin, async (req, res) => {
  try {
    res.json(await require('../services/limitBot').status());
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/limit-bot/test', auth, superAdmin, async (req, res) => {
  try {
    const count = await require('../services/limitBot').sendTest();
    res.json({ ok: true, count });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
