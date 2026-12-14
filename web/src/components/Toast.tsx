// 「已儲存 ✔」之類的短提示,2 秒後自動消失。任何地方呼叫 toast();App 內放一個 <ToastHost />。
import { useEffect, useState } from 'react';

let current: { id: number; text: string } | undefined;
let seq = 0;
const listeners = new Set<() => void>();
export const TOAST_MS = 2000;

export function toast(text: string): void {
  const id = ++seq;
  current = { id, text };
  listeners.forEach(fn => fn());
  setTimeout(() => { if (current?.id === id) { current = undefined; listeners.forEach(fn => fn()); } }, TOAST_MS);
}

export function ToastHost() {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force(n => n + 1);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  return current ? <div className="toast" role="status" aria-live="polite" key={current.id}>{current.text}</div> : null;
}
