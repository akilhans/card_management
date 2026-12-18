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

// Tasdiqlangan BIN'lar (eski Card Management bazasidagi 479 ta karta bo'yicha, har bir prefiks faqat bitta bankda).
// Diqqat: UZCARD 561468 hamma banklarda bir xil, unda bankni keyingi 2 xona (7-8) bildiradi.
const KNOWN_BINS = {
  56146805: ['Davr Bank', 'UZCARD'],
  56146812: ['Ipoteka Bank', 'UZCARD'],
  56146816: ['Sanoatqurilishbank (SQB)', 'UZCARD'],
  56146818: ['Hamkorbank', 'UZCARD'],
  56146821: ['Ipak Yuli Bank', 'UZCARD'],
  56146822: ['Kapitalbank', 'UZCARD'],
  56146824: ['Trastbank', 'UZCARD'],
  56146827: ['Mikrokreditbank', 'UZCARD'],
  56146828: ['BRB', 'UZCARD'],
  56146830: ['Asaka Bank', 'UZCARD'],
  56146831: ['InfinBANK', 'UZCARD'],
  56146887: ['Aloqabank', 'UZCARD'],
  986001: ['Ipoteka Bank', 'HUMO'],
  986002: ['Sanoatqurilishbank (SQB)', 'HUMO'],
  986004: ['Asaka Bank', 'HUMO'],
  986006: ['BRB', 'HUMO'],
  986010: ['Kapitalbank', 'HUMO'],
  986013: ['Mikrokreditbank', 'HUMO'],
  986016: ['Hamkorbank', 'HUMO'],
  986017: ['Ipak Yuli Bank', 'HUMO'],
  986018: ['Trastbank', 'HUMO'],
  986026: ['InfinBANK', 'HUMO'],
  626273: ['Davr Bank', 'UZCARD'],
  429434: ['Davr Bank', 'VISA'],
};
// Hamma banklarda bir xil bo'lgan 6 xonali prefikslar (bank faqat 8 xonadan aniqlanadi)
const SHARED_BINS = new Set(['561468']);

// Karta raqamining boshidan (BIN) bank va turni aniqlash: saytdagi shu BIN'li kartalardan o'rganiladi
router.get('/bin', auth, superAdmin, async (req, res) => {
  try {
    const digits = String(req.query.number || '').replace(/\D/g, '');
    if (digits.length < 6) return res.json({ bankName: null, type: null, count: 0 });
    const cards = await Card.find({ bankName: { $nin: [null, ''] } }, 'number bankName type').lean();

    // Bir bank har xil yozilgan bo'lishi mumkin ("Hamkor Bank", "Hamkorbank"): ovozlar bitta bankka yig'iladi
    const KEY_ALIASES = { mk: 'mikrokredit', ipakyoli: 'ipakyuli', ipakbankyoli: 'ipakyuli', ipak: 'ipakyuli', sqb: 'sanoatqurilish', nbu: 'milliy', qqb: 'qishloqqurilish' };
    const bankKey = (s) => {
      const k = String(s || '')
        .toLowerCase()
        .replace(/\(.*?\)/g, '')
        .replace(/[^a-z0-9]/g, '')
        .replace(/banki?$/, '');
      if (k === 'uzcard' || k === 'humo') return ''; // tur nomi bank sifatida yozilgan: hisobga olinmaydi
      return KEY_ALIASES[k] || k;
    };

    const vote = (len) => {
      const prefix = digits.slice(0, len);
      const banks = new Map(); // kalit -> { count, names: Map(nom -> soni), types: Map(tur -> soni) }
      let total = 0;
      for (const c of cards) {
        const num = String(c.number || '').replace(/\D/g, '');
        // Faqat to'liq raqamli kartalar (oxirgi 4 xona bilan saqlanganlar BIN bermaydi)
        if (num.length < 12 || !num.startsWith(prefix)) continue;
        const key = bankKey(c.bankName);
        if (!key) continue;
        const b = banks.get(key) || { count: 0, names: new Map(), types: new Map() };
        b.count += 1;
        b.names.set(c.bankName, (b.names.get(c.bankName) || 0) + 1);
        if (c.type) b.types.set(c.type, (b.types.get(c.type) || 0) + 1);
        banks.set(key, b);
        total += 1;
      }
      if (!total) return null;
      const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      const [best] = [...banks.values()].sort((a, b) => b.count - a.count);
      return { bankName: top(best.names), type: top(best.types), count: best.count, total, share: best.count / total };
    };

    // 8 xonali moslik faqat aniq bo'lsa (kamida 2 ta karta va 80%+ bir bank) olinadi,
    // aks holda 6 xonali BIN bo'yicha. 6 xonada ham banklar aralash bo'lsa (70% dan kam), taxmin qilinmaydi.
    const r8 = digits.length >= 8 ? vote(8) : null;
    if (r8 && r8.count >= 2 && r8.share >= 0.8) return res.json(r8);
    // Tasdiqlangan 8 xonali BIN 6 xonali taxmindan ustun (561468 kabi umumiy prefikslar uchun muhim)
    const fromTable = (p) => KNOWN_BINS[p] && { bankName: KNOWN_BINS[p][0], type: KNOWN_BINS[p][1], count: 0, source: 'table' };
    if (digits.length >= 8 && fromTable(digits.slice(0, 8))) return res.json(fromTable(digits.slice(0, 8)));
    // Umumiy prefiksda 6 xona bo'yicha taxmin qilinmaydi: bankni 7-8 xonalar bildiradi
    const shared6 = SHARED_BINS.has(digits.slice(0, 6));
    const r6 = shared6 ? null : vote(6);
    if (r6 && r6.share >= 0.7) return res.json(r6);
    if (fromTable(digits.slice(0, 6))) return res.json(fromTable(digits.slice(0, 6)));
    // Jadvalda yo'q yangi 8 xonali kod: saytdagi kartalar bir ovozdan bitta bank bo'lsa, o'sha olinadi
    if (shared6 && r8 && r8.share === 1) return res.json(r8);
    if (shared6) return res.json({ bankName: null, type: r8?.type || null, count: 0, ambiguous: false });
    res.json({ bankName: null, type: r6?.type || r8?.type || null, count: 0, ambiguous: Boolean(r6) });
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
    // Yangi kartaning balansini bot tarixidan darhol qidiramiz (javobni kutmaymiz)
    const l4 = String(number).replace(/\D/g, '').slice(-4);
    setImmediate(() =>
      require('../services/refresh')
        .findMissing([l4])
        .then((r) => r.updated && console.log(`[yangilash] yangi karta *${l4}: balans bot tarixidan olindi`))
        .catch((e) => console.warn(`[yangilash] yangi karta *${l4}:`, e.message))
    );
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
      card.limitNotifiedAt = null;
    }
    await card.save();
    if (card.status === 'LIMIT_REACHED') require('../services/limitBot').notifySoon([card._id]);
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
          incomingTotal: 0,
          incomingSince: new Date(),
          limitReachedAt: null,
          limitNotifiedAt: null,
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
