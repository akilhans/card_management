import React, { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../../api/axios';

const formatDate = (date) =>
  new Date(date).toLocaleDateString('uz-UZ', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

const addDays = (date, days) => {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
};

export default function Settings() {
  const [globalLimit, setGlobalLimit] = useState('');
  const [limitResetDays, setLimitResetDays] = useState('');
  const [current, setCurrent] = useState(null);
  const [limitCards, setLimitCards] = useState([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  // Xabarsiz tushumlar kanali
  const [alertChannel, setAlertChannel] = useState('');
  const [alertMinAmount, setAlertMinAmount] = useState('1000');
  const [alertMsg, setAlertMsg] = useState({ ok: '', err: '' });
  const [alertBusy, setAlertBusy] = useState(false);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await api.get('/settings');
      setCurrent(res.data);
      setGlobalLimit(res.data.globalLimit.toString());
      setLimitResetDays((res.data.limitResetDays ?? 30).toString());
      setAlertChannel(res.data.alertChannel || '');
      setAlertMinAmount(String(res.data.alertMinAmount ?? 1000));
    } catch (err) {
      console.error(err);
    }
  }, []);

  const saveAlert = async (e) => {
    e.preventDefault();
    setAlertMsg({ ok: '', err: '' });
    try {
      const res = await api.put('/settings', { alertChannel, alertMinAmount });
      setCurrent(res.data);
      setAlertMsg({ ok: 'Saqlandi', err: '' });
    } catch (err) {
      setAlertMsg({ ok: '', err: err.response?.data?.message || 'Xatolik yuz berdi' });
    }
  };

  const testAlert = async () => {
    setAlertMsg({ ok: '', err: '' });
    setAlertBusy(true);
    try {
      await api.post('/unannounced/test');
      setAlertMsg({ ok: "Sinov xabari kanalga yuborildi. Telegramda tekshiring", err: '' });
    } catch (err) {
      setAlertMsg({ ok: '', err: err.response?.data?.message || 'Yuborib bo\'lmadi' });
    } finally {
      setAlertBusy(false);
    }
  };

  // Limit bot: ruxsat berilgan Telegram ID'lar faqat shu yerda qo'shiladi
  const [bot, setBot] = useState(null);
  const [newId, setNewId] = useState('');
  const [botGroup, setBotGroup] = useState('');
  const [botMsg, setBotMsg] = useState({ ok: '', err: '' });
  const [botBusy, setBotBusy] = useState(false);

  const fetchBot = useCallback(async () => {
    try {
      const res = await api.get('/settings/limit-bot');
      setBot(res.data);
      setBotGroup(res.data.groupId || '');
    } catch (err) {
      console.error(err);
    }
  }, []);

  const saveIds = async (ids, okText) => {
    setBotMsg({ ok: '', err: '' });
    try {
      await api.put('/settings', { limitBotAllowedIds: ids });
      await fetchBot();
      setBotMsg({ ok: okText, err: '' });
      return true;
    } catch (err) {
      setBotMsg({ ok: '', err: err.response?.data?.message || 'Xatolik yuz berdi' });
      return false;
    }
  };

  const addId = async (e) => {
    e.preventDefault();
    const id = newId.trim();
    if (!/^\d{3,15}$/.test(id)) {
      setBotMsg({ ok: '', err: "Telegram ID faqat raqamlardan iborat bo'ladi" });
      return;
    }
    const ids = (bot?.users || []).map((u) => u.id);
    if (ids.includes(id)) {
      setBotMsg({ ok: '', err: "Bu ID allaqachon qo'shilgan" });
      return;
    }
    if (await saveIds([...ids, id], "Qo'shildi. Endi u odam botga /start bossin")) setNewId('');
  };

  const removeId = async (id) => {
    if (!window.confirm(`${id} ID'ning ruxsati olib tashlansinmi?`)) return;
    await saveIds((bot?.users || []).map((u) => u.id).filter((x) => x !== id), "Ruxsat olib tashlandi");
  };

  const saveGroup = async (value) => {
    setBotGroup(value);
    setBotMsg({ ok: '', err: '' });
    try {
      await api.put('/settings', { limitBotChatId: value });
      await fetchBot();
      setBotMsg({ ok: 'Saqlandi', err: '' });
    } catch (err) {
      setBotMsg({ ok: '', err: err.response?.data?.message || 'Xatolik yuz berdi' });
    }
  };

  const testBot = async () => {
    setBotMsg({ ok: '', err: '' });
    setBotBusy(true);
    try {
      const res = await api.post('/settings/limit-bot/test');
      setBotMsg({ ok: `Sinov xabari ${res.data.count} ta chatga yuborildi. Telegramda tugmani bosib tekshiring`, err: '' });
    } catch (err) {
      setBotMsg({ ok: '', err: err.response?.data?.message || "Yuborib bo'lmadi" });
    } finally {
      setBotBusy(false);
    }
  };

  const fetchLimitCards = useCallback(async () => {
    try {
      const res = await api.get('/cards');
      setLimitCards(res.data.filter((c) => c.status === 'LIMIT_REACHED' && c.limitReachedAt));
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
    fetchLimitCards();
    fetchBot();
  }, [fetchSettings, fetchLimitCards, fetchBot]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSaved(false);

    const parsedResetDays = parseInt(limitResetDays, 10);
    if (isNaN(parsedResetDays) || parsedResetDays < 1) {
      setError('Qayta faollashtirish muddati kamida 1 kun bo\'lishi kerak');
      return;
    }

    try {
      const res = await api.put('/settings', {
        globalLimit: parseFloat(globalLimit),
        limitResetDays: parsedResetDays,
      });
      setCurrent(res.data);
      setGlobalLimit(res.data.globalLimit.toString());
      setLimitResetDays((res.data.limitResetDays ?? parsedResetDays).toString());
      setSaved(true);
      fetchLimitCards();
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err.response?.data?.message || 'Xatolik yuz berdi');
    }
  };

  const savedResetDays = current?.limitResetDays ?? 30;
  const previewResetDays = parseInt(limitResetDays, 10) || savedResetDays;

  const filteredLimitCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return limitCards;
    return limitCards.filter((card) => {
      return (
        String(card.number || '').toLowerCase().includes(q) ||
        String(card.cardHolderName || '').toLowerCase().includes(q) ||
        String(card.cardHolderPhone || '').toLowerCase().includes(q) ||
        String(card.bankName || '').toLowerCase().includes(q) ||
        String(card.type || '').toLowerCase().includes(q) ||
        String(card.assignedAdmin?.username || '').toLowerCase().includes(q)
      );
    });
  }, [limitCards, searchQuery]);

  const totalPages = Math.ceil(filteredLimitCards.length / itemsPerPage) || 1;
  const paginatedCards = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredLimitCards.slice(start, start + itemsPerPage);
  }, [filteredLimitCards, currentPage, itemsPerPage]);

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-800 mb-6">Sozlamalar</h1>

      <div className="bg-white rounded-xl shadow p-6 mb-6">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">Global karta limiti</h2>
        <p className="text-sm text-gray-500 mb-6">
          Kartaga tushgan pul (Telegram botlari xabarlaridan, qayta faollashtirish muddati ichida) yoki uning balansi ushbu limitga yetganda, u avtomatik ravishda{' '}
          <span className="font-medium text-red-600">LIMIT YETDI</span> deb belgilanadi.
          Avtomatik tekshirishni o'chirish uchun 0 qo'ying.
        </p>

        {current !== null && (
          <div className="mb-5 p-4 bg-gray-50 rounded-lg border border-gray-200">
            <p className="text-xs text-gray-500 mb-1">Joriy limit</p>
            <p className="text-2xl font-bold text-gray-800">{current.globalLimit.toLocaleString()}</p>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg mb-4 text-sm">{error}</div>
        )}
        {saved && (
          <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-lg mb-4 text-sm">
            Sozlamalar muvaffaqiyatli saqlandi!
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Global limit</label>
            <input
              type="number"
              value={globalLimit}
              onChange={(e) => setGlobalLimit(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Yangi limitni kiriting"
              min="0"
              step="any"
              required
            />
          </div>

          <div>
            <label htmlFor="limitResetDays" className="block text-sm font-medium text-gray-700 mb-1">
              Limit qayta tiklanish muddati (kun)
            </label>
            <p className="text-sm text-gray-500 mb-2">
              Limit yetgan kartalar shu kundan keyin avtomatik ravishda qayta faollashtiriladi.
              Masalan: 5, 6 yoki 10 kun.
            </p>
            <input
              id="limitResetDays"
              type="text"
              inputMode="numeric"
              value={limitResetDays}
              onChange={(e) => setLimitResetDays(e.target.value.replace(/\D/g, ''))}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Masalan: 10"
              required
            />
            {current !== null && (
              <p className="mt-2 text-xs text-gray-500">
                Saqlangan muddat: <span className="font-medium text-gray-700">{savedResetDays} kun</span>
              </p>
            )}
          </div>

          <button
            type="submit"
            className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-lg font-medium transition-colors"
          >
            Saqlash
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl shadow p-6 mb-6">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">Xabarsiz tushumlar → umumiy kanal (ixtiyoriy)</h2>
        <p className="text-sm text-gray-500 mb-5">
          Asosiy sozlash <b>Telegram</b> bo'limida: har bir akkauntga u admin bo'lgan kanal tanlanadi va shu akkauntdagi
          xabarsiz tushumlar o'sha kanalga ketadi. Bu yerdagi kanal faqat kanali tanlanmagan akkauntlar uchun ishlatiladi
          (yopiq kanal havolasi <code>t.me/+...</code> ham bo'ladi, akkaunt u yerda admin bo'lishi kerak).
          "Eng kichik summa" hamma akkauntlarga tegishli. Hamma tushumlar <b>Muammolar</b> bo'limida ham ko'rinadi.
        </p>
        {alertMsg.err && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg mb-4 text-sm">{alertMsg.err}</div>
        )}
        {alertMsg.ok && (
          <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-lg mb-4 text-sm">{alertMsg.ok}</div>
        )}
        <form onSubmit={saveAlert} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Kanal</label>
            <input
              value={alertChannel}
              onChange={(e) => setAlertChannel(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="@kanal_nomi, https://t.me/kanal_nomi yoki -100..."
            />
            <p className="mt-1 text-xs text-gray-500">Bo'sh qoldirilsa kanalga yuborilmaydi.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Eng kichik summa (so'm)</label>
            <input
              type="text"
              inputMode="decimal"
              value={alertMinAmount}
              onChange={(e) => setAlertMinAmount(e.target.value.replace(/[^\d.]/g, ''))}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="1000"
            />
            <p className="mt-1 text-xs text-gray-500">Bundan kichik tushumlar (masalan, foizlar) hisobga olinmaydi.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-lg font-medium">
              Saqlash
            </button>
            <button
              type="button"
              onClick={testAlert}
              disabled={alertBusy || !current?.alertChannel}
              title={!current?.alertChannel ? 'Avval kanalni saqlang' : ''}
              className="border border-gray-300 hover:bg-gray-50 disabled:opacity-50 text-gray-700 px-5 py-2 rounded-lg font-medium"
            >
              {alertBusy ? 'Yuborilmoqda...' : 'Sinov xabari yuborish'}
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white rounded-xl shadow p-6 mb-6">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">Limit bot</h2>
        <p className="text-sm text-gray-500 mb-5">
          Karta limitga yetganda bot ruxsat berilgan odamlarga "limit bo'ldi" xabarini yuboradi. Xabardagi{' '}
          <b>🔄 O'zgartirishni boshladim</b> tugmasi bosilganda shu xabar hammada o'chadi.
          Ruxsat faqat shu yerda beriladi: Telegram ID'ni qo'shing, keyin o'sha odam botga <code>/start</code> bossin va
          "Bot ishga tushdi" javobini oladi. Ruxsati yo'q odamga bot umuman javob bermaydi.
        </p>
        {botMsg.err && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg mb-4 text-sm">{botMsg.err}</div>
        )}
        {botMsg.ok && (
          <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-lg mb-4 text-sm">{botMsg.ok}</div>
        )}
        {bot && !bot.enabled && (
          <div className="p-4 mb-4 bg-yellow-50 border border-yellow-200 text-yellow-800 rounded-lg text-sm">
            Bot ulanmagan: tokenni Railway → Variables → <code>LIMIT_BOT_TOKEN</code> ga yozing. ID'larni hozir ham qo'shish mumkin.
          </div>
        )}
        {bot?.username && (
          <p className="text-sm text-gray-700 mb-4">
            Bot: <span className="font-medium">@{bot.username}</span>
          </p>
        )}

        <form onSubmit={addId} className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">Telegram ID qo'shish</label>
          <div className="flex gap-2">
            <input
              value={newId}
              onChange={(e) => setNewId(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Masalan: 123456789"
            />
            <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-lg font-medium whitespace-nowrap">
              Qo'shish
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-500">Telegram ID'ni bilish uchun Telegramda @userinfobot ga yozing.</p>
        </form>

        <div className="border border-gray-200 rounded-lg divide-y divide-gray-200 mb-4">
          {(bot?.users || []).length === 0 && (
            <p className="px-3 py-3 text-sm text-gray-500">Hali hech kimga ruxsat berilmagan: bot hech kimga ishlamaydi.</p>
          )}
          {(bot?.users || []).map((u) => (
            <div key={u.id} className="flex items-center justify-between px-3 py-2 text-sm">
              <div>
                <span className="font-medium text-gray-800">{u.id}</span>
                {u.name && <span className="text-gray-500"> · {u.name}</span>}
                <span className={`ml-2 text-xs ${u.started ? 'text-green-600' : 'text-gray-400'}`}>
                  {u.started ? '✓ /start bosgan, xabar oladi' : 'hali /start bosmagan'}
                </span>
              </div>
              <button type="button" onClick={() => removeId(u.id)} className="text-red-600 hover:text-red-700 text-sm font-medium">
                O'chirish
              </button>
            </div>
          ))}
        </div>

        {(bot?.groups || []).length > 0 && (
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">Qo'shimcha guruh (ixtiyoriy)</label>
            <select
              value={botGroup}
              onChange={(e) => saveGroup(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">— guruhga yuborilmaydi —</option>
              {bot.groups.map((g) => (
                <option key={g.id} value={g.id}>{g.title}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-500">Ruxsat berilgan odam botni guruhga qo'shib /start yozsa, guruh shu ro'yxatda chiqadi.</p>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={fetchBot}
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 px-5 py-2 rounded-lg font-medium"
          >
            Yangilash
          </button>
          <button
            type="button"
            onClick={testBot}
            disabled={botBusy || !bot?.enabled}
            className="border border-gray-300 hover:bg-gray-50 disabled:opacity-50 text-gray-700 px-5 py-2 rounded-lg font-medium"
          >
            {botBusy ? 'Yuborilmoqda...' : 'Sinov xabari yuborish'}
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-800">Limit yetgan kartalar</h2>
            <p className="text-sm text-gray-500">
              Limit boshlangan va qayta faollash sanalari ({previewResetDays} kunlik muddat bo'yicha).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-red-100 text-red-700">
              Jami: {limitCards.length} ta
            </span>
          </div>
        </div>

        {/* Search Bar */}
        <div className="mb-4 flex flex-col sm:flex-row gap-3 items-center justify-between">
          <div className="relative w-full sm:w-80">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Karta raqami, admin, tur, egasi..."
              className="w-full pl-9 pr-8 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <span className="absolute left-3 top-2.5 text-gray-400 text-sm">🔍</span>
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
                className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-600 text-sm font-bold"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto text-sm text-gray-600">
            <span>Sahifada:</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="border border-gray-300 rounded-lg px-2 py-1 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value={5}>5</option>
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Karta raqami</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Karta egasi</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Admin</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Tur</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Limit bo&apos;lgan sana</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Aktiv bo&apos;ladigan sana</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {paginatedCards.map((card) => {
                const limitDate = new Date(card.limitReachedAt);
                const activeDate = addDays(limitDate, previewResetDays);
                const isPastDue = activeDate <= new Date();

                return (
                  <tr key={card._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-mono text-gray-800">{card.number}</td>
                    <td className="px-4 py-3 text-gray-700">
                      <div>{card.cardHolderName || '-'}</div>
                      {card.cardHolderPhone && (
                        <div className="text-xs text-gray-400">{card.cardHolderPhone}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-700">{card.assignedAdmin?.username || '-'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-semibold ${
                          card.type === 'HUMO'
                            ? 'bg-purple-100 text-purple-700'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {card.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-red-700 font-medium whitespace-nowrap">
                      {formatDate(limitDate)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={isPastDue ? 'text-green-700 font-medium' : 'text-gray-700'}>
                        {formatDate(activeDate)}
                      </span>
                      {isPastDue && (
                        <span className="ml-2 text-xs text-green-600">(keyingi tekshiruvda faollashadi)</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredLimitCards.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-400">
                    {searchQuery ? 'Qidiruv bo\'yicha karta topilmadi' : 'Limit yetgan kartalar yo\'q'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filteredLimitCards.length > 0 && (
          <div className="mt-4 pt-4 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-gray-600">
            <div>
              Jami <span className="font-semibold text-gray-800">{filteredLimitCards.length}</span> tadan{' '}
              <span className="font-semibold text-gray-800">
                {Math.min((currentPage - 1) * itemsPerPage + 1, filteredLimitCards.length)}
              </span>
              -
              <span className="font-semibold text-gray-800">
                {Math.min(currentPage * itemsPerPage, filteredLimitCards.length)}
              </span>{' '}
              ko'rsatilmoqda
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className={`px-3 py-1.5 rounded-lg border text-sm font-medium transition-colors ${
                  currentPage === 1
                    ? 'border-gray-200 text-gray-300 cursor-not-allowed'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                &larr; Oldingi
              </button>

              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((page) => {
                    // Show first, last, and pages around current page
                    return (
                      page === 1 ||
                      page === totalPages ||
                      (page >= currentPage - 1 && page <= currentPage + 1)
                    );
                  })
                  .map((page, idx, arr) => {
                    const prev = arr[idx - 1];
                    const showEllipsis = prev && page - prev > 1;
                    return (
                      <React.Fragment key={page}>
                        {showEllipsis && <span className="px-1 text-gray-400">...</span>}
                        <button
                          type="button"
                          onClick={() => setCurrentPage(page)}
                          className={`min-w-[32px] h-8 px-2 rounded-lg text-sm font-medium transition-colors ${
                            currentPage === page
                              ? 'bg-blue-600 text-white'
                              : 'border border-gray-300 text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          {page}
                        </button>
                      </React.Fragment>
                    );
                  })}
              </div>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className={`px-3 py-1.5 rounded-lg border text-sm font-medium transition-colors ${
                  currentPage === totalPages
                    ? 'border-gray-200 text-gray-300 cursor-not-allowed'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                Keyingi &rarr;
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
