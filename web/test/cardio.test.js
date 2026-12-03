import test from 'node:test';
import assert from 'node:assert/strict';
import { cardioName, isCardio, lastCardio, makeCardioWorkout, validCardio } from '../js/cardio.js';

const endedAt = new Date('2026-12-03T20:30:00Z');

test('记一次有氧：开始时间按结束时间往前推，没有组', () => {
  const w = makeCardioWorkout({ id: 'c1', type: 'treadmill', minutes: 30, distanceMi: 2.5, calories: 280, endedAt });
  assert.deepEqual(w, {
    id: 'c1',
    date: '2026-12-03T20:00:00.000Z',
    durationSeconds: 1800,
    templateId: 'cardio',
    sets: [],
    cardio: { type: 'treadmill', distanceMi: 2.5, calories: 280 },
    deleted: false,
  });
  assert.equal(isCardio(w), true);
});

test('距离和卡路里没填就不存', () => {
  const w = makeCardioWorkout({ id: 'c1', type: 'bike', minutes: 20, endedAt });
  assert.deepEqual(w.cardio, { type: 'bike' });
});

test('最近一次有氧：按日期找，不看力量训练', () => {
  const a = makeCardioWorkout({ id: 'a', type: 'bike', minutes: 20, endedAt: new Date('2026-12-01T10:00:00Z') });
  const b = makeCardioWorkout({ id: 'b', type: 'rower', minutes: 25, endedAt: new Date('2026-12-02T10:00:00Z') });
  const strength = { id: 's', date: '2026-12-03T10:00:00Z', templateId: 'A', sets: [], durationSeconds: 60 };
  assert.equal(lastCardio([b, strength, a]).id, 'b');
  assert.equal(lastCardio([strength]), null);
});

test('类型名：认识的显示中文，不认识的显示「有氧」', () => {
  assert.equal(cardioName('elliptical'), '椭圆机');
  assert.equal(cardioName('swim'), '有氧');
});

test('同步下来的 cardio 字段检查', () => {
  assert.equal(validCardio(undefined), true);
  assert.equal(validCardio({ type: 'bike' }), true);
  assert.equal(validCardio({ type: 'bike', distanceMi: 3, calories: 200 }), true);
  assert.equal(validCardio({ type: 'bike', calories: '200' }), false);
  assert.equal(validCardio({}), false);
  assert.equal(validCardio(null), false);
});
