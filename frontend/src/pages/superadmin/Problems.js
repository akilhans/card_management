import React, { useState, useEffect, useCallback, useRef } from 'react';
import api from '../../api/axios';

const fmtTime = (v) => (v ? new Date(v).toLocaleString('uz-UZ') : '—');
const fmtNumber = (n) => String(n || '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');

const STATUS = {
  code: 'Kod kutilmoqda',
  password: 'Parol kutilmoqda',
  active: 'Ulangan',
  error: 'Qayta ulash kerak',
};

function Section({ title, hint, count, children }) {
  const [open, setOpen] = useState(count > 0);
  return (
    <div className="bg-white rounded-xl shadow">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <div>
          <span className="font-semibold text-gray-900">{title}</span>
          {hint && <p className="text-xs text-gray-500 mt-0.5">{hint}</p>}
        </div>
        <span
          className={`ml-3 px-2.5 py-0.5 rounded-full text-sm font-semibold ${
            count > 0 ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
          }`}
        >
          {count}
        </span>
      </button>
      {open && <div className="border-t border-gray-100 overflow-x-auto">{children}</div>}
    </div>
  );
}

const Empty = () => <p className="px-4 py-4 text-sm text-gray-400">Muammo yo'q</p>;

function CardTable({ cards, action }) {
  if (!cards.length) return <Empty />;
  return (
    <table className="w-full text-sm">
      <thead className="bg-gray-50">
        <tr>
          <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">#</th>
          <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Bank</th>
          <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Karta raqami</th>
          <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Egasi</th>
          <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Admin</th>
          <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Qo'shilgan</th>
          {action && <th className="px-4 py-2" />}
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {cards.map((c, i) => (
          <tr key={c._id} className="hover:bg-gray-50">
            <td className="px-4 py-2 text-gray-400">{i + 1}</td>
            <td className="px-4 py-2 font-semibold text-gray-900">{c.bankName || '—'}</td>
            <td className="px-4 py-2 font-mono whitespace-nowrap">
              {fmtNumber(c.number)} <span className="text-xs text-gray-500">{c.type}</span>
            </td>
            <td className="px-4 py-2 text-gray-700">{c.cardHolderName}</td>
            <td className="px-4 py-2 text-indigo-700">{c.assignedAdmin || '—'}</td>
            <td className="px-4 py-2 text-gray-500 whitespace-nowrap">{fmtTime(c.createdAt)}</td>
            {action && <td className="px-4 py-2 text-right">{action(c)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Problems() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receipts, setReceipts] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, ua] = await Promise.all([
        api.get('/problems'),
        api.get('/unannounced', { params: { limit: 100 } }).catch(() => ({ data: [] })),
      ]);
      setData(res.data);
      setReceipts(ua.data || []);
    } catch (err) {
      setError(err.response?.data?.message || "Ma'lumotni olib bo'lmadi");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // "Yangilash": hamma Telegram akkauntlar qayta o'qiladi, tugagach ro'yxat yangilanadi
  const [check, setCheck] = useState(null); // { running, done, total }
  const pollTimer = useRef(null);
  const poll = useCallback(async () => {
    try {
      const r = await api.get('/problems/recheck');
      setCheck(r.data);
      if (r.data.running) {
        pollTimer.current = setTimeout(poll, 3000);
      } else {
        load();
      }
    } catch {
      setCheck(null);
      load();
    }
  }, [load]);

  // Sahifa ochilganda tekshiruv ketayotgan bo'lsa, holatini ko'rsatadi
  useEffect(() => {
    api.get('/problems/recheck').then((r) => r.data.running && poll()).catch(() => {});
    return () => clearTimeout(pollTimer.current);
  }, [poll]);

  const recheck = async () => {
    clearTimeout(pollTimer.current);
    try {
      const r = await api.post('/problems/recheck');
      setCheck(r.data);
      pollTimer.current = setTimeout(poll, 2000);
    } catch (err) {
      setError(err.response?.data?.message || "Tekshiruvni boshlab bo'lmadi");
    }
  };
  const checking = Boolean(check && check.running);

  const resend = async () => {
    try {
      const r = await api.post('/unannounced/resend');
      if (r.data.left) alert(`${r.data.left} ta tushum hali yuborilmadi. Sababi jadvalda ko'rsatilgan.`);
      load();
    } catch (err) {
      alert(err.response?.data?.message || 'Xatolik yuz berdi');
    }
  };

  const unblock = async (card) => {
    const last4 = String(card.number || '').replace(/\D/g, '').slice(-4);
    if (!window.confirm(`*${last4} kartasini blokdan chiqarasizmi? Karta yana adminlarga ko'rinadi.`)) return;
    try {
      await api.patch(`/cards/${card._id}/unblock`);
      load();
    } catch (err) {
      alert(err.response?.data?.message || 'Xatolik yuz berdi');
    }
  };

  if (!data) {
    return (
      <div className="p-6 text-gray-500">
        {loading ? 'Yuklanmoqda...' : <span className="text-red-600">{error}</span>}
      </div>
    );
  }

  const total =
    data.notOnSite.length +
    data.notInBots.HUMO.length +
    data.notInBots.UZCARD.length +
    data.ambiguous.length +
    data.blocked.length +
    data.tgErrors.length;

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Muammolar ({total})</h1>
          <p className="text-sm text-gray-500">
            Botlar ma'lumoti oxirgi to'liq tekshiruv bo'yicha (har 30 daqiqada). Yangilangan: {fmtTime(data.generatedAt)}
          </p>
        </div>
        <button
          onClick={recheck}
          disabled={checking || loading}
          title="Hamma Telegram akkauntlarni qayta tekshiradi (botlarga hech narsa yuborilmaydi)"
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-sm font-medium"
        >
          {checking ? `Tekshirilmoqda ${check.done}/${check.total}...` : loading ? 'Yangilanmoqda...' : 'Yangilash'}
        </button>
      </div>
      {checking && (
        <p className="text-sm text-blue-700">
          Telegram akkauntlar qayta tekshirilmoqda: {check.done} / {check.total}. Tugagach ro'yxat o'zi yangilanadi.
        </p>
      )}
      {check && !check.running && check.finishedAt && (
        <p className="text-sm text-green-700">
          Tekshiruv tugadi: {check.done} ta akkaunt tekshirildi ({fmtTime(check.finishedAt)}).
          {check.error && <span className="text-red-600"> Xato: {check.error}</span>}
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      <Section
        title="Xabarsiz tushumlar"
        hint="Bot o'tkazma haqida xabar bermagan, lekin balans so'rovida balans oshgan. Sozlamalardagi kanalga yuboriladi"
        count={receipts.length}
      >
        {receipts.length ? (
          <>
            {receipts.some((r) => !r.sent) && (
              <div className="px-4 py-2 flex items-center justify-between bg-amber-50 text-sm text-amber-800">
                <span>{receipts.filter((r) => !r.sent).length} ta tushum kanalga yuborilmagan</span>
                <button onClick={resend} className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium">
                  Qayta yuborish
                </button>
              </div>
            )}
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Vaqt</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Karta</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Egasi</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Tushum</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Balans</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Kanal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {receipts.map((r) => (
                  <tr key={r._id} className="hover:bg-gray-50">
                    <td className="px-4 py-2 text-gray-500 whitespace-nowrap">{fmtTime(r.messageAt || r.createdAt)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className="font-mono">*{r.last4}</span>{' '}
                      <span className="text-xs text-gray-500">{r.type}</span>
                      {r.bankName && <span className="text-gray-700"> · {r.bankName}</span>}
                    </td>
                    <td className="px-4 py-2 text-gray-700">{r.cardHolderName || '—'}</td>
                    <td className="px-4 py-2 text-right font-semibold text-green-700 whitespace-nowrap">
                      +{Number(r.amount).toLocaleString('ru-RU')} so'm
                    </td>
                    <td className="px-4 py-2 text-right text-gray-500 whitespace-nowrap">
                      {Number(r.balanceBefore).toLocaleString('ru-RU')} → {Number(r.balanceAfter).toLocaleString('ru-RU')}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      {r.sent ? (
                        <span className="text-green-700">Yuborildi{r.sentTo ? `: ${r.sentTo}` : ''}</span>
                      ) : (
                        <span className="text-red-600" title={r.sendError}>
                          Yuborilmadi{r.sendError ? `: ${r.sendError}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="px-4 py-4 text-sm text-gray-400">Hozircha xabarsiz tushum topilmadi</p>
        )}
      </Section>

      <Section
        title="Botlarda bor, saytda yo'q kartalar"
        hint="CardXabar / HumoCard botlari balansini yuborgan, lekin saytga qo'shilmagan kartalar"
        count={data.notOnSite.length}
      >
        {data.notOnSite.length ? (
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Karta</th>
                <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Telegram akkaunt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.notOnSite.map((e) => (
                <tr key={e.label}>
                  <td className="px-4 py-2 font-mono font-semibold">{e.label}</td>
                  <td className="px-4 py-2 text-gray-700">{e.accounts.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty />
        )}
      </Section>

      <Section
        title="Saytda bor, HUMO botlarida topilmagan kartalar"
        hint="Bu kartalarning balansi hali birorta ham botdan kelmagan"
        count={data.notInBots.HUMO.length}
      >
        <CardTable cards={data.notInBots.HUMO} />
      </Section>

      <Section
        title="Saytda bor, UZCARD botlarida topilmagan kartalar"
        hint="Bu kartalarning balansi hali birorta ham botdan kelmagan"
        count={data.notInBots.UZCARD.length}
      >
        <CardTable cards={data.notInBots.UZCARD} />
      </Section>

      <Section
        title="Oxirgi 4 raqami bir xil kartalar"
        hint="Botdagi balansni qaysi kartaga yozishni aniqlab bo'lmadi"
        count={data.ambiguous.length}
      >
        {data.ambiguous.length ? (
          <div className="divide-y divide-gray-100">
            {data.ambiguous.map((e) => (
              <div key={e.label} className="px-4 py-3">
                <p className="text-sm">
                  <span className="font-mono font-semibold">{e.label}</span>
                  <span className="text-gray-500"> — {e.accounts.join(', ')}</span>
                </p>
                <ul className="mt-1 text-sm text-gray-700 list-disc ml-5">
                  {e.cards.map((c) => (
                    <li key={c._id}>
                      <span className="font-mono">{fmtNumber(c.number)}</span> {c.type} · {c.bankName} · {c.cardHolderName}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <Empty />
        )}
      </Section>

      <Section title="Bloklangan kartalar" hint="Bank bloklagan, adminlarga ko'rsatilmaydi" count={data.blocked.length}>
        <CardTable
          cards={data.blocked}
          action={(c) => (
            <button onClick={() => unblock(c)} className="text-xs font-medium text-green-700 hover:text-green-900">
              Blokdan chiqarish
            </button>
          )}
        />
      </Section>

      <Section title="Telegram akkaunt xatolari" count={data.tgErrors.length}>
        {data.tgErrors.length ? (
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Akkaunt</th>
                <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Holat</th>
                <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Xato</th>
                <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Oxirgi tekshiruv</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.tgErrors.map((a) => (
                <tr key={a._id}>
                  <td className="px-4 py-2 font-semibold">{a.name}</td>
                  <td className="px-4 py-2 text-gray-700">
                    {STATUS[a.status] || a.status}
                    {!a.enabled && ' (o\'chirilgan)'}
                  </td>
                  <td className="px-4 py-2 text-red-700">{a.error || '—'}</td>
                  <td className="px-4 py-2 text-gray-500 whitespace-nowrap">{fmtTime(a.lastRunAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty />
        )}
      </Section>
    </div>
  );
}
