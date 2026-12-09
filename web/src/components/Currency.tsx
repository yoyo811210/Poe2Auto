// 通貨圖(18px)+ 數字;圖拿不到時改顯示通貨名稱。
import { useState } from 'react';
import { itemArt } from '../art.ts';
import { FixedArt } from './Art.tsx';

const BASE: Record<string, string> = {
  exalted: 'Exalted Orb', divine: 'Divine Orb', chaos: 'Chaos Orb', aug: 'Orb of Augmentation', transmute: 'Orb of Transmutation',
  regal: 'Regal Orb', alch: 'Orb of Alchemy', annul: 'Orb of Annulment', vaal: 'Vaal Orb', mirror: 'Mirror of Kalandra',
};

export function CurrencyIcon({ currency, name }: { currency: string; name: string }) {
  const src = BASE[currency] ? itemArt({ base: BASE[currency] })?.src : undefined;
  const [failed, setFailed] = useState<string>();
  return (
    <>
      <FixedArt src={src} label={name} size={18} onFail={() => setFailed(src)} />
      {(!src || failed === src) && <span>{name}</span>}
    </>
  );
}

export function Price({ amount, currency, name }: { amount: number; currency: string; name: string }) {
  return <span className="price" title={`${amount} ${name}`}>{amount} <CurrencyIcon currency={currency} name={name} /></span>;
}
