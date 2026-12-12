// Class / ascendancy portrait: the game's own ascendancy artwork (bundled with the passive tree art).
import { useState } from 'react';
import { classLabel } from '../names.ts';

const ASCENDANCIES = new Set(['Abyssal Lich', 'Acolyte of Chayula', 'Amazon', 'Blood Mage', 'Chronomancer', 'Deadeye', 'Disciple of Varashta',
  'Gemling Legionnaire', 'Infernalist', 'Invoker', 'Lich', 'Martial Artist', 'Oracle', 'Pathfinder', 'Ritualist', 'Shaman', 'Smith of Kitava',
  'Spirit Walker', 'Stormweaver', 'Tactician', 'Titan', 'Warbringer', 'Witchhunter',
  // PoE2 1.0 (Duelist, Shadow); art comes from npm run update:tree-art, missing art shows the placeholder.
  'Assassin', 'Infiltrator', 'Knight', 'Master at Arms',
  'Druid', 'Duelist', 'Huntress', 'Marauder', 'Mercenary', 'Monk', 'Ranger', 'Shadow', 'Sorceress', 'Templar', 'Warrior', 'Witch']);

export function portraitUrl(ascendancy?: string | null, cls?: string | null): string | undefined {
  const n = [ascendancy, cls].find(x => x && x !== 'None' && ASCENDANCIES.has(x));
  return n ? `./tree-art/Classes${n.replace(/ /g, '_')}.webp` : undefined;
}

export function Portrait({ ascendancy, cls, size = 28 }: { ascendancy?: string | null; cls?: string | null; size?: number }) {
  const src = portraitUrl(ascendancy, cls);
  // PoB 對沒昇華的角色給字串 "None",不能拿來當名稱。
  const label = classLabel([ascendancy, cls].find(x => x && x !== 'None') ?? '');
  const [failed, setFailed] = useState<string>();
  // 沒有立繪(不認得的職業)或載入失敗時留同樣大小的佔位框,清單不會跳。
  if (!src || failed === src) return <span className="fixed-art empty portrait" style={{ width: size, height: size }} title={label} />;
  return <img className="portrait" src={src} width={size} height={size} alt={label} loading="lazy" draggable={false} onError={() => setFailed(src)} />;
}
