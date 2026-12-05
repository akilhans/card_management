require("dotenv").config();

// telegram kutubxonasi ulanish uzilganda "Error: TIMEOUT"ni to'liq stack bilan console.error ga yozadi
// va o'zi qayta ulanadi. Bu shovqinni bitta qisqa ogohlantirishga aylantiramiz va ulanishlarni tekshirtiramiz.
const originalConsoleError = console.error.bind(console);
let lastTgTimeoutLog = 0;
console.error = (...args) => {
  const e = args[0];
  if (e instanceof Error && e.message === "TIMEOUT" && /[\\/]telegram[\\/]/.test(e.stack || "")) {
    const now = Date.now();
    if (now - lastTgTimeoutLog > 60 * 1000) {
      lastTgTimeoutLog = now;
      console.warn("[telegram] ulanish vaqtincha uzildi (TIMEOUT), qayta ulanmoqda");
    }
    try {
      require("./services/telegramLive").onTimeout();
    } catch {
      /* ignore */
    }
    return;
  }
  originalConsoleError(...args);
};

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const cron = require("node-cron");
const connectDB = require("./config/db");
const ensureSuperAdmin = require("./config/ensureSuperAdmin");
const autoReactivateCards = require("./jobs/autoReactivateCards");

const app = express();

const dns = require("dns");

// Use public DNS servers
dns.setServers(["1.1.1.1", "8.8.8.8"]);

app.use(
  cors({
    origin: [
      "http://localhost:3000",
      "http://localhost:3001",
      "http://localhost:5173",
      "https://card-management-git-main-akilhans-projects.vercel.app",
      "https://card-management-gilt.vercel.app",
      "https://card-management-c11w.vercel.app",
      // Qo'shimcha manzillar: CORS_ORIGINS (vergul bilan)
      ...(process.env.CORS_ORIGINS || "")
        .split(",")
        .map((o) => o.trim().replace(/\/$/, ""))
        .filter(Boolean),
    ],
    credentials: true,
  })
);

// Karta rasmi base64 bo'lib keladi, shuning uchun faqat shu manzilga kattaroq limit
app.use("/api/cards/scan", express.json({ limit: "15mb" }));
app.use(express.json());

// Connect to database on startup (non-blocking)
connectDB()
  .then(() => console.log("✓ Database connected successfully"))
  .then(ensureSuperAdmin)
  .catch((err) => console.warn("⚠ Database connection failed, will retry on next request:", err.message));

app.use("/api/auth", require("./routes/auth"));
app.use("/api/users", require("./routes/users"));
app.use("/api/cards", require("./routes/cards"));
app.use("/api/departments", require("./routes/departments"));
app.use("/api/settings", require("./routes/settings"));
app.use("/api/balances", require("./routes/balances"));
app.use("/api/cron", require("./routes/cron"));
app.use("/api/telegram", require("./routes/telegram"));

const CRON_TIMEZONE = process.env.CRON_TIMEZONE || "Asia/Tashkent";

if (process.env.VERCEL !== "1") {
  cron.schedule(
    "0 0 * * *",
    async () => {
      try {
        await connectDB();
        await autoReactivateCards();
      } catch (err) {
        console.error("[cron] Auto-reactivation error:", err.message);
      }
    },
    { timezone: CRON_TIMEZONE }
  );
  console.log(`[cron] Daily auto-reactivation scheduled (00:00 ${CRON_TIMEZONE})`);

  // Telegram balanslari shu serverning o'zida o'qiladi.
  // Real vaqt: botdan xabar kelishi bilan darhol yoziladi (TG_REALTIME=0 bilan o'chiriladi).
  const realtime = process.env.TG_REALTIME !== "0";
  if (realtime) require("./services/telegramLive").startRealtime();
  // Ehtiyot uchun davriy to'liq tekshiruv (real vaqtda o'tkazib yuborilgan xabarlar uchun)
  const tgEvery = Math.max(1, Number(process.env.TG_EVERY_MINUTES) || (realtime ? 30 : 10));
  const { readAllAccounts } = require("./services/telegram");
  cron.schedule(`*/${tgEvery} * * * *`, async () => {
    try {
      await connectDB();
      const r = await readAllAccounts();
      if (r.length) console.log(`[telegram] ${r.length} ta akkaunt tekshirildi`);
    } catch (err) {
      console.error("[telegram] O'qish xatosi:", err.message);
    }
  });
  console.log(`[telegram] To'liq tekshiruv har ${tgEvery} daqiqada`);
}

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Card Management Backend is running",
  });
});

// Railway healthcheck: server va baza ishlayaptimi
app.get("/health", (req, res) => {
  const dbOk = mongoose.connection.readyState === 1;
  let telegramLive = 0;
  try {
    telegramLive = require("./services/telegramLive").liveCount();
  } catch {
    /* ignore */
  }
  res.status(dbOk ? 200 : 503).json({
    ok: dbOk,
    db: dbOk ? "connected" : "disconnected",
    telegramLive,
    uptimeSec: Math.round(process.uptime()),
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;
