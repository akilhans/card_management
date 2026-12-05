const express = require('express');
const router = express.Router();
const Card = require('../models/Card');
const Setting = require('../models/Setting');
const { auth, superAdmin } = require('../middleware/auth');

const populateCard = (query) =>
  query
    .populate('assignedAdmin', 'username')
    .populate('takenBy', 'username')
    .populate('department', 'name');

const cleanId = (id) => {
  if (!id || id === '' || id === 'none' || id === 'null') return null;
  if (typeof id === 'object' && id._id) return id._id;
  return id;
};

router.get('/', auth, async (req, res) => {
  try {
    if (req.user.role === 'super_admin') {
      const filter = {};
      if (req.query.admin) filter.assignedAdmin = req.query.admin;
      if (req.query.department) {
        if (req.query.department === 'none' || req.query.department === 'null') {
          filter.department = null;
        } else if (req.query.department !== 'all') {
          filter.department = req.query.department;
        }
      }
      const cards = await populateCard(Card.find(filter)).sort({ createdAt: -1 });
      return res.json(cards);
    }
    const filter = { assignedAdmin: req.user.id, taken: false };
    if (req.query.department) {
      if (req.query.department === 'none' || req.query.department === 'null') {
        filter.department = null;
      } else if (req.query.department !== 'all') {
        filter.department = req.query.department;
      }
    }
    const cards = await populateCard(Card.find(filter)).sort({ createdAt: -1 });
    res.json(cards);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Olingan kartalarni ko'rsatish (superadmin uchun)
router.get('/taken/all', auth, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(403).json({ message: 'Faqat superadminlar uchun' });
    }
    const cards = await populateCard(Card.find({ taken: true })).sort({ takenAt: -1 });
    res.json(cards);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin o'z ishlatgan kartalarni ko'rsatish
router.get('/my-used', auth, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Faqat adminlar uchun' });
    }
    const cards = await populateCard(Card.find({ takenBy: req.user.id, taken: true })).sort({ takenAt: -1 });
    res.json(cards);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/', auth, superAdmin, async (req, res) => {
  try {
    const { assignedAdmin, department, type, number, expiryDate, bankName, cardHolderName, cardHolderPhone } = req.body;
    if (!type || !number || !expiryDate || !bankName || !cardHolderName || !cardHolderPhone)
      return res.status(400).json({ message: 'Tur, raqam, amal qilish muddati, bank nomi, F.I.Sh. va telefon raqami kiritilishi shart' });
    const card = await Card.create({
      assignedAdmin: cleanId(assignedAdmin),
      department: cleanId(department),
      type,
      number,
      expiryDate,
      bankName,
      cardHolderName,
      cardHolderPhone,
    });
    const populated = await populateCard(Card.findById(card._id));
    res.status(201).json(populated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Karta rasmidan maydonlarni o'qish. Bazaga hech narsa yozmaydi, rasm saqlanmaydi.
// Body: { image: base64 (JPEG/PNG/WebP), mediaType, banks: [bank nomlari] }
const scanHits = new Map(); // foydalanuvchi -> so'nggi daqiqadagi so'rovlar vaqti
const SCAN_PER_MIN = 30;
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

router.post('/scan', auth, superAdmin, async (req, res) => {
  const { readCards, masked, Anthropic } = require('../services/cardOcr');
  try {
    const who = String(req.user.id || req.user._id || req.ip);
    const now = Date.now();
    const hits = (scanHits.get(who) || []).filter((t) => now - t < 60 * 1000);
    if (hits.length >= SCAN_PER_MIN) {
      return res.status(429).json({ message: 'Juda ko\'p so\'rov, bir daqiqadan keyin urinib ko\'ring' });
    }
    hits.push(now);
    scanHits.set(who, hits);

    const { image, mediaType, banks } = req.body || {};
    if (!image || typeof image !== 'string') return res.status(400).json({ message: 'Rasm yuborilmadi' });
    if (!MEDIA_TYPES.includes(mediaType)) return res.status(400).json({ message: 'Faqat JPG, PNG yoki WebP rasm' });
    if (image.length > 10 * 1024 * 1024 * 1.37) return res.status(413).json({ message: 'Rasm 10 MB dan katta' });
    const bankList = Array.isArray(banks) ? banks.map(String).slice(0, 100) : [];

    const cards = await readCards({ image, mediaType, banks: bankList });

    // Bazada shu raqamli karta bormi (raqam bo'shliq bilan yoki bo'shliqsiz saqlangan bo'lishi mumkin)
    const result = [];
    for (const c of cards) {
      let existsOwner = null;
      if (c.digits.length >= 12) {
        const re = new RegExp(`^\\s*${c.digits.split('').join('\\s*')}\\s*$`);
        const found = await Card.findOne({ number: re }).select('cardHolderName cardHolderPhone');
        if (found) existsOwner = { cardHolderName: found.cardHolderName, cardHolderPhone: found.cardHolderPhone };
      }
      const { digits, ...rest } = c;
      result.push({ ...rest, existsOwner });
    }
    console.log(`[scan] ${result.length} ta karta o'qildi: ${cards.map((c) => masked(c.digits)).join(', ')}`);
    res.json({ cards: result });
  } catch (err) {
    const isA = (cls) => typeof cls === 'function' && err instanceof cls;
    if (isA(Anthropic.RateLimitError)) {
      return res.status(429).json({ message: 'Vision AI band, birozdan keyin qayta urinib ko\'ring' });
    }
    if (isA(Anthropic.AuthenticationError)) {
      return res.status(503).json({ message: 'ANTHROPIC_API_KEY noto\'g\'ri' });
    }
    if (isA(Anthropic.APIError)) {
      console.warn('[scan] Vision AI xatosi:', err.status, err.message);
      return res.status(502).json({ message: 'Vision AI javob bermadi, qayta urinib ko\'ring' });
    }
    if (err instanceof SyntaxError) {
      return res.status(502).json({ message: 'Rasmni o\'qib bo\'lmadi, qayta urinib ko\'ring' });
    }
    res.status(err.status || 500).json({ message: err.message });
  }
});

router.put('/:id', auth, superAdmin, async (req, res) => {
  try {
    const { assignedAdmin, department, type, number, expiryDate, bankName, cardHolderName, cardHolderPhone } = req.body;
    const updateData = {
      assignedAdmin: cleanId(assignedAdmin),
      type,
      number,
      expiryDate,
      bankName,
      cardHolderName,
      cardHolderPhone,
    };
    if (department !== undefined) {
      updateData.department = cleanId(department);
    }
    const card = await populateCard(
      Card.findByIdAndUpdate(req.params.id, updateData, { new: true })
    );
    if (!card) return res.status(404).json({ message: 'Karta topilmadi' });
    res.json(card);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete('/:id', auth, superAdmin, async (req, res) => {
  try {
    await Card.findByIdAndDelete(req.params.id);
    res.json({ message: 'Karta o\'chirildi' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Guruh kartalarini bo'limga biriktirish
router.patch('/batch/department', auth, superAdmin, async (req, res) => {
  try {
    const { cardIds, departmentId } = req.body;
    if (!Array.isArray(cardIds) || cardIds.length === 0) {
      return res.status(400).json({ message: 'Kartalar tanlanmagan' });
    }
    await Card.updateMany(
      { _id: { $in: cardIds } },
      { $set: { department: cleanId(departmentId) } }
    );
    res.json({ message: 'Kartalar bo\'limi yangilandi' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Guruh kartalarini adminga biriktirish
router.patch('/batch/admin', auth, superAdmin, async (req, res) => {
  try {
    const { cardIds, adminId } = req.body;
    if (!Array.isArray(cardIds) || cardIds.length === 0) {
      return res.status(400).json({ message: 'Kartalar tanlanmagan' });
    }
    await Card.updateMany(
      { _id: { $in: cardIds } },
      { $set: { assignedAdmin: cleanId(adminId) } }
    );
    res.json({ message: 'Kartalar admini yangilandi' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.patch('/:id/received', auth, superAdmin, async (req, res) => {
  try {
    const amount = parseFloat(req.body.amount);
    if (isNaN(amount) || amount < 0)
      return res.status(400).json({ message: 'To\'g\'ri summa kiritilishi shart' });

    const card = await Card.findById(req.params.id);
    if (!card) return res.status(404).json({ message: 'Karta topilmadi' });

    const setting = await Setting.findOne();
    const globalLimit = setting ? setting.globalLimit : 0;

    card.receivedAmount = amount;
    if (globalLimit > 0 && amount >= globalLimit) {
      card.status = 'LIMIT_REACHED';
      if (!card.limitReachedAt) card.limitReachedAt = new Date();
    } else {
      card.status = 'ACTIVE';
      card.limitReachedAt = null;
    }
    await card.save();
    const populated = await populateCard(Card.findById(card._id));
    res.json(populated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.patch('/:id/reactivate', auth, superAdmin, async (req, res) => {
  try {
    const card = await populateCard(
      Card.findByIdAndUpdate(
        req.params.id,
        {
          status: 'ACTIVE',
          receivedAmount: 0,
          limitReachedAt: null,
          assignedAdmin: null,
          taken: false,
          takenBy: null,
          takenAt: null,
        },
        { new: true }
      )
    );
    if (!card) return res.status(404).json({ message: 'Karta topilmadi' });
    res.json(card);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.patch('/:id/take', auth, async (req, res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({ message: 'Faqat adminlar uchun' });

    const card = await Card.findById(req.params.id);
    if (!card) return res.status(404).json({ message: 'Karta topilmadi' });
    if (card.taken) return res.status(400).json({ message: 'Karta allaqachon olingan' });
    if (!card.assignedAdmin || card.assignedAdmin.toString() !== req.user.id)
      return res.status(403).json({ message: 'Bu karta uchun ruxsat yo\'q' });

    card.taken = true;
    card.takenBy = req.user.id;
    card.takenAt = new Date();
    await card.save();
    res.json(card);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
