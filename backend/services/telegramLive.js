// REAL VAQT rejimi (faqat doimiy ishlaydigan serverda, Vercel'da emas).
// Har bir ulangan akkaunt Telegramga doim ulanib turadi. Ro'yxatdagi botdan yangi xabar kelishi bilan
// balans ajratib olinadi va darhol saytga yoziladi. Botlarga hech narsa yuborilmaydi.
const { NewMessage } = require('telegram/events');
const connectDB = require('../config/db');
const TgAccount = require('../models/TgAccount');
const { parseAll } = require('./parse');
const { applyBalances } = require('./applyBalances');
const tg = require('./telegram');
const live = require('./liveRegistry');

const CHECK_EVERY_MS = 60 * 1000; // akkauntlar ro'yxati va ulanishlarni har daqiqada tekshiradi
const PING_EVERY_MS = 2 * 60 * 1000; // har 2 daqiqada ulanish tirikligini tekshiradi

let started = false;
let syncing = null;
let forcePing = false; // TIMEOUT bo'lganda keyingi tekshiruvda hamma ulanishlar darhol tekshiriladi
const log = (...a) => console.log('[telegram-live]', ...a);

// Loglarda to'liq ism yozilmaydi: "Murodjon Mahmudov" -> "Murodjon M."
const mask = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'akkaunt';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[1][0]}.`;
};

// Akkaunt sozlamalari o'zgardimi (botlar, seans) - o'zgarsa qayta ulanadi
const signature = (acc) => `${acc.sessionEnc}|${(acc.bots || []).join(',').toLowerCase()}`;

async function stopAccount(id) {
  const entry = live.get(String(id));
  if (!entry) return;
  live.delete(String(id));
  try { entry.client.removeEventHandler(entry.handler, entry.event); } catch { /* ignore */ }
  await tg.closeClient(entry.client);
  log(`${entry.name}: uzildi`);
}

async function onMessage(accId, entry, event) {
  try {
    const m = event.message;
    if (!m || !m.message) return;
    const from = m.senderId ? String(m.senderId) : m.peerId && m.peerId.userId ? String(m.peerId.userId) : '';
    if (!entry.botIds.has(from)) return; // faqat ro'yxatdagi botlar
    const messageDate = new Date((m.date || Date.now() / 1000) * 1000).toISOString();
    const items = parseAll(m.message).map((p) => ({ ...p, messageDate }));
    if (!items.length) return; // balansi yo'q xabar
    await connectDB();
    const r = await applyBalances(items);
    await TgAccount.updateOne(
      { _id: accId },
      { $set: { lastLiveAt: new Date() }, $inc: { liveUpdates: r.updated } }
    );
    log(`${entry.name}: yangi xabar, ${items.length} ta balans, ${r.updated} ta karta yangilandi`);
  } catch (e) {
    log(`${entry.name}: xabarni yozishda xato:`, e.message);
  }
}

async function startAccount(acc) {
  const id = String(acc._id);
  const client = await tg.openClient(acc);
  try {
    // Botlarning Telegram ichki raqamlari (xabar kimdan kelganini tekshirish uchun)
    const botIds = new Set();
    for (const bot of acc.bots || []) {
      try {
        const ent = await client.getEntity(bot);
        const names = [ent.username, ...(ent.usernames || []).map((u) => u.username)]
          .filter(Boolean)
          .map((n) => String(n).toLowerCase());
        if (names.includes(bot.toLowerCase())) botIds.add(String(ent.id));
      } catch (e) {
        log(`${mask(acc.name)}: @${bot} topilmadi:`, tg.friendly(e));
      }
    }
    await client.getMe(); // Telegram yangi xabarlarni yuborishni boshlashi uchun
    const entry = { client, botIds, name: mask(acc.name), sig: signature(acc), lastPing: Date.now() };
    entry.event = new NewMessage({ incoming: true });
    entry.handler = (ev) => onMessage(acc._id, entry, ev);
    client.addEventHandler(entry.handler, entry.event);
    live.set(id, entry);
    log(`${entry.name}: real vaqtda tinglanmoqda (${botIds.size} ta bot)`);
  } catch (e) {
    await tg.closeClient(client);
    throw e;
  }
}

async function markDead(acc, e) {
  acc.lastError = tg.friendly(e);
  if (tg.isSessionDead(e)) acc.status = 'error';
  await acc.save();
}

// Bazadagi faol akkauntlar bilan ochiq ulanishlarni moslaydi
async function syncLive() {
  if (syncing) return syncing;
  syncing = (async () => {
    await connectDB();
    const accounts = await TgAccount.find({ status: 'active', enabled: true });
    const wanted = new Map(accounts.map((a) => [String(a._id), a]));
    const pingAll = forcePing;
    forcePing = false;

    // Keraksiz yoki o'zgargan ulanishlarni yopish
    for (const [id, entry] of [...live.entries()]) {
      const acc = wanted.get(id);
      if (!acc || entry.sig !== signature(acc) || !entry.client.connected) await stopAccount(id);
    }

    for (const [id, acc] of wanted) {
      const entry = live.get(id);
      if (entry) {
        // Vaqti-vaqti bilan ulanish tirikligini tekshirish
        if (pingAll || Date.now() - entry.lastPing > PING_EVERY_MS) {
          try {
            await Promise.race([
              entry.client.getMe(),
              new Promise((_, rej) => setTimeout(() => rej(new Error('javob yo\'q')), 20000)),
            ]);
            entry.lastPing = Date.now();
          } catch (e) {
            log(`${entry.name}: ulanish javob bermadi, qayta ulanadi`);
            await stopAccount(id);
            if (tg.isSessionDead(e)) await markDead(acc, e);
          }
        }
        continue;
      }
      try {
        await startAccount(acc);
      } catch (e) {
        log(`${mask(acc.name)}: ulanib bo'lmadi:`, tg.friendly(e));
        if (tg.isSessionDead(e)) await markDead(acc, e);
      }
    }
  })();
  try {
    await syncing;
  } catch (e) {
    log('xato:', e.message);
  } finally {
    syncing = null;
  }
}

function startRealtime() {
  if (started) return;
  started = true;
  log('real vaqt rejimi yoqildi');
  setTimeout(syncLive, 3000);
  setInterval(syncLive, CHECK_EVERY_MS);
}

// Saytda akkaunt ulanganda, o'zgarganda yoki o'chirilganda darhol qo'llash uchun
function refreshSoon() {
  if (started) setTimeout(syncLive, 500);
}

// Telegram ulanishi TIMEOUT bersa: bir necha soniyadan keyin hamma ulanishlarni tekshirib, o'liklarini qayta ochadi
let timeoutTimer = null;
function onTimeout() {
  if (!started || timeoutTimer) return;
  forcePing = true;
  timeoutTimer = setTimeout(() => {
    timeoutTimer = null;
    syncLive();
  }, 15000);
}

const isRunning = () => started;
const liveCount = () => live.size;

module.exports = { startRealtime, refreshSoon, stopAccount, isRunning, onTimeout, liveCount };
