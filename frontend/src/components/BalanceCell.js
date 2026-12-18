import React from 'react';

const fmt = (n) =>
  Number(n).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function BalanceCell({ card }) {
  if (card.balance === null || card.balance === undefined) {
    return <span className="text-gray-400" title="Balans hali topilmadi">—</span>;
  }
  const when = card.balanceMessageAt
    ? new Date(card.balanceMessageAt).toLocaleString('uz-UZ')
    : '';
  return (
    <div className="leading-tight">
      <span className="font-semibold text-emerald-700">{fmt(card.balance)}</span>{' '}
      <span className="text-xs text-gray-400">UZS</span>
      {when && <div className="text-[11px] text-gray-400">{when}</div>}
      {Number(card.incomingTotal) > 0 && (
        <div className="text-[11px] text-indigo-600" title="Joriy limit davrida kartaga tushgan pul (limit shunga ham qaraydi)">
          Tushgan: {fmt(card.incomingTotal)}
        </div>
      )}
    </div>
  );
}
