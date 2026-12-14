// Xabarsiz tushumlarni Telegram kanal/guruhga yuborish.
// Har bir akkaunt o'z kanaliga yuboradi (Telegram bo'limida akkaunt admin bo'lgan kanallardan tanlanadi).
// Akkauntga kanal tanlanmagan bo'lsa - Sozlamalardagi umumiy kanalga. Botlarga hech narsa yuborilmaydi.
const { Api } = require('telegram');
const bigInt = require('big-integer');
const Setting = require('../models/Setting');
const TgAccount = require('../models/TgAccount');
const UnannouncedReceipt = require('../models/UnannouncedReceipt');
const live = require('./liveRegistry');

const money = (n) =>
  Number(n || 0)
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const tashkentTime = (d) =>
  new Date(d).toLocaleString('ru-RU', {
    timeZone: 'Asia/Tashkent',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function formatReceipt(r) {
  return [
    '⚠️ XABARSIZ TUSHUM',
    `💳 ${r.type || ''} *${r.last4}${r.bankName ? ` · ${r.bankName}` : ''}`,
    r.cardHolderName ? `👤 ${r.cardHolderName}` : null,
    `➕ ${money(r.amount)} so'm`,
    `💰 Balans: ${money(r.balanceBefore)} → ${money(r.balanceAfter)} so'm`,
    r.messageAt ? `🕒 ${tashkentTime(r.messageAt)}` : null,
    r.account ? `📱 ${r.account}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

// Umumiy kanal matni: "@kanal", "kanal", "https://t.me/kanal", "https://t.me/+XXXX" (yopiq), "-1001234567890"
function channelPeer(raw) {
  const s = String(raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?(t|telegram)\.me\//i, '')
    .replace(/^@/, '')
    .replace(/\/$/, '');
  if (!s) return null;
  const invite = s.match(/^(?:\+|joinchat\/)([\w-]+)$/i);
  if (invite) return { invite: invite[1] };
  if (/^-?\d+$/.test(s)) return Number(s);
  return s;
}

// Akkauntning tanlangan kanali -> InputPeer
function peerOfChat(chat) {
  if (!chat || !chat.id) return null;
  if (chat.kind === 'chat') return new Api.InputPeerChat({ chatId: bigInt(chat.id) });
  return new Api.InputPeerChannel({ channelId: bigInt(chat.id), accessHash: bigInt(chat.accessHash || '0') });
}

// Umumiy kanal matnini shu akkaunt uchun entity ga aylantiradi (yopiq havolada akkaunt a'zo bo'lishi kerak)
async function resolveText(client, peer) {
  if (peer && peer.invite) {
    const r = await client.invoke(new Api.messages.CheckChatInvite({ hash: peer.invite }));
    if (r && r.chat) return r.chat; // akkaunt allaqachon a'zo
    throw new Error("Akkaunt bu yopiq kanalga a'zo emas: uni kanalga admin qilib qo'shing");
  }
  return client.getEntity(peer);
}

const friendlySendError = (e) => {
  const code = String((e && (e.errorMessage || e.message)) || 'xato');
  if (/CHAT_WRITE_FORBIDDEN|CHAT_ADMIN_REQUIRED|CHAT_SEND_PLAIN_FORBIDDEN/.test(code)) {
    return 'Akkaunt kanalga yoza olmaydi: uni kanalga admin qiling (xabar yuborish huquqi bilan)';
  }
  if (/CHANNEL_PRIVATE|CHANNEL_INVALID|PEER_ID_INVALID|INVITE_HASH|USERNAME_NOT_OCCUPIED|USERNAME_INVALID|Cannot find any entity|Could not find/i.test(code)) {
    return "Kanal topilmadi yoki akkaunt u yerda yo'q: akkauntni kanalga admin qilib qo'shing";
  }
  return code;
};

const liveClientOf = (accountId) => {
  const e = accountId ? live.get(String(accountId)) : null;
  return e && e.client && e.client.connected ? e.client : null;
};
const anyLiveClients = () => [...live.values()].map((e) => e.client).filter((c) => c && c.connected);

// Bitta matnni yuborish. Qaytaradi: yuborilgan kanal nomi.
// account bo'lsa va unda kanal tanlangan bo'lsa - o'sha akkaunt orqali o'sha kanalga.
async function sendText(text, { account = null, preferClient = null } = {}) {
  if (account && account.alertChat && account.alertChat.id) {
    const client = (preferClient && preferClient.connected && preferClient) || liveClientOf(account._id);
    if (!client) throw new Error(`"${account.name}" akkaunti hozir ulanmagan`);
    try {
      await client.sendMessage(peerOfChat(account.alertChat), { message: text });
      return account.alertChat.title || 'kanal';
    } catch (e) {
      throw new Error(friendlySendError(e));
    }
  }

  const setting = await Setting.findOne().lean();
  const peer = channelPeer(setting && setting.alertChannel);
  if (peer === null) {
    throw new Error(
      account
        ? `"${account.name}" akkauntiga kanal tanlanmagan (Telegram bo'limida tanlang)`
        : "Kanal tanlanmagan: Telegram bo'limida akkauntga kanal tanlang"
    );
  }
  const clients = [];
  for (const c of [preferClient, account && liveClientOf(account._id), ...anyLiveClients()]) {
    if (c && c.connected && !clients.includes(c)) clients.push(c);
  }
  if (!clients.length) throw new Error("Ulangan Telegram akkaunt yo'q");
  let lastErr = null;
  for (const client of clients) {
    try {
      const entity = await resolveText(client, peer);
      await client.sendMessage(entity, { message: text });
      return entity.title || setting.alertChannel;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(friendlySendError(lastErr));
}

// applyBalances topgan tushumlarni kanalga yuboradi va natijani bazaga yozadi
async function sendReceipts(receipts, preferClient) {
  const accounts = new Map();
  for (const r of receipts) {
    try {
      const key = String(r.accountId || '');
      if (key && !accounts.has(key)) accounts.set(key, await TgAccount.findById(r.accountId).lean());
      const account = key ? accounts.get(key) : null;
      const to = await sendText(formatReceipt(r), { account, preferClient });
      await UnannouncedReceipt.updateOne({ _id: r._id }, { $set: { sent: true, sendError: '', sentTo: to } });
    } catch (e) {
      console.warn(`[xabarsiz] *${r.last4} kanalga yuborilmadi:`, e.message);
      await UnannouncedReceipt.updateOne({ _id: r._id }, { $set: { sent: false, sendError: e.message } });
    }
  }
}

// Akkaunt admin bo'lgan (xabar yoza oladigan) kanal va guruhlar
async function listAdminChats(client) {
  const out = [];
  for await (const d of client.iterDialogs({})) {
    const e = d.entity;
    if (!e) continue;
    if (e.className === 'Channel') {
      if (e.left) continue;
      const canPost = e.creator || (e.adminRights && (e.broadcast ? e.adminRights.postMessages : true));
      if (!canPost) continue;
      out.push({
        id: String(e.id),
        accessHash: String(e.accessHash || '0'),
        kind: 'channel',
        title: e.title || '',
        username: e.username || '',
        type: e.broadcast ? 'Kanal' : 'Guruh',
        role: e.creator ? 'egasi' : 'admin',
      });
    } else if (e.className === 'Chat') {
      if (e.deactivated || e.left) continue;
      if (!(e.creator || e.adminRights)) continue;
      out.push({ id: String(e.id), accessHash: '', kind: 'chat', title: e.title || '', username: '', type: 'Guruh', role: e.creator ? 'egasi' : 'admin' });
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

module.exports = { sendReceipts, sendText, formatReceipt, channelPeer, listAdminChats, peerOfChat };
