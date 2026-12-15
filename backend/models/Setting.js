const mongoose = require('mongoose');

const settingSchema = new mongoose.Schema({
  globalLimit: { type: Number, default: 0 },
  limitResetDays: { type: Number, default: 30, min: 1 },
  // Xabarsiz tushumlar yuboriladigan Telegram kanal: @nomi, t.me/nomi yoki -100... raqami (bo'sh bo'lsa yuborilmaydi)
  alertChannel: { type: String, default: '', trim: true },
  // Shundan kichik xabarsiz tushumlar e'tiborga olinmaydi (so'm)
  alertMinAmount: { type: Number, default: 1000, min: 0 },
  // Limit bot (LIMIT_BOT_TOKEN): ogohlantirish yuboriladigan chat va botga /start yozgan chatlar
  limitBotChatId: { type: String, default: '' },
  limitBotChatTitle: { type: String, default: '' },
  // Bot faqat shu Telegram foydalanuvchi ID'lari uchun ishlaydi
  limitBotAllowedIds: { type: [String], default: [] },
  limitBotChats: {
    type: [new mongoose.Schema({ id: String, title: String, type: String, at: Date }, { _id: false })],
    default: [],
  },
});

module.exports = mongoose.model('Setting', settingSchema);
