// O'zbekistondagi banklar ro'yxati.
// Yangi bank qo'shish kerak bo'lsa, shu ro'yxatga bitta qator qo'shing.
// Takrorlanganlar va ortiqcha bo'shliqlar pastdagi kod bilan o'zi olib tashlanadi.
const BANK_NAMES = [
  'Agrobank',
  'Aloqabank',
  'Anorbank',
  'Asaka Bank',
  'Asia Alliance Bank',
  'BRB',
  'Davr Bank',
  'Garant Bank',
  'Hamkorbank',
  'Hayot Bank',
  'InfinBANK',
  'Invest Finance Bank',
  'Ipak Yuli Bank',
  'Ipoteka Bank',
  'KDB Bank Uzbekistan',
  'Kapitalbank',
  'Madad Invest Bank',
  'Mikrokreditbank',
  'Milliy bank (NBU)',
  'Octobank',
  'Orient Finans Bank',
  'Poytaxt Bank',
  'Qishloq Qurilish Bank (QQB)',
  'Ravnaq-bank',
  'Saderat Bank',
  'Sanoatqurilishbank (SQB)',
  'Savdogar Bank',
  'SmartBank',
  'TBC Bank',
  'Tenge Bank',
  'Trastbank',
  'Turkiston Bank',
  'Turon Bank',
  'Universal Bank',
  'Uzum Bank',
  'Xalq Banki',
  'Ziraat Bank Uzbekistan',
];

// Bir xil nom ikki marta chiqmasligi uchun: bosh/kichik harf va ortiqcha bo'shliqlarga qaramaydi
const unique = new Map();
BANK_NAMES.forEach((name) => {
  const clean = name.replace(/\s+/g, ' ').trim();
  const key = clean.toLowerCase();
  if (clean && !unique.has(key)) unique.set(key, clean);
});

export const UZ_BANKS = Array.from(unique.values()).sort((a, b) => a.localeCompare(b, 'uz'));
