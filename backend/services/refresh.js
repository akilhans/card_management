// Balanslarni majburiy yangilash:
//  1) botlarga balans so'rash buyrug'i yuboriladi (akkauntda buyruq tanlangan bo'lsa),
//  2) balansi hali yo'q kartalar bot tarixidan chuqur qidiriladi (oxirgi 3000 ta xabargacha),
//  3) oddiy to'liq tekshiruv.
// Yangi karta qo'shilganda ham (2) avtomatik ishlaydi.
const Card = require('../models/Card');
const TgAccount = require('../models/TgAccount');
const { parseAll } = require('./parse');
const { applyBalances, last4Of } = require('./applyBalances');
const tg = require('./telegram');
const live = require('./liveRegistry');

const DEEP_LIMIT = Number(process.env.TG_DEEP_MESSAGES || 3000);
const REPLY_WAIT_MS = Number(process.env.TG_REPLY_WAIT_MS || 8000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (name) => String(name || '').trim().split(/\s+/)[0];

async function withClient(acc, fn) {
  const shared = live.get(String(acc._id));
  const own = !(shared && shared.client.connected);
  const client = own ? await tg.openClient(acc) : shared.client;
  try {
    return await fn(client, own ? null : client);
  } finally {
    if (own) await tg.closeClient(client);
  }
}

// Faqat aynan ro'yxatdagi nomli botni oladi (boshqa chat o'qilmaydi va yozilmaydi)
async function botEntity(client, username) {
  const entity = await client.getEntity(username);
  const names = [entity.username, ...(entity.usernames || []).map((u) => u.username)]
    .filter(Boolean)
    .map((n) => String(n).toLowerCase());
  if (!names.includes(String(username).toLowerCase())) throw new Error(`@${username}: nomi mos kelmadi`);
  return entity;
}

// Bot tarixidan berilgan oxirgi 4 raqamlarning eng yangi balansini topadi
async function deepScan(client, bots, wanted) {
  const found = new Map(); // last4 -> item
  for (const bot of bots || []) {
    const left = () => [...wanted].some((l4) => !found.has(l4));
    if (!left()) break;
    let entity;
    try {
      entity = await botEntity(client, bot);
    } catch {
      continue;
    }
    const seenHere = new Set();
    const take = (m) => {
      const messageDate = new Date(m.date * 1000).toISOString();
      for (const p of parseAll(m.message)) {
        if (!wanted.has(p.last4) || seenHere.has(p.last4)) continue;
        seenHere.add(p.last4);
        const prev = found.get(p.last4);
        if (!prev || prev.messageDate < messageDate) found.set(p.last4, { ...p, messageDate });
      }
    };
    // 1) Tez yo'l: Telegram qidiruvi (oxirgi 4 raqam bo'yicha, eng yangisidan)
    for (const l4 of wanted) {
      try {
        for await (const m of client.iterMessages(entity, { search: l4, limit: 15 })) {
          take(m);
          if (seenHere.has(l4)) break;
        }
      } catch { /* qidiruv ishlamasa pastdagi to'liq ko'rish bor */ }
    }
    if ([...wanted].every((l4) => seenHere.has(l4))) continue;
    // 2) Qidiruv topmaganlari: tarixni ko'rib chiqish
    for await (const m of client.iterMessages(entity, { limit: DEEP_LIMIT })) {
      take(m);
      if ([...wanted].every((l4) => seenHere.has(l4))) break;
    }
  }
  return [...found.values()];
}

// Balansi yo'q kartalarni hamma akkauntlarning bot tarixidan qidiradi (akkauntlar bir vaqtda)
async function findMissing(last4List) {
  const wanted = new Set(last4List.filter((l) => /^\d{4}$/.test(l)));
  if (!wanted.size) return { searched: 0, updated: 0, notFound: [] };
  const accounts = await TgAccount.find({ status: 'active', enabled: true });
  const got = new Set();
  let updated = 0;
  await Promise.all(
    accounts.map(async (acc) => {
      try {
        const items = await withClient(acc, (client) => deepScan(client, acc.bots, wanted));
        if (!items.length) return;
        const r = await applyBalances(items, { ownerPhone: acc.phone, accountName: short(acc.name), accountId: acc._id });
        updated += r.updated;
        items.forEach((i) => got.add(i.last4));
      } catch (e) {
        console.warn(`[yangilash] ${short(acc.name)}: qidiruvda xato:`, tg.friendly(e));
      }
    })
  );
  return { searched: wanted.size, updated, notFound: [...wanted].filter((l) => !got.has(l)) };
}

// Akkauntda tanlangan buyruqlarni botlarga yuboradi (bot javobini real vaqt rejimi o'zi yozadi)
// Bot buyruqlari va tugmalaridan balans so'raydiganini o'zi tanlaydi
const BAD = /qo.?sh|add|добав|o.?chir|удал|delete|blok|блок|block|o.?tkaz|перевод|transfer|to.?lov|оплат|pay|sozla|настро|setting|til\b|язык|lang|help|yordam|помощ|start|restart|aloqa|связ|contact|history|tarix|истор|выписк/i;
function scoreAction(text) {
  const t = String(text || '');
  if (!t || BAD.test(t)) return 0;
  if (/balans|баланс|balance/i.test(t)) return 3;
  if (/kart|карт|card/i.test(t)) return 2;
  if (/hisob|сч[её]т|account|mablag|средств/i.test(t)) return 1;
  return 0;
}
// Ma'lum botlar uchun tayyor buyruqlar
const KNOWN = { cardxabarbot: '💰 Баланс карты', humocardbot: '💰 Баланс' };

async function pickCommand(client, entity, logName, limit = 200) {
  const { Api } = require('telegram');
  const options = [];
  const seen = { keyboard: new Set(), inline: new Set(), commands: [] };
  try {
    const full = await client.invoke(new Api.users.GetFullUser({ id: entity }));
    const info = full.fullUser && full.fullUser.botInfo;
    for (const c of (info && info.commands) || []) {
      seen.commands.push('/' + c.command);
      options.push({ text: `/${c.command}`, score: Math.max(scoreAction(c.command), scoreAction(c.description)) });
    }
  } catch { /* buyruqlar ro'yxati yo'q */ }
  const msgs = [];
  for await (const m of client.iterMessages(entity, { limit })) msgs.push(m);
  // Eng ishonchli: ilgari foydalanuvchi yozgan/bosgan matndan keyin bot balans ro'yxatini yuborgan bo'lsa, o'sha matn
  for (let i = 0; i < msgs.length - 1; i++) {
    const m = msgs[i];
    const prev = msgs[i + 1]; // undan oldingi xabar
    if (m.out || !prev || !prev.out || !prev.message) continue;
    const t = prev.message.trim();
    if (t.length > 40 || BAD.test(t)) continue;
    if (parseAll(m.message).some((p) => p.kind === 'overview')) options.push({ text: t, score: 5 });
  }
  for (const m of msgs) {
    const rm = m.replyMarkup;
    if (!rm) continue;
    for (const row of rm.rows || []) for (const btn of row.buttons || []) {
      if (!btn.text) continue;
      if (rm.className === 'ReplyKeyboardMarkup') {
        seen.keyboard.add(btn.text);
        options.push({ text: btn.text, score: scoreAction(btn.text) + 0.5 });
      } else seen.inline.add(btn.text);
    }
  }
  const best = options.filter((o) => o.score >= 1).sort((x, y) => y.score - x.score)[0];
  if (!best && logName) {
    console.log(`[yangilash] ${logName}: variantlar: buyruqlar=[${seen.commands.join(', ')}] tugmalar=[${[...seen.keyboard].join(' | ')}] ichki=[${[...seen.inline].slice(0, 15).join(' | ')}] xabarlar=${msgs.length}`);
  }
  return best ? best.text : '';
}

// Har bir botga balans so'rash buyrug'ini yuboradi: tanlangani bo'lsa shuni, bo'lmasa o'zi topganini.
// shared: boshqa akkauntlar shu bot uchun topgan buyruqlar (bot bir xil bo'lsa buyruq ham bir xil)
async function requestFromBots(acc, shared = {}) {
  if (!(acc.bots || []).length) return 0;
  const chosen = acc.balanceCommands || {};
  return withClient(acc, async (client) => {
    let sent = 0;
    let learned = false;
    for (const bot of acc.bots) {
      const key = bot.toLowerCase();
      try {
        const entity = await botEntity(client, bot);
        let text = chosen[key] || shared[key] || KNOWN[key];
        if (!text) text = await pickCommand(client, entity, '');
        if (!text) {
          // Tugmalar ko'rinmasa: /start yuborib, bot ko'rsatgan menyudan tanlaymiz
          await client.sendMessage(entity, { message: '/start' });
          await sleep(3000);
          text = await pickCommand(client, entity, `${short(acc.name)} @${bot}`, 10);
          if (!text) {
            console.log(`[yangilash] ${short(acc.name)}: @${bot} da balans buyrug'i topilmadi`);
            continue;
          }
          console.log(`[yangilash] ${short(acc.name)}: @${bot} uchun buyruq topildi: ${text}`);
        }
        if (chosen[key] !== text) {
          chosen[key] = text;
          learned = true;
        }
        shared[key] = text;
        await client.sendMessage(entity, { message: String(text) });
        sent += 1;
      } catch (e) {
        console.warn(`[yangilash] ${short(acc.name)}: @${bot} ga buyruq yuborilmadi:`, tg.friendly(e));
      }
    }
    if (learned && acc.save) {
      acc.balanceCommands = { ...chosen };
      acc.markModified('balanceCommands');
      await acc.save().catch(() => {});
    }
    return sent;
  });
}

// Bot qanday buyruqlarni qabul qiladi: /komandalar va pastki klaviatura tugmalari
async function botActions(acc) {
  const { Api } = require('telegram');
  return withClient(acc, async (client) => {
    const out = [];
    for (const bot of acc.bots || []) {
      const item = { bot, commands: [], buttons: [], current: (acc.balanceCommands || {})[bot.toLowerCase()] || '' };
      try {
        const entity = await botEntity(client, bot);
        try {
          const full = await client.invoke(new Api.users.GetFullUser({ id: entity }));
          const info = full.fullUser && full.fullUser.botInfo;
          item.commands = ((info && info.commands) || []).map((c) => ({ text: `/${c.command}`, hint: c.description || '' }));
        } catch { /* buyruqlar ro'yxati yo'q */ }
        const btn = new Set();
        for await (const m of client.iterMessages(entity, { limit: 40 })) {
          const rm = m.replyMarkup;
          if (!rm || rm.className !== 'ReplyKeyboardMarkup') continue;
          for (const row of rm.rows || []) for (const b of row.buttons || []) if (b.text) btn.add(b.text);
        }
        item.buttons = [...btn];
      } catch (e) {
        item.error = tg.friendly(e);
      }
      out.push(item);
    }
    return out;
  });
}

// "Balanslarni yangilash" tugmasi
let running = null;
async function refreshAll() {
  if (running) return running;
  running = (async () => {
    const accounts = await TgAccount.find({ status: 'active', enabled: true });
    const t0 = Date.now();
    step('Botlarga balans so\'rovi yuborilmoqda');
    // Boshqa akkauntlar topgan buyruqlar ham ishlatiladi: avval sozlanganlar, keyin ketma-ket
    const shared = {};
    for (const a of accounts) for (const [k, v] of Object.entries(a.balanceCommands || {})) if (v && !shared[k]) shared[k] = v;
    const counts = [];
    for (const acc of accounts) {
      counts.push(
        await requestFromBots(acc, shared).catch((e) => {
          console.warn(`[yangilash] ${short(acc.name)}:`, tg.friendly(e));
          return 0;
        })
      );
    }
    const requested = counts.reduce((a, b) => a + b, 0);
    if (requested) {
      step('Botlar javobi kutilmoqda');
      await sleep(REPLY_WAIT_MS); // javoblarni real vaqt rejimi o'zi yozadi
    }

    step('Balansi yo\'q kartalar bot tarixidan qidirilmoqda');
    const missingCards = await Card.find({ blocked: { $ne: true }, balance: null }, 'number').lean();
    const deep = await findMissing([...new Set(missingCards.map((c) => last4Of(c.number)))]);
    const stillMissing = await Card.find({ blocked: { $ne: true }, balance: null }, 'number type').lean();
    const sec = Math.round((Date.now() - t0) / 1000);
    console.log(`[yangilash] ${sec}s, buyruq: ${requested}, tarixdan topildi: ${deep.updated}, balanssiz qoldi: ${stillMissing.length}`);
    return {
      requested,
      foundDeep: deep.updated,
      seconds: sec,
      stillMissing: stillMissing.map((c) => `${c.type} *${last4Of(c.number)}`),
    };
  })();
  try {
    return await running;
  } finally {
    running = null;
  }
}

// Fonda ishga tushirish: sahifa kutib qolmaydi, holatini /refresh/status dan so'raydi
let job = { state: 'idle', step: '', result: null, error: '', startedAt: null, finishedAt: null };
function step(text) {
  job.step = text;
}
function startRefresh() {
  if (job.state !== 'running') {
    job = { state: 'running', step: 'Boshlanmoqda', result: null, error: '', startedAt: new Date(), finishedAt: null };
    refreshAll()
      .then((r) => Object.assign(job, { state: 'done', result: r, step: '' }))
      .catch((e) => Object.assign(job, { state: 'error', error: tg.friendly(e), step: '' }))
      .finally(() => (job.finishedAt = new Date()));
  }
  return refreshStatus();
}
const refreshStatus = () => ({ ...job });

module.exports = { refreshAll, startRefresh, refreshStatus, findMissing, botActions, requestFromBots };
