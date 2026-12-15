# Karta boshqaruvi sayti

Super admin va adminlar uchun sayt: kartalar bo'limlar (KZT, RUB, TJS...) va egalar bo'yicha, adminlarga
biriktirish, kartani "olish", limit va avtomatik qayta faollashtirish. Telegram botlardagi xabarlardan har bir
kartaning balansi **real vaqtda** avtomatik olinadi.

## Tarkibi
- `backend/` : server (Node.js, Express, MongoDB) - Railway'da ishlaydi
- `frontend/` : sayt (React) - Vercel'da ishlaydi

## Bu versiyada yangi
- Saytdagi **Telegram** bo'limi: telefon raqam + Telegramga kelgan kod bilan akkaunt ulash (2 bosqichli parol
  ham qo'llanadi). Balanslar real vaqtda olinadi, ehtiyot uchun har 30 daqiqada to'liq tekshiruv.
- Kartalar jadvallarida **Balans** ustuni va yuqorida **Umumiy balans**. Balans limitga yetsa karta o'zi
  "Limit bo'lgan kartalar" ga o'tadi. Sozlamalarda limit o'zgarsa ham darhol qo'llanadi.
- Karta qo'shishda bank O'zbekiston banklari ro'yxatidan tanlanadi (`frontend/src/banks.js`).
- Kartalar sahifasi har 15 soniyada o'zi yangilanadi.
- 30 daqiqa harakatsizlikdan keyin avtomatik chiqish, aniqroq login xatolari, favicon.
- Xavfsizlik: kodga yozilgan tayyor login/parollar olib tashlandi (`routes/auth.js`, `seed.js`).

## Backend sozlamalari (Railway -> Variables)
| Nomi | Nima |
|---|---|
| `MONGO_URI`, `JWT_SECRET` | avvalgidek |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | super admin. Server har ishga tushganda bazadagi super adminni shunga moslaydi |
| `TG_API_ID`, `TG_API_HASH` | my.telegram.org -> API development tools (bir marta, hamma akkauntlar uchun) |
| `TG_SESSION_SECRET` | Telegram seanslarini shifrlash kaliti (uzun tasodifiy qator, keyin o'zgartirmang) |
| `CORS_ORIGINS` | ixtiyoriy: qo'shimcha frontend manzillari (vergul bilan) |
| `TG_REALTIME`, `TG_EVERY_MINUTES` | ixtiyoriy: real vaqtni o'chirish (`0`) va to'liq tekshiruv oralig'i (standart 30) |

Backendga yangi `telegram` kutubxonasi qo'shilgan. `backend/package-lock.json` ataylab olib tashlangan: eski fayl
yangi kutubxonani bilmagani uchun Railway'da o'rnatish xato berardi. Railway endi `npm install` bilan o'zi o'rnatadi.
Xohlasangiz, kompyuterda `backend` papkasida `npm install` qilib, yangi `package-lock.json` ni yuklashingiz mumkin.

## Frontend
Backend manzili `frontend/src/api/axios.js` da (Railway manzili), avvalgidek.

## Telegram ulash
1. Yuqoridagi `TG_*` sozlamalarini kiriting va backendni qayta ishga tushiring.
2. Saytga super admin bo'lib kiring -> **Telegram** -> **+ Akkaunt ulash**.
3. Telefon raqam va balans xabari keladigan botlarning @nomini yozing -> **Kod yuborish**.
4. Telegram ilovangizga ("Telegram" rasmiy chatiga) kelgan kodni kiriting. 2 bosqichli parol bo'lsa, uni ham.
5. Akkaunt "Ulangan" va "⚡ Real vaqt" bo'ladi. Botdan xabar kelishi bilan balans saytga yoziladi.

Botlarga hech narsa yuborilmaydi, faqat ro'yxatdagi botlarning xabarlari o'qiladi. Kirish kaliti bazada
shifrlangan saqlanadi. Backend bitta nusxada ishlashi kerak (Railway'da replicas = 1).

## Xavfsizlik
- `.env` fayllarini GitHub'ga yuklamang, GitHub loyihasi Private bo'lsin.
- Telegram akkaunt kerak bo'lmay qolsa saytda **Uzish** ni bosing (Telegramdagi seans ham yopiladi).

## Xabarsiz tushumlar → Telegram kanal
Bot balans so'rovi javobida (masalan "💳 Karta/Карта: ... 💸 ...") balans oldingi balansdan oshgan bo'lsa va bu orada
o'tkazma haqida xabar kelmagan bo'lsa, farq **xabarsiz tushum** hisoblanadi (`services/applyBalances.js`).
- Saytda: **Muammolar → Xabarsiz tushumlar**.
- Kanalga: **Sozlamalar → Xabarsiz tushumlar → Telegram kanal** da kanalni yozing (@nomi, t.me/nomi yoki -100...).
  Xabar ulangan Telegram akkaunt nomidan yuboriladi, u kanalda admin bo'lishi kerak. "Sinov xabari" bilan tekshiring.
- "Eng kichik summa" dan kichik tushumlar (foizlar va h.k.) hisobga olinmaydi (standart 1000 so'm).

## Balanslarni yangilash
- **Kartalar → 🔄 Balanslarni yangilash**: (1) akkauntlarda tanlangan buyruqni botlarga yuboradi (masalan "Kartalarim"),
  8 soniya javobni kutadi, (2) oxirgi xabarlarni o'qiydi, (3) balansi yo'q kartalarni bot tarixidan (3000 xabargacha) qidiradi.
- Buyruq **Telegram → akkaunt → Balans so'rash buyrug'i** da tanlanadi (bot buyruqlari va tugmalari avtomatik topiladi).
  Tanlanmagan bo'lsa botlarga hech narsa yuborilmaydi.
- Yangi karta qo'shilganda uning balansi bot tarixidan avtomatik qidiriladi.

## Limit bot
Karta limitga yetganda (balans, qabul qilingan summa yoki limit o'zgarishi bilan) bot ruxsat berilgan odamlarga xabar yuboradi:
"🔴 LIMIT BO'LDI", karta turi va oxirgi 4 raqami, bank, egasi, balans. Xabardagi **🔄 O'zgartirishni boshladim** tugmasi
bosilganda shu karta haqidagi xabar hammada o'chadi (48 soatdan eski bo'lsa, tugma olinib "O'zgartirish boshlandi" yoziladi).
1. @BotFather da bot yarating, tokenini Railway → Variables → `LIMIT_BOT_TOKEN` ga yozing.
2. Saytda **Sozlamalar → Limit bot → Telegram ID qo'shish**: ruxsat faqat shu yerda beriladi.
3. Ruxsat berilgan odam botga `/start` bosadi: "Bot ishga tushdi" javobi keladi va u xabarlarni ola boshlaydi.
   Ruxsati yo'q odamga bot umuman javob bermaydi (na `/start` ga, na tugmaga).
4. Ixtiyoriy: ruxsat berilgan odam botni guruhga qo'shib `/start` yozsa, saytda o'sha guruhni ham tanlash mumkin.
Har karta uchun bitta xabar: karta qayta faollashtirilgandan keyin yana limitga yetsa, yangi xabar keladi.
Kod: `backend/services/limitBot.js`.
