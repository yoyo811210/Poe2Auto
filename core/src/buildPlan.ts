// Validation + file helpers for the official PoE2 Build Planner format (*.build).
import type { BuildPlan } from '../../shared/types.ts';

const isStr = (v: unknown): v is string => typeof v === 'string';
const isUint = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Checks a plan against the documented schema. Returns human-readable problems (empty = valid). */
export function validatePlan(plan: unknown): string[] {
  const errors: string[] = [];
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);

  const optStr = (o: Record<string, unknown>, key: string, path: string) => {
    if (o[key] !== undefined && !isStr(o[key])) err(`${path}.${key}`, 'must be a string');
  };
  const levelInterval = (o: Record<string, unknown>, path: string) => {
    const v = o.level_interval;
    if (v === undefined) return;
    if (!(isUint(v) || (Array.isArray(v) && v.every(isUint)))) err(`${path}.level_interval`, 'must be uint or uint[]');
  };
  const knownKeys = (o: Record<string, unknown>, keys: string[], path: string) => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) err(`${path}.${k}`, 'unknown field');
  };
  const idOrObject = (v: unknown, path: string, check: (o: Record<string, unknown>, path: string) => void) => {
    if (isStr(v)) { if (!v) err(path, 'empty id'); return; }
    if (!isObj(v)) { err(path, 'must be an id string or an object'); return; }
    if (!isStr(v.id) || !v.id) err(`${path}.id`, 'required string');
    levelInterval(v, path);
    optStr(v, 'additional_text', path);
    check(v, path);
  };

  if (!isObj(plan)) return ['plan: must be an object'];
  knownKeys(plan, ['name', 'author', 'link', 'description', 'ascendancy', 'passives', 'skills', 'inventory_slots'], 'plan');
  if (!isStr(plan.name) || !plan.name.trim()) err('plan.name', 'required string');
  for (const k of ['author', 'link', 'description', 'ascendancy']) optStr(plan, k, 'plan');

  if (plan.passives !== undefined) {
    if (!Array.isArray(plan.passives)) err('plan.passives', 'must be an array');
    else plan.passives.forEach((p, i) => idOrObject(p, `plan.passives[${i}]`, (o, path) => {
      knownKeys(o, ['id', 'level_interval', 'weapon_set', 'additional_text'], path);
      if (o.weapon_set !== undefined && !(isUint(o.weapon_set) && o.weapon_set <= 2)) err(`${path}.weapon_set`, 'must be 0–2');
    }));
  }

  if (plan.skills !== undefined) {
    if (!Array.isArray(plan.skills)) err('plan.skills', 'must be an array');
    else plan.skills.forEach((s, i) => idOrObject(s, `plan.skills[${i}]`, (o, path) => {
      knownKeys(o, ['id', 'level_interval', 'additional_text', 'support_skills'], path);
      if (o.support_skills === undefined) return;
      if (!Array.isArray(o.support_skills)) { err(`${path}.support_skills`, 'must be an array'); return; }
      o.support_skills.forEach((sup, j) => idOrObject(sup, `${path}.support_skills[${j}]`, (so, sp) =>
        knownKeys(so, ['id', 'level_interval', 'additional_text'], sp)));
    }));
  }

  if (plan.inventory_slots !== undefined) {
    if (!Array.isArray(plan.inventory_slots)) err('plan.inventory_slots', 'must be an array');
    else plan.inventory_slots.forEach((s, i) => {
      const path = `plan.inventory_slots[${i}]`;
      if (!isObj(s)) { err(path, 'must be an object'); return; }
      knownKeys(s, ['inventory_id', 'slot_x', 'slot_y', 'level_interval', 'unique_name', 'additional_text'], path);
      if (!isStr(s.inventory_id) || !s.inventory_id) err(`${path}.inventory_id`, 'required string');
      for (const k of ['slot_x', 'slot_y']) if (s[k] !== undefined && !isUint(s[k])) err(`${path}.${k}`, 'must be uint');
      levelInterval(s, path);
      optStr(s, 'unique_name', path);
      optStr(s, 'additional_text', path);
    });
  }
  return errors;
}

/** Windows-safe file name for a plan: "<name>.build". */
export function planFileName(name: string): string {
  const base = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 100);
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) || !base ? `build ${base}`.trim() : base;
  return `${safe}.build`;
}

/** Serialized file contents (UTF-8, no BOM). */
export function serializePlan(plan: BuildPlan): string {
  return JSON.stringify(plan, null, 2) + '\n';
}
