import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePlan, planFileName, serializePlan } from '../src/buildPlan.ts';

// Shape of the official "Titan Warrior" example (abridged).
const OFFICIAL_LIKE = {
  name: 'Titan Warrior',
  author: 'Grinding Gear Games',
  ascendancy: 'Warrior1',
  passives: [
    'marauder_brute_notable1',
    { id: 'strength89', additional_text: '<m>{<red>{Strength +5 is recommended}}' },
    'AscendancyWarrior1Notable4',
  ],
  skills: [
    {
      id: 'Metadata/Items/Gems/SkillGemEarthquake',
      level_interval: [1, 100],
      support_skills: ['Metadata/Items/Gems/SupportGemFastForward', { id: 'Metadata/Items/Gems/SupportGemTireless', level_interval: 12 }],
    },
  ],
  inventory_slots: [{ inventory_id: 'Weapon1', additional_text: 'Any mace' }, { inventory_id: 'Ring1', unique_name: "Kalandra's Touch" }],
};

test('official-style plan is valid', () => {
  assert.deepEqual(validatePlan(OFFICIAL_LIKE), []);
});

test('validator catches schema problems', () => {
  const bad = {
    passives: [{ id: 'x', weapon_set: 3 }, 42],
    skills: [{ support_skills: 'nope' }],
    inventory_slots: [{ slot_x: -1 }],
    extra: true,
  };
  const errors = validatePlan(bad);
  for (const expected of [
    'plan.name', 'plan.extra', 'weapon_set', 'plan.passives[1]', 'plan.skills[0].id',
    'support_skills', 'inventory_id', 'slot_x',
  ]) {
    assert.ok(errors.some(e => e.includes(expected)), `expected an error mentioning ${expected}: ${errors.join(' | ')}`);
  }
});

test('file names are safe on Windows', () => {
  assert.equal(planFileName('Titan Warrior'), 'Titan Warrior.build');
  assert.equal(planFileName('a/b:c*d?"e<f>g|h'), 'a b c d e f g h.build');
  assert.equal(planFileName('trailing dots...'), 'trailing dots.build');
  assert.equal(planFileName('CON'), 'build CON.build');
  assert.equal(planFileName('   '), 'build.build');
  assert.equal(planFileName('閃電箭 遊俠'), '閃電箭 遊俠.build');
});

test('serialized plan is plain JSON without BOM', () => {
  const s = serializePlan({ name: 'x' });
  assert.equal(s.charCodeAt(0), '{'.charCodeAt(0));
  assert.deepEqual(JSON.parse(s), { name: 'x' });
});
