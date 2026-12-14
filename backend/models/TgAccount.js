const mongoose = require('mongoose');

// Saytga ulangan Telegram akkaunt (balans xabarlarini o'qish uchun)
const tgAccountSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  apiId: { type: Number, required: true },
  apiHashEnc: { type: String, required: true },
  sessionEnc: { type: String, default: '' },
  phoneCodeHash: { type: String, default: '' },
  // code: kod kutilmoqda, password: 2 bosqichli parol kutilmoqda, active: ishlayapti, error: qayta ulash kerak
  status: { type: String, enum: ['code', 'password', 'active', 'error'], default: 'code' },
  bots: { type: [String], default: [] },
  enabled: { type: Boolean, default: true },
  lastRunAt: { type: Date, default: null },
  lastResult: { type: Object, default: null },
  lastError: { type: String, default: '' },
  // Real vaqt rejimida oxirgi kelgan balans xabari
  lastLiveAt: { type: Date, default: null },
  liveUpdates: { type: Number, default: 0 },
  // "Balanslarni yangilash" da botga yuboriladigan buyruq: { botnomi (kichik harf): '/balance' yoki tugma matni }
  balanceCommands: { type: Object, default: {} },
  // Shu akkauntda topilgan xabarsiz tushumlar yuboriladigan kanal/guruh (akkaunt u yerda admin bo'lishi kerak)
  alertChat: {
    type: new mongoose.Schema(
      {
        id: { type: String, required: true }, // Telegram ichki raqami
        accessHash: { type: String, default: '' }, // kanal uchun
        kind: { type: String, enum: ['channel', 'chat'], default: 'channel' },
        title: { type: String, default: '' },
      },
      { _id: false }
    ),
    default: null,
  },
}, { timestamps: true });

module.exports = mongoose.model('TgAccount', tgAccountSchema);
