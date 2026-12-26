import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from './fixtures.js';
import { clipURL, createClipClock, landing, posterTile, rubberBand, springAt, stepIndex } from '../js/guide.js';

const first = catalog.episode(1);

test('第 1 集有 5 个动作，其余 3 集先占位', () => {
  assert.deepEqual(catalog.guide.episodes.map(e => e.steps.length), [5, 0, 0, 0]);
  assert.equal(catalog.episode(9), undefined);
});

test('每段在视频时长内，按顺序排，不重叠', () => {
  for (const episode of catalog.guide.episodes) {
    let previous = 0;
    for (const step of episode.steps) {
      assert.ok(step.start >= previous && step.end > step.start && step.end <= episode.durationSeconds, step.nameZh);
      previous = step.end;
    }
  }
});

test('网址里的步骤号从 1 数，没写、写错、超出范围都落在有效的一页', () => {
  assert.equal(stepIndex(first, ''), 0);
  assert.equal(stepIndex(first, '3'), 2);
  assert.equal(stepIndex(first, '0'), 0);
  assert.equal(stepIndex(first, '99'), 4);
});

test('播放地址从这一段的起点开始', () => {
  const url = new URL(clipURL(first, first.steps[1]));
  assert.equal(url.searchParams.get('bvid'), 'BV1S8ArzREru');
  assert.equal(url.searchParams.get('t'), '305');
});

test('封面取预览图里对应的那一格，第 100 格起在第二张拼图', () => {
  const at = posterAt => posterTile(first, { posterAt });
  assert.equal(at(269).src, first.previews[0]);
  assert.equal(at(269).top, -400);
  assert.equal(Math.round(at(269).left), -1688);
  assert.equal(at(593).src, first.previews[0]);
  assert.equal(at(594).src, first.previews[1]);
  assert.equal(at(660).top, -100);
});

const run = (clock, seconds, state = {}) => {
  let result;
  for (let i = 0; i < seconds * 2; i++) result = clock.tick(500, { visible: true, touching: false, ...state });
  return result;
};

test('没碰过播放器，时间到了就结束', () => {
  const clock = createClipClock(10);
  assert.equal(run(clock, 9), 'playing');
  assert.equal(run(clock, 1), 'ended');
});

test('中途碰过播放器，时间到了只提示', () => {
  const clock = createClipClock(20);
  run(clock, 10);
  assert.equal(run(clock, 9, { touching: true }), 'playing');
  assert.equal(run(clock, 1), 'asking');
});

test('没能自动播放、点了才开始的，从点的那一刻算起', () => {
  const clock = createClipClock(10);
  run(clock, 5);
  assert.equal(run(clock, 9, { touching: true }), 'playing');
  assert.equal(run(clock, 1, { touching: true }), 'asking');
});

test('在后台的时间不算，锁屏后回来的长间隔最多算一秒', () => {
  const clock = createClipClock(10);
  assert.equal(run(clock, 60, { visible: false }), 'playing');
  assert.equal(clock.tick(600000, { visible: true, touching: false }), 'playing');
});

test('抽屉慢慢松手去近的一边，甩一下就去甩的方向', () => {
  assert.equal(landing(0.4, 0), 0);
  assert.equal(landing(0.6, 0), 1);
  assert.equal(landing(0.2, 0.003), 1);
  assert.equal(landing(0.8, -0.003), 0);
});

test('抽屉范围内跟手，拖过头越来越紧', () => {
  assert.equal(rubberBand(0.3), 0.3);
  assert.equal(rubberBand(1), 1);
  assert.ok(rubberBand(-0.2) < 0 && rubberBand(-0.2) > -0.06);
  assert.ok(rubberBand(1.2) > 1 && rubberBand(1.2) < 1.06);
});

test('抽屉松手后从原处、按原来的速度接着动，半秒内停稳，不冲过头', () => {
  assert.equal(springAt(-0.6, 0.002, 0), -0.6);
  assert.ok(Math.abs((springAt(-0.6, 0.002, 1) + 0.6) - 0.002) < 0.0002);
  assert.ok(Math.abs(springAt(-0.6, 0.002, 500)) < 0.002);
  for (let ms = 0; ms < 600; ms += 16) assert.ok(springAt(-0.6, 0, ms) <= 0);
});
