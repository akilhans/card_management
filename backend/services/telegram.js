// Telegram bilan ishlash: akkauntni ulash (telefon, kod, 2 bosqichli parol) va bot xabarlaridan balans o'qish.
// MUHIM: botlarga HECH NARSA YUBORMAYDI, xabarlarni "o'qildi" deb belgilamaydi.
const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { computeCheck } = require('telegram/Password');
const TgAccount = require('../models/TgAccount');
const { encrypt, decrypt } = require('./secret');
const { parseAll } = require('./parse');
const { applyBalances } = require('./applyBalances');
const live = require('./liveRegistry');

const FIRST_LIMIT = Number(process.env.TG_FIRST_MESSAGES || 1500); // birinchi o'qishda har botdan
const RECENT_LIMIT = Number(process.env.TG_RECENT_MESSAGES || 300); // keyingi o'qishlarda har botdan

// Saytda ko'rsatiladigan tushunarli xatolar
const ERRORS = {
  PHONE_NUMBER_INVALID: "Telefon raqam noto'g'ri. +998 bilan to'liq yozing",
  PHONE_NUMBER_BANNED: 'Bu raqam Telegramda bloklangan',
  PHONE_NUMBER_UNOCCUPIED: "Bu raqam Telegramda ro'yxatdan o'tmagan",
  PHONE_CODE_INVALID: "Kod noto'g'ri. Qaytadan kiriting",
  PHONE_CODE_EXPIRED: "Kod eskirgan. \"Kodni qayta yuborish\" ni bosing",
  PHONE_CODE_EMPTY: 'Kodni kiriting',
  PASSWORD_HASH_INVALID: "2 bosqichli parol noto'g'ri",
  API_ID_INVALID: "api_id yoki api_hash noto'g'ri (my.telegram.org dan tekshiring)",
  AUTH_KEY_UNREGISTERED: 'Telegram seansi tugagan (akkauntdan chiqarilgan). Akkauntni qayta ulang',
  SESSION_REVOKED: 'Telegram seansi bekor qilingan. Akkauntni qayta ulang',
  USER_DEACTIVATED: "Telegram akkaunt o'chirilgan",
};

const friendly = (e) => {
  const code = e && (e.errorMessage || e.message) ? String(e.errorMessage || e.message) : 'Noma\'lum xato';
  if (/FLOOD/.test(code)) {
    const sec = Number(e.seconds) || 0;
    return `Telegram juda ko'p urinish deb to'xtatdi. ${sec ? Math.ceil(sec / 60) + ' daqiqadan' : 'Birozdan'} keyin urinib ko'ring`;
  }
  for (const k of Object.keys(ERRORS)) if (code.includes(k)) return ERRORS[k];
  return code;
};
const isSessionDead = (e) => /AUTH_KEY_UNREGISTERED|SESSION_REVOKED|USER_DEACTIVATED|SESSION_EXPIRED/.test(String(e && (e.errorMessage || e.message)));

const apiHashOf = (acc) => decrypt(acc.apiHashEnc);

async function openClient(acc) {
  const client = new TelegramClient(
    new StringSession(acc.sessionEnc ? decrypt(acc.sessionEnc) : ''),
    Number(acc.apiId),
    apiHashOf(acc),
    // Tarmoq uzilsa (TIMEOUT) kutubxona o'zi qayta ulanadi
    { connectionRetries: 5, requestRetries: 3, retryDelay: 2000, autoReconnect: true }
  );
  try { client.setLogLevel('error'); } catch { /* eski versiya */ }
  await client.connect();
  return client;
}

async function closeClient(client) {
  if (!client) return;
  try { await client.destroy(); } catch { try { await client.disconnect(); } catch { /* ignore */ } }
}

const saveSession = (acc, client) => { acc.sessionEnc = encrypt(client.session.save()); };

// 1-qadam: Telegram telefonga (Telegram ilovasiga) kod yuboradi
async function sendCode(acc) {
  const client = await openClient(acc);
  try {
    const r = await client.invoke(new Api.auth.SendCode({
      phoneNumber: acc.phone,
      apiId: Number(acc.apiId),
      apiHash: apiHashOf(acc),
      settings: new Api.CodeSettings({}),
    }));
    if (!r.phoneCodeHash) throw new Error("Telegram kod yubormadi. Birozdan keyin qayta urinib ko'ring");
    acc.phoneCodeHash = r.phoneCodeHash;
    acc.status = 'code';
    acc.lastError = '';
    saveSession(acc, client); // kod qaysi serverga so'ralgan bo'lsa, o'sha ulanish saqlanadi
    await acc.save();
  } finally {
    await closeClient(client);
  }
}

// 2-qadam: kodni tekshiradi. 2 bosqichli parol bo'lsa, holat "password" bo'ladi.
async function submitCode(acc, code) {
  const client = await openClient(acc);
  try {
    try {
      const r = await client.invoke(new Api.auth.SignIn({
        phoneNumber: acc.phone,
        phoneCodeHash: acc.phoneCodeHash,
        phoneCode: String(code).replace(/\D/g, ''),
      }));
      if (r && r.className === 'auth.AuthorizationSignUpRequired') {
        throw Object.assign(new Error('PHONE_NUMBER_UNOCCUPIED'), { errorMessage: 'PHONE_NUMBER_UNOCCUPIED' });
      }
      acc.status = 'active';
    } catch (e) {
      if (String(e.errorMessage || e.message).includes('SESSION_PASSWORD_NEEDED')) {
        acc.status = 'password';
      } else {
        throw e;
      }
    }
    acc.phoneCodeHash = '';
    acc.lastError = '';
    saveSession(acc, client);
    await acc.save();
  } finally {
    await closeClient(client);
  }
}

// 3-qadam (kerak bo'lsa): 2 bosqichli parol
async function submitPassword(acc, password) {
  const client = await openClient(acc);
  try {
    const pw = await client.invoke(new Api.account.GetPassword());
    const check = await computeCheck(pw, String(password));
    await client.invoke(new Api.auth.CheckPassword({ password: check }));
    acc.status = 'active';
    acc.lastError = '';
    saveSession(acc, client);
    await acc.save();
  } finally {
    await closeClient(client);
  }
}

// Akkauntni o'chirishdan oldin Telegramdagi seansni ham yopadi
async function logOut(acc) {
  if (acc.status !== 'active' || !acc.sessionEnc) return;
  let client;
  try {
    client = await openClient(acc);
    await client.invoke(new Api.auth.LogOut());
  } catch { /* seans allaqachon yopilgan bo'lishi mumkin */ } finally {
    await closeClient(client);
  }
}

// Bitta botdagi oxirgi xabarlarni o'qiydi (faqat o'qish)
async function readBot(client, username, limit) {
  const entity = await client.getEntity(username);
  // Xavfsizlik: aynan ro'yxatdagi nomli chat ekanini tekshiramiz (boshqa chat o'qilmaydi)
  const names = [entity.username, ...(entity.usernames || []).map((u) => u.username)]
    .filter(Boolean)
    .map((n) => String(n).toLowerCase());
  if (!names.includes(username.toLowerCase())) {
    throw new Error(`@${username}: nomi mos kelmadi, o'tkazib yuborildi`);
  }
  const found = new Map();
  const lastTx = new Map(); // har karta uchun eng yangi o'tkazma xabari sanasi (xabarsiz tushumni ajratish uchun)
  const points = new Map(); // har karta balanslari tarixi: limit davrida tushgan pulni hisoblash uchun
  for await (const m of client.iterMessages(entity, { limit })) { // eng yangisidan boshlanadi
    const messageDate = new Date(m.date * 1000).toISOString();
    for (const p of parseAll(m.message)) {
      const key = `${p.type || '?'}:${p.last4}`;
      if (!found.has(key)) found.set(key, { ...p, messageDate });
      if (p.kind === 'tx' && !lastTx.has(key)) lastTx.set(key, messageDate);
      points.set(key, [...(points.get(key) || []), { at: messageDate, balance: p.balance }]);
    }
  }
  return [...found.entries()].map(([key, it]) => ({
    ...it,
    ...(lastTx.has(key) ? { prevTxAt: lastTx.get(key) } : {}),
    points: points.get(key) || [],
  }));
}

// Bitta akkauntning hamma botlarini o'qib, balanslarni saytga yozadi
async function readAccount(acc) {
  const limit = acc.lastRunAt ? RECENT_LIMIT : FIRST_LIMIT;
  const result = { found: 0, updated: 0, unmatched: [], ambiguous: [], botErrors: [] };
  // Real vaqt rejimida ochiq turgan ulanish bo'lsa, shuni ishlatamiz (ikkinchi ulanish ochilmaydi)
  const shared = live.get(String(acc._id));
  let client;
  try {
    client = shared && shared.client.connected ? shared.client : await openClient(acc);
    const newest = new Map();
    for (const bot of acc.bots || []) {
      try {
        for (const it of await readBot(client, bot, limit)) {
          const key = `${it.type || '?'}:${it.last4}`;
          const prev = newest.get(key);
          // Bir necha botda: eng yangi xabar olinadi, oxirgi o'tkazma sanasi esa hammasidan eng yangisi
          const prevTxAt = [prev && prev.prevTxAt, it.prevTxAt].filter(Boolean).sort().pop();
          const next = !prev || prev.messageDate < it.messageDate ? it : prev;
          // Balans tarixi hamma botlardan birlashtiriladi
          const points = [...((prev && prev.points) || []), ...(it.points || [])];
          newest.set(key, { ...next, ...(prevTxAt ? { prevTxAt } : {}), points });
        }
      } catch (e) {
        if (isSessionDead(e)) throw e;
        result.botErrors.push(`@${bot}: ${friendly(e)}`);
      }
    }
    const items = [...newest.values()];
    result.found = items.length;
    if (items.length) {
      // Yuborish keyinroq bo'ladi: vaqtinchalik ulanish yopilib qolsa ham, doimiy ulanishlardan yuboriladi
      const sendVia = shared && client === shared.client ? client : null;
      Object.assign(
        result,
        await applyBalances(items, {
          ownerPhone: acc.phone,
          accountName: String(acc.name || '').trim().split(/\s+/)[0],
          accountId: acc._id,
          onReceipts: (list) => require('./alerts').sendReceipts(list, sendVia),
        })
      );
    }
    acc.lastError = result.botErrors.join('; ');
  } catch (e) {
    acc.lastError = friendly(e);
    if (isSessionDead(e)) acc.status = 'error';
  } finally {
    if (!shared || client !== shared.client) await closeClient(client);
  }
  acc.lastRunAt = new Date();
  acc.lastResult = result;
  await acc.save();
  return result;
}

// Hamma faol akkauntlarni o'qiydi (cron va "Hammasini hozir o'qish" tugmasi)
let running = null;
// Saytdagi "Yangilash" tugmasi uchun: qancha akkaunt tekshirilgani
const progress = { running: false, done: 0, total: 0, startedAt: null, finishedAt: null, error: '' };

async function readAllAccounts() {
  if (running) return running; // bir vaqtda ikki marta ishga tushmasin
  running = (async () => {
    const accounts = await TgAccount.find({ status: 'active', enabled: true });
    Object.assign(progress, { running: true, done: 0, total: accounts.length, startedAt: new Date(), finishedAt: null, error: '' });
    const out = [];
    for (const acc of accounts) {
      const r = await readAccount(acc);
      out.push({ name: acc.name, ...r, error: acc.lastError });
      progress.done += 1;
    }
    return out;
  })();
  try {
    return await running;
  } catch (e) {
    progress.error = friendly(e);
    throw e;
  } finally {
    running = null;
    Object.assign(progress, { running: false, finishedAt: new Date() });
  }
}

// Fonda boshlaydi (javobni kutmaydi); holatini readAllStatus() bilan kuzatish mumkin
function startReadAll() {
  if (!running) readAllAccounts().catch((e) => console.warn('[telegram] tekshiruv xatosi:', e.message));
  return readAllStatus();
}
const readAllStatus = () => ({ ...progress, running: Boolean(running) || progress.running });

module.exports = {
  sendCode, submitCode, submitPassword, logOut, readAccount, readAllAccounts, startReadAll, readAllStatus,
  friendly, isSessionDead, openClient, closeClient,
};
