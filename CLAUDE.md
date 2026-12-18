# Card Management: Claude uchun ish tartibi

- Foydalanuvchiga har doim o'zbek tilida (lotin) javob bering. Ortiqcha dizayn o'zgartirmang: mavjud ko'rinishni saqlab, faqat kerakli elementni qo'shing.
- Ishni boshlashdan oldin: `git pull` (foydalanuvchi bir nechta kompyuterdan ishlaydi).
- Har bir o'zgarishdan keyin:
  1. Backend o'zgarsa: `node --check` bilan sintaksisni tekshiring. `backend/services/parse.js` o'zgarsa, `.github/workflows/backend-ci.yml` dagi parser tekshiruvini lokal ishga tushiring.
  2. Frontend o'zgarsa: `npm --prefix frontend run build` xatosiz yig'ilishini tekshiring (kerak bo'lsa avval `npm --prefix frontend ci`).
  3. `git add -A` va commit, keyin `git push` (repozitoriya: github.com/akilhans/card_management, egasi akilhans; biz dadaxanovserver17 hamkor sifatida `main` ga push qilamiz).
- Deploy o'zi bo'ladi, qo'lda hech narsa ishga tushirilmaydi:
  - Backend: Railway (servis easygoing-cat) `main` dan avtomatik deploy qiladi, faqat `backend/**` o'zgarsa va GitHub CI ("Backend CI") o'tgandan keyin. Tekshirish: https://easygoing-cat-production-eeff.up.railway.app/health — `ok: true`, `telegramLive` ulangan akkauntlar soni.
  - Frontend: Vercel `main` dan avtomatik yig'adi: https://card-management-gilt.vercel.app
- Railway'da replika soni doim 1 bo'lsin: Telegram seanslari ikki serverdan bir vaqtda ulansa bekor bo'ladi.
- Maxfiy qiymatlar (MONGO_URI, JWT_SECRET, TG_API_ID/HASH, kalitlar) faqat Railway Variables'da; repozitoriyaga yozmang. ADMIN_USERNAME/ADMIN_PASSWORD ataylab o'rnatilmagan (super adminni qayta yozib yuboradi).
- Telegram botlaridan balans o'qish: `backend/services/parse.js` (o'zbek va rus tilidagi CardXabar/HumoCard xabarlari), yozish: `backend/services/applyBalances.js`. Botlarga faqat "Balanslarni yangilash" tugmasi bosilganda balans so'rash buyrug'i yuboriladi (`backend/services/refresh.js`, VNM Card Management bilan bir xil); boshqa paytda botlarga hech narsa yuborilmaydi. Xabarsiz tushumlar: `backend/services/alerts.js` (akkaunt admin bo'lgan Telegram kanalga).
- Pullik xizmatlar (masalan, rasmdan karta o'qish uchun AI) qo'shilmasin: foydalanuvchi har so'rov uchun to'lashni xohlamaydi.
- Foydalanuvchi asosan umumiy portaldan foydalanadi: https://frontend-production-e35b49f9.up.railway.app (repo: github.com/dadaxanovserver17/vnm-card-management, yopiq). Uning `/bank/` bo'limi shu saytning nusxasi (`bank-frontend/`, server shu easygoing-cat). Shu repodagi `frontend/` o'zgarsa, o'zgarishni `vnm-card-management/bank-frontend/` ga ham ko'chiring va portalni yuklang: o'sha repo ildizida `railway up . --path-as-root --service frontend --ci` (Railway loyihasi "VNM Card Management"; GitHub'dan avtomatik deploy yo'q). VNM bo'limi (`frontend/`, `backend/`) alohida server; backend: `railway up backend --path-as-root --service backend --ci`.
