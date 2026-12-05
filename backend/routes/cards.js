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
    // Bloklangan kartalar adminlarga ko'rsatilmaydi
    const filter = { assignedAdmin: req.user.id, taken: false, blocked: { $ne: true } };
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

// Karta raqamining boshidan (BIN) bank va turni aniqlash: saytdagi shu BIN'li kartalardan o'rganiladi
router.get('/bin', auth, superAdmin, async (req, res) => {
  try {
    const digits = String(req.query.number || '').replace(/\D/g, '');
    if (digits.length < 6) return res.json({ bankName: null, type: null, count: 0 });
    const cards = await Card.find({}, 'number bankName type').lean();
    for (const len of [8, 6]) {
      if (digits.length < len) continue;
      const prefix = digits.slice(0, len);
      const counts = new Map();
      for (const c of cards) {
        if (!String(c.number || '').replace(/\D/g, '').startsWith(prefix) || !c.bankName) continue;
        const k = `${c.bankName}|${c.type || ''}`;
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      if (!counts.size) continue;
      const [best, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      const [bankName, type] = best.split('|');
      return res.json({ bankName, type: type || null, count });
    }
    res.json({ bankName: null, type: null, count: 0 });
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
    // Limit: qabul qilingan summa YOKI Telegramdan kelgan balans limitga yetgan bo'lsa
    const balanceReached = globalLimit > 0 && card.balance !== null && card.balance !== undefined && card.balance >= globalLimit;
    if (globalLimit > 0 && (amount >= globalLimit || balanceReached)) {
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

// Bank bloklagan kartani bloklash / blokdan chiqarish
const setBlocked = (blocked) => async (req, res) => {
  try {
    const card = await populateCard(
      Card.findByIdAndUpdate(
        req.params.id,
        { blocked, blockedAt: blocked ? new Date() : null },
        { new: true }
      )
    );
    if (!card) return res.status(404).json({ message: 'Karta topilmadi' });
    res.json(card);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
router.patch('/:id/block', auth, superAdmin, setBlocked(true));
router.patch('/:id/unblock', auth, superAdmin, setBlocked(false));

router.patch('/:id/take', auth, async (req, res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({ message: 'Faqat adminlar uchun' });

    const card = await Card.findById(req.params.id);
    if (!card) return res.status(404).json({ message: 'Karta topilmadi' });
    if (card.taken) return res.status(400).json({ message: 'Karta allaqachon olingan' });
    if (card.blocked) return res.status(400).json({ message: 'Karta bank tomonidan bloklangan' });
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
