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

// Qisqa yoki boshqacha yozilgan nomlar (kalit ko'rinishida) -> ro'yxatdagi bank kaliti
const KEY_ALIASES = {
  mk: 'mikrokredit',
  ipakyoli: 'ipakyuli',
  ipakbankyoli: 'ipakyuli',
  ipak: 'ipakyuli',
  sqb: 'sanoatqurilish',
  nbu: 'milliy',
  qqb: 'qishloqqurilish',
};

// Bank nomini solishtirish uchun kalit: "Hamkor Bank", "hamkorbank", "HAMKOR" -> "hamkor"
const bankKey = (s) => {
  const k = String(s || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/banki?$/, '');
  return KEY_ALIASES[k] || k;
};

// Har xil yozilgan bank nomini ro'yxatdagi nomga moslaydi (topilmasa null)
export const matchBank = (name) => {
  const key = bankKey(name);
  if (!key) return null;
  const abbr = String(name).toLowerCase().replace(/[^a-z]/g, '');
  return (
    UZ_BANKS.find((b) => bankKey(b) === key) ||
    UZ_BANKS.find((b) => {
      const m = b.match(/\(([^)]+)\)/);
      return m && m[1].toLowerCase() === abbr;
    }) ||
    null
  );
};
