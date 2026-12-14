const mongoose = require('mongoose');

// Xabarsiz tushum: bot o'tkazma haqida xabar bermagan, lekin balans so'rovida balans oshgan
const unannouncedReceiptSchema = new mongoose.Schema({
  card: { type: mongoose.Schema.Types.ObjectId, ref: 'Card', default: null },
  type: { type: String, default: '' },
  last4: { type: String, default: '' },
  bankName: { type: String, default: '' },
  cardHolderName: { type: String, default: '' },
  amount: { type: Number, required: true },
  balanceBefore: { type: Number, default: null },
  balanceAfter: { type: Number, default: null },
  messageAt: { type: Date, default: null },
  account: { type: String, default: '' }, // xabar kelgan Telegram akkaunt (qisqa nomi)
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'TgAccount', default: null },
  sentTo: { type: String, default: '' }, // qaysi kanalga yuborilgani
  // Kanalga yuborildimi
  sent: { type: Boolean, default: false },
  sendError: { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('UnannouncedReceipt', unannouncedReceiptSchema);
