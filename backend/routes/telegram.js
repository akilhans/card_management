// Saytdagi "Telegram" bo'limi: akkaunt ulash va balans o'qishni boshqarish (faqat super admin)
const express = require('express');
const router = express.Router();
const TgAccount = require('../models/TgAccount');
const { auth, superAdmin } = require('../middleware/auth');
const { encrypt } = require('../services/secret');
const tg = require('../services/telegram');
const liveMode = require('../services/telegramLive');
const live = require('../services/liveRegistry');
const alerts = require('../services/alerts');
const refresh = require('../services/refresh');

router.use(auth, superAdmin);

const envApiId = () => Number(process.env.TG_API_ID) || 0;
const envApiHash = () => String(process.env.TG_API_HASH || '').trim();

const cleanBots = (v) =>
  (Array.isArray(v) ? v : String(v || '').split(/[\s,]+/))
    .map((b) => String(b).trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, ''))
    .filter((b) => /^[A-Za-z0-9_]{3,64}$/.test(b));

const cleanPhone = (p) => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 9) d = '998' + d; // 90 123 45 67 -> 998901234567
  return d ? '+' + d : '';
};

// Maxfiy maydonlarsiz ko'rinish
const view = (a) => ({
  _id: a._id,
  name: a.name,
  phone: a.phone.replace(/^(\+\d{5})\d+(\d{2})$/, '$1*****$2'),
  status: a.status,
  bots: a.bots,
  enabled: a.enabled,
  lastRunAt: a.lastRunAt,
  lastResult: a.lastResult,
  lastError: a.lastError,
  live: live.has(String(a._id)),
  lastLiveAt: a.lastLiveAt,
  liveUpdates: a.liveUpdates || 0,
  balanceCommands: a.balanceCommands || {},
  alertChat: a.alertChat ? { id: a.alertChat.id, kind: a.alertChat.kind, title: a.alertChat.title } : null,
  createdAt: a.createdAt,
});

const fail = (res, e, status = 400) => res.status(status).json({ message: tg.friendly(e) });

router.get('/', async (req, res) => {
  try {
    const accounts = await TgAccount.find().sort({ createdAt: 1 });
    res.json({
      apiConfigured: Boolean(envApiId() && envApiHash()),
      realtime: liveMode.isRunning(),
      accounts: accounts.map(view),
    });
  } catch (e) {
    fail(res, e, 500);
  }
});

// Yangi akkaunt: telefon raqamga kod yuboriladi
router.post('/', async (req, res) => {
  try {
    const phone = cleanPhone(req.body.phone);
    const bots = cleanBots(req.body.bots);
    const apiId = Number(req.body.apiId) || envApiId();
    const apiHash = String(req.body.apiHash || '').trim() || envApiHash();
    if (!phone || phone.length < 12) return res.status(400).json({ message: "Telefon raqamni to'liq kiriting" });
    if (!bots.length) return res.status(400).json({ message: 'Kamida bitta bot nomini kiriting (masalan: humo_bot)' });
    if (!apiId || !apiHash) {
      return res.status(400).json({ message: 'api_id va api_hash kerak (my.telegram.org dan oling)' });
    }

    let acc = await TgAccount.findOne({ phone });
    if (acc && acc.status === 'active') {
      return res.status(400).json({ message: 'Bu raqam allaqachon ulangan' });
    }
    if (!acc) acc = new TgAccount({ phone });
    acc.name = String(req.body.name || '').trim() || phone;
    acc.bots = bots;
    acc.apiId = apiId;
    acc.apiHashEnc = encrypt(apiHash);
    acc.sessionEnc = '';
    await tg.sendCode(acc);
    res.status(201).json(view(acc));
  } catch (e) {
    fail(res, e);
  }
});

const load = async (req, res) => {
  const acc = await TgAccount.findById(req.params.id);
  if (!acc) res.status(404).json({ message: 'Akkaunt topilmadi' });
  return acc;
};

router.post('/:id/resend', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    await liveMode.stopAccount(acc._id);
    acc.sessionEnc = '';
    await tg.sendCode(acc);
    res.json(view(acc));
  } catch (e) {
    fail(res, e);
  }
});

router.post('/:id/code', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    if (acc.status !== 'code') return res.status(400).json({ message: 'Bu akkaunt kod kutmayapti' });
    await tg.submitCode(acc, req.body.code);
    // Ulangan zahoti birinchi marta o'qib qo'yamiz
    if (acc.status === 'active') {
      await tg.readAccount(acc);
      liveMode.refreshSoon();
    }
    res.json(view(acc));
  } catch (e) {
    fail(res, e);
  }
});

router.post('/:id/password', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    if (acc.status !== 'password') return res.status(400).json({ message: 'Bu akkaunt parol kutmayapti' });
    await tg.submitPassword(acc, req.body.password);
    await tg.readAccount(acc);
    liveMode.refreshSoon();
    res.json(view(acc));
  } catch (e) {
    fail(res, e);
  }
});

// Nom, botlar yoki yoqish/o'chirishni o'zgartirish
router.put('/:id', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    if (req.body.name !== undefined) acc.name = String(req.body.name).trim() || acc.name;
    if (req.body.bots !== undefined) {
      const bots = cleanBots(req.body.bots);
      if (!bots.length) return res.status(400).json({ message: 'Kamida bitta bot nomini kiriting' });
      acc.bots = bots;
    }
    if (req.body.enabled !== undefined) acc.enabled = Boolean(req.body.enabled);
    // Balans so'rash buyruqlari: { bot: matn } (bo'sh matn - buyruq yuborilmaydi)
    if (req.body.balanceCommands !== undefined) {
      const allowed = new Set((acc.bots || []).map((b) => b.toLowerCase()));
      const next = {};
      for (const [bot, text] of Object.entries(req.body.balanceCommands || {})) {
        const key = String(bot).toLowerCase().replace(/^@/, '');
        const t = String(text || '').trim().slice(0, 64);
        if (allowed.has(key) && t) next[key] = t;
      }
      acc.balanceCommands = next;
      acc.markModified('balanceCommands');
    }
    // Xabarsiz tushumlar kanali: /chats ro'yxatidan tanlangan { id, accessHash, kind, title } yoki null
    if (req.body.alertChat !== undefined) {
      const c = req.body.alertChat;
      if (!c) acc.alertChat = null;
      else {
        if (!/^\d+$/.test(String(c.id || ''))) return res.status(400).json({ message: "Kanal noto'g'ri" });
        acc.alertChat = {
          id: String(c.id),
          accessHash: /^-?\d+$/.test(String(c.accessHash || '')) ? String(c.accessHash) : '',
          kind: c.kind === 'chat' ? 'chat' : 'channel',
          title: String(c.title || '').slice(0, 200),
        };
      }
    }
    await acc.save();
    liveMode.refreshSoon();
    res.json(view(acc));
  } catch (e) {
    fail(res, e);
  }
});

router.post('/:id/run', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    if (acc.status !== 'active') return res.status(400).json({ message: 'Akkaunt hali ulanmagan' });
    await tg.readAccount(acc);
    res.json(view(acc));
  } catch (e) {
    fail(res, e, 500);
  }
});

// Akkaunt admin bo'lgan kanal va guruhlar (xabarsiz tushumlar uchun tanlash)
router.get('/:id/chats', async (req, res) => {
  let client;
  let own = false;
  try {
    const acc = await load(req, res);
    if (!acc) return;
    if (acc.status !== 'active') return res.status(400).json({ message: 'Akkaunt hali ulanmagan' });
    const entry = live.get(String(acc._id));
    if (entry && entry.client.connected) client = entry.client;
    else {
      client = await tg.openClient(acc);
      own = true;
    }
    res.json(await alerts.listAdminChats(client));
  } catch (e) {
    fail(res, e, 500);
  } finally {
    if (own) await tg.closeClient(client);
  }
});

// Botlar qabul qiladigan buyruqlar va tugmalar (balans so'rash buyrug'ini tanlash uchun)
router.get('/:id/bot-actions', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    if (acc.status !== 'active') return res.status(400).json({ message: 'Akkaunt hali ulanmagan' });
    res.json(await refresh.botActions(acc));
  } catch (e) {
    fail(res, e, 500);
  }
});

// Hamma balanslarni yangilash: botlarga buyruq, oxirgi xabarlar, balansi yo'q kartalarni tarixdan qidirish
router.post('/refresh', async (req, res) => {
  try {
    res.json(refresh.startRefresh());
  } catch (e) {
    fail(res, e, 500);
  }
});

router.get('/refresh/status', (req, res) => res.json(refresh.refreshStatus()));

// Tanlangan kanalga sinov xabari
router.post('/:id/test-alert', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    const to = await alerts.sendText(`✅ Card Management: "${acc.name}" akkauntidagi xabarsiz tushumlar shu yerga keladi (sinov xabari)`, { account: acc.toObject() });
    res.json({ ok: true, to });
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
});

router.post('/run-all', async (req, res) => {
  try {
    res.json(await tg.readAllAccounts());
  } catch (e) {
    fail(res, e, 500);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const acc = await load(req, res);
    if (!acc) return;
    await liveMode.stopAccount(acc._id);
    await tg.logOut(acc);
    await acc.deleteOne();
    res.json({ message: "Akkaunt uzildi va o'chirildi" });
  } catch (e) {
    fail(res, e, 500);
  }
});

module.exports = router;
