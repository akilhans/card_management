// Limit bot: karta limitga yetganda ruxsat berilgan odamlarga Telegramda ogohlantirish yuboradi.
//
// Ruxsat faqat sayt orqali beriladi: Sozlamalar -> Limit bot -> Telegram ID qo'shish.
//  - Ruxsat berilgan odam botga /start bossa: "Bot ishga tushdi" javobi keladi va u xabarlarni ola boshlaydi.
//  - Ruxsat berilmagan odamga bot umuman javob bermaydi (na /start ga, na tugmaga).
// Xabarda "🔄 O'zgartirishni boshladim" tugmasi bor: bosilganda shu karta haqidagi xabar hamma odamlarda o'chadi.
// Ixtiyoriy: ruxsat berilgan odam botni guruhga qo'shib /start yozsa, saytda o'sha guruhni ham tanlash mumkin.
//
// Token: Railway Variables -> LIMIT_BOT_TOKEN. Telegram Bot API (qo'shimcha kutubxonasiz), tugmalar getUpdates bilan olinadi.
const Card = require('../models/Card');
const Setting = require('../models/Setting');

const TOKEN = () => String(process.env.LIMIT_BOT_TOKEN || '').trim();
const enabled = () => Boolean(TOKEN());
const CALLBACK = 'lim'; // tugma ma'lumoti: "lim:<kartaId>"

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

const keyboard = (data) => ({
  inline_keyboard: [[{ text: "🔄 O'zgartirishni boshladim", callback_data: `${CALLBACK}:${data}` }]],
});

const allowedOf = (setting) => new Set(((setting && setting.limitBotAllowedIds) || []).map(String));

// Xabar oluvchilar: ruxsat berilgan va /start bosgan odamlar + tanlangan guruh (bo'lsa)
function recipients(setting) {
  const allowed = allowedOf(setting);
  const out = ((setting && setting.limitBotChats) || [])
    .filter((c) => c.type === 'private' && allowed.has(String(c.id)))
    .map((c) => String(c.id));
  const group = setting && setting.limitBotChatId;
  if (group && Number(group) < 0 && ((setting.limitBotChats || []).some((c) => c.id === String(group)))) out.push(String(group));
  return [...new Set(out)];
}

// Limitga yangi o'tgan kartalar haqida xabar yuboradi. Har karta uchun bir marta:
// limitNotifiedAt bo'sh bo'lsa yuboriladi (karta qayta faollashganda u tozalanadi).
async function notifyCards(ids) {
  if (!enabled() || !ids || !ids.length) return 0;
  const setting = await Setting.findOne().lean();
  const to = recipients(setting);
  if (!to.length) return 0;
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
    const messages = [];
    for (const chatId of to) {
      try {
        const m = await call('sendMessage', {
          chat_id: chatId,
          text: formatCard(card, limit),
          parse_mode: 'HTML',
          reply_markup: keyboard(card._id),
        });
        messages.push({ chatId: String(chatId), messageId: m.message_id });
      } catch (e) {
        console.warn(`[limit-bot] ${chatId} ga yuborilmadi:`, e.message);
      }
    }
    if (messages.length) {
      // Tugma bosilganda hammadagi xabar o'chirilishi uchun saqlanadi
      await Card.updateOne({ _id: card._id }, { $set: { limitMessages: messages } });
      sent += 1;
    } else {
      // Hech kimga yetmadi: keyingi safar qayta urinish uchun belgini qaytaramiz
      await Card.updateOne({ _id: card._id }, { $set: { limitNotifiedAt: null } }).catch(() => {});
    }
  }
  if (sent) console.log(`[limit-bot] ${sent} ta karta haqida xabar yuborildi (${to.length} ta chat)`);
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
  const to = recipients(setting);
  if (!to.length) throw new Error("Hali hech kim botga /start bosmagan: ruxsat berilgan odam botga /start yozsin");
  for (const chatId of to) {
    await call('sendMessage', {
      chat_id: chatId,
      text: "✅ Card Management: sinov xabari. Limit bo'lgan kartalar haqida xabarlar shu yerga keladi.\nTugmani bosing - xabar o'chadi.",
      reply_markup: keyboard('test'),
    }).catch((e) => console.warn(`[limit-bot] sinov ${chatId}:`, e.message));
  }
  return to.length;
}

// ---- /start va tugma bosilishi (getUpdates) ----
let info = null; // bot haqida: { username }
let polling = false;
let stopped = false;
let offset = 0;

const chatTitle = (chat) =>
  chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || (chat.username ? `@${chat.username}` : String(chat.id));

// /start bosgan chat saqlanadi (shaxsiy chatlar - xabar oluvchilar, guruhlar - tanlash uchun)
async function rememberChat(chat) {
  const item = { id: String(chat.id), title: chatTitle(chat).slice(0, 200), type: chat.type, at: new Date() };
  const setting = await Setting.findOne();
  if (!setting) return;
  const list = (setting.limitBotChats || []).filter((c) => c.id !== item.id);
  list.unshift(item);
  setting.limitBotChats = list.slice(0, 100);
  await setting.save();
}

async function isAllowed(userId) {
  return allowedOf(await Setting.findOne().lean()).has(String(userId));
}

const deleteMsg = (chatId, messageId) => call('deleteMessage', { chat_id: chatId, message_id: messageId });

async function onCallback(q) {
  const data = String(q.data || '');
  // Ruxsatsiz odam: hech qanday javob yo'q (faqat tugmadagi soat belgisi to'xtatiladi)
  if (!data.startsWith(`${CALLBACK}:`) || !(await isAllowed(q.from && q.from.id))) {
    return call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  }
  const who = [q.from.first_name, q.from.last_name].filter(Boolean).join(' ') || q.from.username || '';
  const msg = q.message;
  const cardId = data.slice(CALLBACK.length + 1);

  // Shu karta haqidagi hamma xabarlar (hamma odamlarda) + bosilgan xabarning o'zi
  let targets = [{ chatId: String(msg.chat.id), messageId: msg.message_id }];
  if (cardId !== 'test') {
    const card = await Card.findOneAndUpdate({ _id: cardId }, { $set: { limitMessages: [] } }).lean().catch(() => null);
    targets = targets.concat(((card && card.limitMessages) || []).map((m) => ({ chatId: String(m.chatId), messageId: m.messageId })));
  }
  const seen = new Set();
  for (const t of targets) {
    const k = `${t.chatId}:${t.messageId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    try {
      await deleteMsg(t.chatId, t.messageId);
    } catch (e) {
      // 48 soatdan eski xabarni bot o'chira olmaydi: tugmani olib, belgi qo'yamiz
      await call('editMessageReplyMarkup', { chat_id: t.chatId, message_id: t.messageId, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      await call('sendMessage', {
        chat_id: t.chatId,
        reply_to_message_id: t.messageId,
        text: `✅ O'zgartirish boshlandi${who ? `: ${who}` : ''}`,
      }).catch(() => {});
    }
  }
  await call('answerCallbackQuery', { callback_query_id: q.id, text: 'Qabul qilindi' }).catch(() => {});
  if (cardId !== 'test') console.log(`[limit-bot] karta ${cardId}: o'zgartirish boshlandi${who ? ` (${who})` : ''}`);
}

async function onMessage(m) {
  const text = String(m.text || '');
  if (!/^\/start(@\w+)?(\s|$)/.test(text)) return;
  // Ruxsat berilmagan odamga umuman javob berilmaydi
  if (!(await isAllowed(m.from && m.from.id))) return;
  await rememberChat(m.chat);
  await call('sendMessage', {
    chat_id: m.chat.id,
    text: "✅ Bot ishga tushdi. Limit bo'lgan kartalar haqida xabarlar shu yerga keladi.",
  }).catch(() => {});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loop() {
  while (!stopped) {
    try {
      const updates = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
      for (const u of updates) {
        offset = u.update_id + 1;
        try {
          if (u.callback_query) await onCallback(u.callback_query);
          else if (u.message) await onMessage(u.message);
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
  const chats = (setting && setting.limitBotChats) || [];
  const started = new Map(chats.filter((c) => c.type === 'private').map((c) => [String(c.id), c.title]));
  return {
    enabled: enabled(),
    username: info ? info.username : null,
    // Ruxsat berilgan ID'lar: /start bosganmi va ismi
    users: ((setting && setting.limitBotAllowedIds) || []).map((id) => ({
      id: String(id),
      started: started.has(String(id)),
      name: started.get(String(id)) || '',
    })),
    groupId: (setting && setting.limitBotChatId) || '',
    groups: chats.filter((c) => c.type !== 'private').map((c) => ({ id: c.id, title: c.title })),
  };
}

module.exports = { start, stop, notifyCards, notifySoon, sendTest, status, enabled };
