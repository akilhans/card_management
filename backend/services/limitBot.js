// Limit bot: karta limitga yetganda Telegram chatga ogohlantirish yuboradi.
// Xabarda "🔄 O'zgartirishni boshladim" tugmasi bo'ladi: bosilganda xabar chatdan o'chiriladi.
//
// Sozlash:
//  1) @BotFather da bot yarating, tokenini Railway Variables -> LIMIT_BOT_TOKEN ga yozing.
//  2) Botni guruhga qo'shing (yoki botga shaxsiy yozing) va /start yuboring.
//  3) Saytda Sozlamalar -> Limit bot -> shu chatni tanlab saqlang.
// Bot faqat ruxsat berilgan Telegram ID'lar uchun ishlaydi (Sozlamalar -> Limit bot -> Ruxsat berilgan ID'lar):
// boshqalar /start yozsa faqat o'z ID'sini oladi, tugmani bossa "ruxsat yo'q" deyiladi.
// Bot Telegram Bot API orqali ishlaydi (qo'shimcha kutubxona kerak emas). Tugma bosilishi getUpdates bilan olinadi.
const Card = require('../models/Card');
const Setting = require('../models/Setting');

const TOKEN = () => String(process.env.LIMIT_BOT_TOKEN || '').trim();
const enabled = () => Boolean(TOKEN());
const CALLBACK = 'lim'; // tugma ma'lumoti: "lim:<kartaId>"

// Ruxsat berilgan Telegram foydalanuvchi ID'lari
async function allowedIds() {
  const setting = await Setting.findOne().lean();
  return new Set(((setting && setting.limitBotAllowedIds) || []).map(String));
}
// Shaxsiy chat (musbat ID) faqat ruxsat berilgan odamniki bo'lsa; guruhga yuborish mumkin
const chatAllowed = (setting, chatId) =>
  Number(chatId) < 0 || ((setting && setting.limitBotAllowedIds) || []).map(String).includes(String(chatId));

async function call(method, body = {}) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN()}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) {
    const err = new Error(data.description || `Telegram xatosi (${res.status})`);
    err.code = data.error_code || res.status;
    throw err;
  }
  return data.result;
}

const money = (n) =>
  Number(n || 0)
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const esc = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

const tashkentTime = (d) =>
  new Date(d).toLocaleString('ru-RU', {
    timeZone: 'Asia/Tashkent',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function formatCard(c, limit) {
  const last4 = String(c.number || '').replace(/\D/g, '').slice(-4);
  return [
    '🔴 <b>LIMIT BO\'LDI</b>',
    `💳 ${esc(c.type)} *${last4}${c.bankName ? ` · ${esc(c.bankName)}` : ''}`,
    c.cardHolderName ? `👤 ${esc(c.cardHolderName)}` : null,
    c.balance != null ? `💰 Balans: ${money(c.balance)} so'm` : null,
    limit > 0 ? `📊 Limit: ${money(limit)} so'm` : null,
    `🕒 ${tashkentTime(c.limitReachedAt || new Date())}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const keyboard = (cardId) => ({
  inline_keyboard: [[{ text: "🔄 O'zgartirishni boshladim", callback_data: `${CALLBACK}:${cardId}` }]],
});

// Limitga yangi o'tgan kartalar haqida xabar yuboradi. Har karta uchun bir marta:
// limitNotifiedAt bo'sh bo'lsa yuboriladi (karta qayta faollashganda u tozalanadi).
async function notifyCards(ids) {
  if (!enabled() || !ids || !ids.length) return 0;
  const setting = await Setting.findOne().lean();
  const chatId = setting && setting.limitBotChatId;
  if (!chatId || !chatAllowed(setting, chatId)) return 0;
  const limit = Number(setting.globalLimit) || 0;
  let sent = 0;
  for (const id of ids) {
    // Atomik belgilash: bir vaqtda ikki joydan chaqirilsa ham bitta xabar ketadi
    const card = await Card.findOneAndUpdate(
      { _id: id, status: 'LIMIT_REACHED', blocked: { $ne: true }, limitNotifiedAt: null },
      { $set: { limitNotifiedAt: new Date() } },
      { new: true }
    ).lean();
    if (!card) continue;
    try {
      await call('sendMessage', {
        chat_id: chatId,
        text: formatCard(card, limit),
        parse_mode: 'HTML',
        reply_markup: keyboard(card._id),
      });
      sent += 1;
    } catch (e) {
      // Yuborilmadi: keyingi safar qayta urinish uchun belgini qaytaramiz
      await Card.updateOne({ _id: card._id }, { $set: { limitNotifiedAt: null } }).catch(() => {});
      console.warn('[limit-bot] yuborilmadi:', e.message);
    }
  }
  if (sent) console.log(`[limit-bot] ${sent} ta karta haqida xabar yuborildi`);
  return sent;
}

// Javobni kutmasdan yuborish (so'rovlar sekinlashmasin)
function notifySoon(ids) {
  if (!enabled() || !ids || !ids.length) return;
  setImmediate(() => notifyCards(ids.map(String)).catch((e) => console.warn('[limit-bot]', e.message)));
}

async function sendTest() {
  if (!enabled()) throw new Error("LIMIT_BOT_TOKEN o'rnatilmagan (Railway Variables)");
  const setting = await Setting.findOne().lean();
  if (!setting || !setting.limitBotChatId) throw new Error('Avval chatni tanlab saqlang');
  if (!chatAllowed(setting, setting.limitBotChatId)) throw new Error("Tanlangan shaxsiy chat egasining ID'si ruxsat berilganlar ro'yxatida yo'q");
  await call('sendMessage', {
    chat_id: setting.limitBotChatId,
    text: "✅ Card Management: limit bo'lgan kartalar haqida xabarlar shu yerga keladi (sinov xabari).\nTugmani bosing - xabar o'chadi.",
    reply_markup: { inline_keyboard: [[{ text: "🔄 O'zgartirishni boshladim", callback_data: `${CALLBACK}:test` }]] },
  });
}

// ---- Tugma bosilishi va /start (getUpdates) ----
let info = null; // bot haqida: { username }
let polling = false;
let stopped = false;
let offset = 0;

const chatTitle = (chat) =>
  chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || (chat.username ? `@${chat.username}` : String(chat.id));

// Botga yozgan chatlar Sozlamalarda tanlash uchun saqlanadi (oxirgi 20 tasi)
async function rememberChat(chat) {
  const item = { id: String(chat.id), title: chatTitle(chat).slice(0, 200), type: chat.type, at: new Date() };
  const setting = await Setting.findOne();
  if (!setting) return;
  const list = (setting.limitBotChats || []).filter((c) => c.id !== item.id);
  list.unshift(item);
  setting.limitBotChats = list.slice(0, 20);
  await setting.save();
}

async function onCallback(q) {
  const data = String(q.data || '');
  if (!data.startsWith(`${CALLBACK}:`)) return call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  const who = [q.from && q.from.first_name, q.from && q.from.last_name].filter(Boolean).join(' ') || (q.from && q.from.username) || '';
  const msg = q.message;
  if (!(await allowedIds()).has(String(q.from && q.from.id))) {
    await call('answerCallbackQuery', { callback_query_id: q.id, text: "Sizga ruxsat yo'q", show_alert: true }).catch(() => {});
    return;
  }
  try {
    await call('deleteMessage', { chat_id: msg.chat.id, message_id: msg.message_id });
  } catch (e) {
    // 48 soatdan eski xabarni bot o'chira olmaydi: tugmani olib, belgi qo'yamiz
    await call('editMessageText', {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      text: `${msg.text || ''}\n\n✅ O'zgartirish boshlandi${who ? `: ${who}` : ''}`,
    }).catch(() => {});
  }
  await call('answerCallbackQuery', { callback_query_id: q.id, text: "Qabul qilindi, xabar o'chirildi" }).catch(() => {});
  const cardId = data.slice(CALLBACK.length + 1);
  if (cardId !== 'test') console.log(`[limit-bot] karta ${cardId}: o'zgartirish boshlandi${who ? ` (${who})` : ''}`);
}

async function onMessage(m) {
  const text = String(m.text || '');
  if (!/^\/start\b/.test(text) && !/^\/start@/.test(text)) return;
  const uid = String(m.from && m.from.id);
  if (!(await allowedIds()).has(uid)) {
    await call('sendMessage', {
      chat_id: m.chat.id,
      text: `Sizga ruxsat yo'q. Telegram ID'ingiz: ${uid}\nAdmin uni saytda Sozlamalar → Limit bot → Ruxsat berilgan ID'lar ga qo'shsin, keyin /start ni qayta yuboring.`,
    }).catch(() => {});
    return;
  }
  await rememberChat(m.chat);
  await call('sendMessage', {
    chat_id: m.chat.id,
    text: "Salom! Bu chat saytda ko'rindi. Sozlamalar → Limit bot bo'limida shu chatni tanlang, limit bo'lgan kartalar shu yerga keladi.",
  }).catch(() => {});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loop() {
  while (!stopped) {
    try {
      const updates = await call('getUpdates', {
        offset,
        timeout: 30,
        allowed_updates: ['message', 'callback_query', 'my_chat_member'],
      });
      for (const u of updates) {
        offset = u.update_id + 1;
        try {
          if (u.callback_query) await onCallback(u.callback_query);
          else if (u.message) await onMessage(u.message);
          else if (u.my_chat_member && ['member', 'administrator'].includes(u.my_chat_member.new_chat_member?.status)) {
            // Bot guruhga qo'shildi: faqat ruxsat berilgan odam qo'shgan bo'lsa eslab qolinadi
            if ((await allowedIds()).has(String(u.my_chat_member.from && u.my_chat_member.from.id))) await rememberChat(u.my_chat_member.chat);
          }
        } catch (e) {
          console.warn('[limit-bot] xabarni qayta ishlashda xato:', e.message);
        }
      }
    } catch (e) {
      // 409: deploy paytida eski server ham so'rayapti - biroz kutamiz
      if (!stopped) await sleep(e.code === 409 ? 10000 : 5000);
    }
  }
}

async function start() {
  if (!enabled() || polling) return;
  polling = true;
  stopped = false;
  try {
    info = await call('getMe');
    await call('deleteWebhook').catch(() => {});
    console.log(`[limit-bot] @${info.username} ishga tushdi`);
  } catch (e) {
    console.warn('[limit-bot] token ishlamadi:', e.message);
  }
  loop();
}

function stop() {
  stopped = true;
}

async function status() {
  const setting = await Setting.findOne().lean();
  return {
    enabled: enabled(),
    username: info ? info.username : null,
    chatId: (setting && setting.limitBotChatId) || '',
    chatTitle: (setting && setting.limitBotChatTitle) || '',
    chats: ((setting && setting.limitBotChats) || []).map((c) => ({ id: c.id, title: c.title, type: c.type })),
    allowedIds: ((setting && setting.limitBotAllowedIds) || []).map(String),
  };
}

module.exports = { start, stop, notifyCards, notifySoon, sendTest, status, enabled };
