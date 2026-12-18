const mongoose = require('mongoose');

const cardSchema = new mongoose.Schema({
  assignedAdmin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
  type: { type: String, required: true, trim: true },
  number: { type: String, required: true, trim: true },
  expiryDate: { type: String, required: true, trim: true },
  bankName: { type: String, required: true, trim: true },
  cardHolderName: { type: String, required: true, trim: true },
  cardHolderPhone: { type: String, required: true, trim: true },
  status: { type: String, enum: ['ACTIVE', 'LIMIT_REACHED'], default: 'ACTIVE' },
  receivedAmount: { type: Number, default: 0 },
  taken: { type: Boolean, default: false },
  takenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  takenAt: { type: Date, default: null },
  limitReachedAt: { type: Date, default: null },
  // Limit bot shu karta haqida xabar yuborgan vaqt (qayta faollashganda tozalanadi)
  limitNotifiedAt: { type: Date, default: null },
  // Limit bot yuborgan xabarlar (tugma bosilganda hammasi o'chiriladi)
  limitMessages: {
    type: [new mongoose.Schema({ chatId: String, messageId: Number }, { _id: false })],
    default: [],
  },
  // Telegram botdan olingan hozirgi balans
  balance: { type: Number, default: null },
  balanceMessageAt: { type: Date, default: null },
  balanceUpdatedAt: { type: Date, default: null },
  // Joriy limit davrida kartaga tushgan pul (bot xabarlaridagi balans o'sishlari yig'indisi).
  // Limit shu summa YOKI balans globalLimit'ga yetganda ishlaydi. Davr limitResetDays kun.
  incomingTotal: { type: Number, default: 0 },
  incomingSince: { type: Date, default: null },
  // Bank tomonidan bloklangan karta: adminlarga ko'rsatilmaydi va olinmaydi
  blocked: { type: Boolean, default: false },
  blockedAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Card', cardSchema);
