import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SurvivalCheck } from '../../shared/types.ts';
import { topTodos } from '../src/todo.ts';

const check = (id: SurvivalCheck['id'], status: SurvivalCheck['status']): SurvivalCheck =>
  ({ id, status, group: 'survival' });
const ids = (checks: SurvivalCheck[]) => topTodos(checks).map(x => x.check.id);

test('屬性、精魂排最前;三抗性只佔一件', () => {
  const todos = topTodos([
    check('fireResist', 'bad'), check('coldResist', 'bad'), check('lightningResist', 'bad'),
    check('maxHit', 'bad'), check('spirit', 'warn'), check('attributes', 'bad'),
  ]);
  assert.deepEqual(todos.map(x => x.check.id), ['attributes', 'spirit', 'fireResist']);
  assert.deepEqual(todos[2].resists?.map(c => c.id), ['fireResist', 'coldResist', 'lightningResist']);
});

test('其餘依嚴重度;合併項取最嚴重的狀態;通過的不列', () => {
  const checks = [check('fireResist', 'warn'), check('coldResist', 'bad'), check('pool', 'warn'), check('mana', 'bad'), check('attributes', 'ok')];
  assert.deepEqual(ids(checks), ['coldResist', 'mana', 'pool']);
});

test('只缺一種抗性時不合併;混沌抗性獨立', () => {
  const todos = topTodos([check('fireResist', 'bad'), check('chaosResist', 'warn')]);
  assert.deepEqual(todos.map(x => [x.check.id, x.resists]), [['fireResist', undefined], ['chaosResist', undefined]]);
});
