import React, { useState, useEffect, useCallback } from 'react';
import api from '../../api/axios';

const STATUS = {
  code: { text: 'Kod kutilmoqda', cls: 'bg-amber-100 text-amber-800' },
  password: { text: 'Parol kutilmoqda', cls: 'bg-amber-100 text-amber-800' },
  active: { text: 'Ulangan', cls: 'bg-green-100 text-green-700' },
  error: { text: 'Qayta ulash kerak', cls: 'bg-red-100 text-red-700' },
};

const emptyForm = { name: '', phone: '', bots: '', apiId: '', apiHash: '' };
const fmtTime = (v) => (v ? new Date(v).toLocaleString('uz-UZ') : '—');
const errText = (err, fallback) => err.response?.data?.message || fallback;

function StepBox({ acc, onDone }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isCode = acc.status === 'code';

  const submit = async (e) => {
    e.preventDefault();
    if (!value.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const url = isCode ? `/telegram/${acc._id}/code` : `/telegram/${acc._id}/password`;
      await api.post(url, isCode ? { code: value } : { password: value });
      setValue('');
      onDone();
    } catch (err) {
      setError(errText(err, 'Xatolik yuz berdi'));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setError('');
    try {
      await api.post(`/telegram/${acc._id}/resend`);
      setError('');
      onDone();
    } catch (err) {
      setError(errText(err, 'Kodni qayta yuborib bo\'lmadi'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-3 bg-amber-50 border border-amber-200 rounded-lg p-3">
      <p className="text-sm text-amber-900 mb-2">
        {isCode
          ? 'Telegram ilovangizga (Telegram nomidan kelgan xabarga) kod yuborildi. Shu kodni kiriting:'
          : 'Akkauntda 2 bosqichli parol (Cloud password) bor. Uni kiriting:'}
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          type={isCode ? 'text' : 'password'}
          inputMode={isCode ? 'numeric' : undefined}
          autoComplete={isCode ? 'one-time-code' : 'current-password'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={isCode ? 'Masalan: 12345' : '2 bosqichli parol'}
          className="flex-1 min-w-[160px] border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          autoFocus
        />
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-sm font-medium"
        >
          {busy ? 'Tekshirilmoqda...' : 'Tasdiqlash'}
        </button>
        {isCode && (
          <button
            type="button"
            onClick={resend}
            disabled={busy}
            className="px-3 py-2 border border-gray-300 bg-white hover:bg-gray-50 rounded-lg text-sm text-gray-700"
          >
            Kodni qayta yuborish
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-600 font-medium">{error}</p>}
    </form>
  );
}

// Xabarsiz tushumlar yuboriladigan kanal: akkaunt admin bo'lgan kanal/guruhlardan tanlanadi
function AlertChatBox({ acc, onChange }) {
  const [chats, setChats] = useState(null);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({ ok: '', err: '' });

  const findChats = async () => {
    setBusy('find');
    setMsg({ ok: '', err: '' });
    try {
      const res = await api.get(`/telegram/${acc._id}/chats`);
      setChats(res.data);
      setPicked(acc.alertChat ? acc.alertChat.id : '');
      if (!res.data.length) {
        setMsg({ ok: '', err: "Bu akkaunt hech bir kanal yoki guruhda admin emas. Uni kanalga admin qilib qo'shing va qayta qidiring" });
      }
    } catch (err) {
      setMsg({ ok: '', err: errText(err, "Kanallarni olib bo'lmadi") });
    } finally {
      setBusy('');
    }
  };

  const save = async (chat) => {
    setBusy('save');
    setMsg({ ok: '', err: '' });
    try {
      await api.put(`/telegram/${acc._id}`, { alertChat: chat });
      setChats(null);
      setMsg({ ok: chat ? `Saqlandi: ${chat.title}` : "Kanal olib tashlandi", err: '' });
      onChange();
    } catch (err) {
      setMsg({ ok: '', err: errText(err, 'Saqlab bo\'lmadi') });
    } finally {
      setBusy('');
    }
  };

  const test = async () => {
    setBusy('test');
    setMsg({ ok: '', err: '' });
    try {
      const res = await api.post(`/telegram/${acc._id}/test-alert`);
      setMsg({ ok: `Sinov xabari yuborildi: ${res.data.to}. Telegramda tekshiring`, err: '' });
    } catch (err) {
      setMsg({ ok: '', err: errText(err, "Yuborib bo'lmadi") });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="mt-3 border border-indigo-100 bg-indigo-50/50 rounded-lg p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-gray-600">Xabarsiz tushumlar kanali:</span>
        {acc.alertChat ? (
          <span className="px-2 py-0.5 rounded bg-indigo-600 text-white text-xs font-semibold">📢 {acc.alertChat.title || acc.alertChat.id}</span>
        ) : (
          <span className="px-2 py-0.5 rounded bg-gray-200 text-gray-700 text-xs">Umumiy kanal (Sozlamalar)</span>
        )}
        <button onClick={findChats} disabled={!!busy} className="text-indigo-700 hover:text-indigo-900 text-xs font-medium">
          {busy === 'find' ? 'Qidirilmoqda...' : acc.alertChat ? "O'zgartirish" : 'Kanal tanlash'}
        </button>
        {acc.alertChat && (
          <>
            <button onClick={test} disabled={!!busy} className="text-emerald-700 hover:text-emerald-900 text-xs font-medium">
              {busy === 'test' ? 'Yuborilmoqda...' : 'Sinov xabari'}
            </button>
            <button onClick={() => save(null)} disabled={!!busy} className="text-red-600 hover:text-red-800 text-xs font-medium">
              Olib tashlash
            </button>
          </>
        )}
      </div>

      {chats && chats.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
            className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white min-w-[260px]"
          >
            <option value="">Akkaunt admin bo'lgan kanallar ({chats.length})...</option>
            {chats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.type}: {c.title}
                {c.username ? ` (@${c.username})` : ''} · {c.role}
              </option>
            ))}
          </select>
          <button
            onClick={() => save(chats.find((c) => c.id === picked))}
            disabled={!picked || !!busy}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium"
          >
            {busy === 'save' ? 'Saqlanmoqda...' : 'Saqlash'}
          </button>
          <button onClick={() => setChats(null)} className="px-2 py-1 text-xs text-gray-600">
            Bekor
          </button>
        </div>
      )}
      {msg.ok && <p className="mt-2 text-xs text-green-700">{msg.ok}</p>}
      {msg.err && <p className="mt-2 text-xs text-red-600">{msg.err}</p>}
    </div>
  );
}

// "Balanslarni yangilash" bosilganda har bir botga yuboriladigan buyruq (bot buyruqlari va tugmalaridan tanlanadi)
function BalanceCommandBox({ acc, onChange }) {
  const [actions, setActions] = useState(null);
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({ ok: '', err: '' });
  const current = acc.balanceCommands || {};
  const currentList = Object.entries(current);

  const load = async () => {
    setBusy('load');
    setMsg({ ok: '', err: '' });
    try {
      const res = await api.get(`/telegram/${acc._id}/bot-actions`);
      setActions(res.data);
      setValues(Object.fromEntries(res.data.map((b) => [b.bot.toLowerCase(), b.current || ''])));
    } catch (err) {
      setMsg({ ok: '', err: errText(err, "Bot buyruqlarini olib bo'lmadi") });
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    setBusy('save');
    setMsg({ ok: '', err: '' });
    try {
      await api.put(`/telegram/${acc._id}`, { balanceCommands: values });
      setActions(null);
      setMsg({ ok: 'Saqlandi. Kartalar sahifasidagi "Balanslarni yangilash" shu buyruqlarni yuboradi', err: '' });
      onChange();
    } catch (err) {
      setMsg({ ok: '', err: errText(err, "Saqlab bo'lmadi") });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="mt-3 border border-emerald-100 bg-emerald-50/50 rounded-lg p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-gray-600">Balans so'rash buyrug'i:</span>
        {currentList.length ? (
          currentList.map(([bot, text]) => (
            <span key={bot} className="px-2 py-0.5 rounded bg-emerald-600 text-white text-xs font-semibold">
              @{bot} → {text}
            </span>
          ))
        ) : (
          <span className="px-2 py-0.5 rounded bg-gray-200 text-gray-700 text-xs">Avtomatik (o'zi topadi)</span>
        )}
        <button onClick={load} disabled={!!busy} className="text-emerald-700 hover:text-emerald-900 text-xs font-medium">
          {busy === 'load' ? 'Botlar tekshirilmoqda...' : "O'zgartirish"}
        </button>
      </div>

      {actions && (
        <div className="mt-2 space-y-2">
          {actions.map((b) => {
            const key = b.bot.toLowerCase();
            const options = [...b.commands.map((c) => ({ v: c.text, l: `${c.text}${c.hint ? ` — ${c.hint}` : ''}` })), ...b.buttons.map((t) => ({ v: t, l: `Tugma: ${t}` }))];
            return (
              <div key={b.bot} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs w-40 truncate">@{b.bot}</span>
                {b.error ? (
                  <span className="text-xs text-red-600">{b.error}</span>
                ) : (
                  <>
                    <select
                      value={options.some((o) => o.v === values[key]) ? values[key] : values[key] ? '__custom__' : ''}
                      onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value === '__custom__' ? v[key] || '' : e.target.value }))}
                      className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white min-w-[240px]"
                    >
                      <option value="">Buyruq yuborilmasin</option>
                      {options.map((o) => (
                        <option key={o.v} value={o.v}>{o.l}</option>
                      ))}
                      <option value="__custom__">Boshqa (qo'lda yozish)...</option>
                    </select>
                    <input
                      value={values[key] || ''}
                      onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                      placeholder="/balance yoki tugma matni"
                      className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm min-w-[180px]"
                    />
                  </>
                )}
              </div>
            );
          })}
          <p className="text-xs text-gray-500">
            Bot javobida hamma kartalar balansi chiqadigan buyruqni tanlang (masalan "Kartalarim" yoki /balance).
            Buyruq faqat "Balanslarni yangilash" bosilganda yuboriladi.
          </p>
          <div className="flex gap-2">
            <button onClick={save} disabled={!!busy} className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium">
              {busy === 'save' ? 'Saqlanmoqda...' : 'Saqlash'}
            </button>
            <button onClick={() => setActions(null)} className="px-2 py-1 text-xs text-gray-600">Bekor</button>
          </div>
        </div>
      )}
      {msg.ok && <p className="mt-2 text-xs text-green-700">{msg.ok}</p>}
      {msg.err && <p className="mt-2 text-xs text-red-600">{msg.err}</p>}
    </div>
  );
}

function AccountCard({ acc, onChange, setNotice }) {
  const [editing, setEditing] = useState(false);
  const [bots, setBots] = useState(acc.bots.join(', '));
  const [busy, setBusy] = useState('');
  const st = STATUS[acc.status] || STATUS.error;
  const r = acc.lastResult;

  const act = async (kind, fn) => {
    setBusy(kind);
    try {
      await fn();
      onChange();
    } catch (err) {
      setNotice({ type: 'error', text: errText(err, 'Xatolik yuz berdi') });
    } finally {
      setBusy('');
    }
  };

  const saveBots = () =>
    act('bots', async () => {
      await api.put(`/telegram/${acc._id}`, { bots });
      setEditing(false);
    });

  const remove = () => {
    if (!window.confirm(`"${acc.name}" akkauntini uzib, ro'yxatdan o'chirasizmi? Telegramdagi seans ham yopiladi.`)) return;
    act('delete', () => api.delete(`/telegram/${acc._id}`));
  };

  return (
    <div className="bg-white rounded-xl shadow p-4 lg:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-lg font-semibold text-gray-900">{acc.name}</h3>
            <span className={`px-2 py-0.5 rounded text-xs font-semibold ${st.cls}`}>{st.text}</span>
            {acc.live && (
              <span className="px-2 py-0.5 rounded text-xs font-semibold bg-emerald-600 text-white" title="Botdan xabar kelishi bilan balans darhol yoziladi">
                ⚡ Real vaqt
              </span>
            )}
            {!acc.enabled && acc.status === 'active' && (
              <span className="px-2 py-0.5 rounded text-xs font-semibold bg-gray-200 text-gray-700">To'xtatilgan</span>
            )}
          </div>
          <p className="text-sm text-gray-500 mt-0.5">{acc.phone}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {acc.status === 'active' && (
            <>
              <button
                onClick={() => act('run', () => api.post(`/telegram/${acc._id}/run`))}
                disabled={!!busy}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-lg text-sm font-medium"
              >
                {busy === 'run' ? "O'qilmoqda..." : "Hozir o'qish"}
              </button>
              <button
                onClick={() => act('toggle', () => api.put(`/telegram/${acc._id}`, { enabled: !acc.enabled }))}
                disabled={!!busy}
                className="px-3 py-1.5 border border-gray-300 hover:bg-gray-50 rounded-lg text-sm text-gray-700"
              >
                {acc.enabled ? "To'xtatish" : 'Yoqish'}
              </button>
            </>
          )}
          {acc.status === 'error' && (
            <button
              onClick={() => act('resend', () => api.post(`/telegram/${acc._id}/resend`))}
              disabled={!!busy}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium"
            >
              Qayta ulash
            </button>
          )}
          <button
            onClick={remove}
            disabled={!!busy}
            className="px-3 py-1.5 text-red-600 hover:bg-red-50 rounded-lg text-sm font-medium"
          >
            {busy === 'delete' ? "O'chirilmoqda..." : 'Uzish'}
          </button>
        </div>
      </div>

      <div className="mt-3 text-sm text-gray-700">
        <span className="text-gray-500">O'qiladigan botlar: </span>
        {editing ? (
          <span className="inline-flex flex-wrap gap-2 items-center mt-1">
            <input
              value={bots}
              onChange={(e) => setBots(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1 text-sm min-w-[220px]"
            />
            <button onClick={saveBots} className="px-3 py-1 bg-blue-600 text-white rounded-lg text-xs font-medium">
              Saqlash
            </button>
            <button onClick={() => { setEditing(false); setBots(acc.bots.join(', ')); }} className="px-2 py-1 text-xs text-gray-600">
              Bekor
            </button>
          </span>
        ) : (
          <>
            {acc.bots.map((b) => (
              <span key={b} className="inline-block mr-1.5 px-2 py-0.5 bg-gray-100 rounded text-xs font-mono">@{b}</span>
            ))}
            <button onClick={() => setEditing(true)} className="text-blue-600 hover:text-blue-800 text-xs font-medium ml-1">
              O'zgartirish
            </button>
          </>
        )}
      </div>

      {(acc.status === 'code' || acc.status === 'password') && (
        <StepBox acc={acc} onDone={() => { setNotice(null); onChange(); }} />
      )}

      {acc.status === 'active' && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="bg-emerald-50 rounded-lg px-3 py-2">
            <div className="text-xs text-gray-500">Oxirgi xabar (real vaqt)</div>
            <div className="font-medium text-gray-800">{fmtTime(acc.lastLiveAt)}</div>
          </div>
          <div className="bg-gray-50 rounded-lg px-3 py-2">
            <div className="text-xs text-gray-500">Oxirgi to'liq tekshiruv</div>
            <div className="font-medium text-gray-800">{fmtTime(acc.lastRunAt)}</div>
          </div>
          <div className="bg-gray-50 rounded-lg px-3 py-2">
            <div className="text-xs text-gray-500">Topilgan balanslar</div>
            <div className="font-medium text-gray-800">{r ? r.found : '—'}</div>
          </div>
          <div className="bg-gray-50 rounded-lg px-3 py-2">
            <div className="text-xs text-gray-500">Yangilangan kartalar</div>
            <div className="font-medium text-emerald-700">{r ? r.updated : '—'}</div>
          </div>
        </div>
      )}
      {acc.status === 'active' && <AlertChatBox acc={acc} onChange={onChange} />}
      {acc.status === 'active' && <BalanceCommandBox acc={acc} onChange={onChange} />}
      {r && r.unmatched && r.unmatched.length > 0 && (
        <p className="mt-2 text-xs text-gray-500">
          Saytda topilmagan kartalar: <span className="font-mono">{r.unmatched.join(', ')}</span>
        </p>
      )}
      {r && r.ambiguous && r.ambiguous.length > 0 && (
        <p className="mt-1 text-xs text-amber-700">
          Oxirgi 4 raqami bir xil, balans yozilmadi: <span className="font-mono">{r.ambiguous.join(', ')}</span>
        </p>
      )}
      {acc.lastError && <p className="mt-2 text-sm text-red-600">{acc.lastError}</p>}
    </div>
  );
}

export default function Telegram() {
  const [data, setData] = useState({ apiConfigured: true, accounts: [] });
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState(null);
  const [runningAll, setRunningAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/telegram');
      setData(res.data);
    } catch (err) {
      setNotice({ type: 'error', text: errText(err, "Ma'lumotlarni olib bo'lmadi") });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setFormError('');
    try {
      await api.post('/telegram', form);
      setForm(emptyForm);
      setShowForm(false);
      setNotice({ type: 'ok', text: 'Kod yuborildi. Telegram ilovangizni oching va kodni pastda kiriting.' });
      load();
    } catch (err) {
      setFormError(errText(err, 'Kod yuborib bo\'lmadi'));
    } finally {
      setSending(false);
    }
  };

  const runAll = async () => {
    setRunningAll(true);
    try {
      const res = await api.post('/telegram/run-all');
      const total = res.data.reduce((s, a) => s + (a.updated || 0), 0);
      setNotice({ type: 'ok', text: `${res.data.length} ta akkaunt o'qildi, ${total} ta karta balansi yangilandi.` });
      load();
    } catch (err) {
      setNotice({ type: 'error', text: errText(err, "O'qishda xatolik") });
    } finally {
      setRunningAll(false);
    }
  };

  const activeCount = data.accounts.filter((a) => a.status === 'active').length;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 lg:px-6 py-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Telegram</h1>
          <p className="text-sm text-gray-600 mt-1">
            Ulangan akkauntlardagi HUMO va UZCARD bot xabarlaridan kartalar balansi avtomatik olinadi.
            Botlarga hech narsa yozilmaydi.
          </p>
          {!loading && (
            <p className={`text-xs mt-2 font-medium ${data.realtime ? 'text-emerald-700' : 'text-gray-500'}`}>
              {data.realtime
                ? '⚡ Real vaqt rejimi yoqilgan: botdan xabar kelishi bilan balans bir necha soniyada yangilanadi.'
                : "Balanslar davriy o'qiladi (server real vaqt rejimini qo'llamaydi, masalan Vercel)."}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 md:flex-nowrap md:shrink-0">
          {activeCount > 0 && (
            <button
              onClick={runAll}
              disabled={runningAll}
              className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 rounded-lg text-sm font-medium"
            >
              {runningAll ? "O'qilmoqda..." : "Hammasini hozir o'qish"}
            </button>
          )}
          <button
            onClick={() => { setShowForm((v) => !v); setFormError(''); }}
            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium"
          >
            + Akkaunt ulash
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`mb-4 px-4 py-3 rounded-lg text-sm flex justify-between gap-3 ${
            notice.type === 'error' ? 'bg-red-50 border border-red-200 text-red-700' : 'bg-green-50 border border-green-200 text-green-800'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="font-bold opacity-60 hover:opacity-100">✕</button>
        </div>
      )}

      {showForm && (
        <form onSubmit={submit} className="bg-white rounded-xl shadow p-5 mb-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">Yangi Telegram akkaunt</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Telefon raqam</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+998 90 123 45 67"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nomi (ixtiyoriy)</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Masalan: Ish telefoni"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Balans xabari keladigan botlar</label>
            <input
              type="text"
              value={form.bots}
              onChange={(e) => setForm({ ...form, bots: e.target.value })}
              placeholder="humo_bot_nomi, uzcard_bot_nomi"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              required
            />
            <p className="text-xs text-gray-500 mt-1">
              Botning Telegramdagi @nomi, vergul bilan. Faqat shu botlarning xabarlari o'qiladi.
            </p>
          </div>
          {!data.apiConfigured && (
            <div className="grid gap-4 md:grid-cols-2 bg-gray-50 rounded-lg p-3">
              <p className="md:col-span-2 text-xs text-gray-600">
                Serverda TG_API_ID / TG_API_HASH sozlanmagan. my.telegram.org → API development tools bo'limidan olib kiriting.
              </p>
              <input
                type="text"
                inputMode="numeric"
                value={form.apiId}
                onChange={(e) => setForm({ ...form, apiId: e.target.value })}
                placeholder="api_id"
                className="border border-gray-300 rounded-lg px-3 py-2 font-mono text-sm"
                required
              />
              <input
                type="text"
                value={form.apiHash}
                onChange={(e) => setForm({ ...form, apiHash: e.target.value })}
                placeholder="api_hash"
                className="border border-gray-300 rounded-lg px-3 py-2 font-mono text-sm"
                required
              />
            </div>
          )}
          {formError && <p className="text-sm text-red-600 font-medium">{formError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 border border-gray-300 rounded-lg text-sm hover:bg-gray-50">
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-sm font-medium"
            >
              {sending ? 'Kod yuborilmoqda...' : 'Kod yuborish'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-center text-gray-500 py-10">Yuklanmoqda...</div>
      ) : data.accounts.length === 0 ? (
        <div className="bg-white rounded-xl shadow p-8 text-center text-gray-500">
          Hali Telegram akkaunt ulanmagan. "+ Akkaunt ulash" tugmasini bosing.
        </div>
      ) : (
        <div className="space-y-4">
          {data.accounts.map((acc) => (
            <AccountCard key={acc._id} acc={acc} onChange={load} setNotice={setNotice} />
          ))}
        </div>
      )}

      <p className="mt-6 text-xs text-gray-500 leading-relaxed">
        Ulangan akkauntning kirish kaliti serverda shifrlangan holda saqlanadi va akkauntga to'liq kirish beradi.
        Akkaunt kerak bo'lmay qolsa "Uzish" ni bosing. Telegramdagi Sozlamalar → Qurilmalar bo'limidan ham yopish mumkin.
      </p>
    </div>
  );
}
