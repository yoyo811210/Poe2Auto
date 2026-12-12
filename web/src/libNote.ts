// The calculation notes stored in library.json are sentences in one language (see engine/worker.lua).
// They are taken apart and rebuilt in the UI language with translated names.
export interface NoteNames { gem: (en: string) => string; monster: (en: string) => string }

export function libNote(w: string, zh: boolean, names: NoteNames): string {
  let m: RegExpExecArray | null;
  if ((m = /^(?:同伴：(.+?)（|Companion: (.+?) \(the )/.exec(w))) {
    const n = names.monster(m[1] ?? m[2]);
    const gem = names.gem('Tame Beast');
    return zh ? `同伴：${n}（${gem}抓到後的野獸）` : `Companion: ${n} (the beast Tame Beast captures)`;
  }
  if ((m = /^(?:幽魂：(.+?)（|Spectre: (.+?) \(the )/.exec(w))) {
    const n = names.monster(m[1] ?? m[2]);
    const gem = names.gem('Summon Spectre');
    return zh ? `幽魂：${n}（${gem}綁定的怪物）` : `Spectre: ${n} (the monster bound to Summon Spectre)`;
  }
  if ((m = /^(?:主技能改算「(.+?)」|Main skill set to "(.+?)")/.exec(w))) {
    // A minion's skill is stored as "<gem>：<minion skill>" (full-width colon from the engine).
    const parts = (m[1] ?? m[2]).split(/\s*[：:]\s*/).map(p => names.gem(p));
    const n = parts.join(zh ? '：' : ': ');
    return zh ? `主技能改算「${n}」（原本的技能本身沒有傷害）` : `Main skill set to "${n}" (the first one deals no damage itself)`;
  }
  if ((m = /^(?:血統輔助：|Lineage support: )(.+?) (?:取代|replaces) (.+?)\s*[（(]DPS \+(\d+)%[）)]/.exec(w))) {
    const [, a, b, pct] = m;
    return zh ? `血統輔助：${names.gem(a)} 取代 ${names.gem(b)}（DPS +${pct}%）` : `Lineage support: ${names.gem(a)} replaces ${names.gem(b)} (DPS +${pct}%)`;
  }
  return w;
}
