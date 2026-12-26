import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from './fixtures.js';
import { clipURL, createClipClock, landing, phoneSeekTime, posterTile, rubberBand, springAt, stepIndex, usesPhonePlayer } from '../js/guide.js';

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

test('播放地址从这一段的起点放到终点', () => {
  const query = new URL(clipURL(first, first.steps[1])).searchParams;
  assert.equal(query.get('bvid'), 'BV1S8ArzREru');
  assert.equal(query.get('t'), '305');
  assert.equal(query.get('endTime'), '727');
});

test('手机版播放器要的 aid、cid 都带上，autoplay 写成 true', () => {
  const query = new URL(clipURL(first, first.steps[0])).searchParams;
  assert.equal(query.get('aid'), '116136050103658');
  assert.equal(query.get('cid'), '36300655677');
  assert.equal(query.get('autoplay'), 'true');
});

test('提前加载时不自动播放，iPhone 上用分段的视频流', () => {
  const query = new URL(clipURL(first, first.steps[0], false)).searchParams;
  assert.equal(query.get('autoplay'), 'false');
  assert.equal(query.get('useHls'), 'true');
});

test('认得出哪些设备会用手机版播放器', () => {
  const safari = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6';
  assert.ok(usesPhonePlayer(`Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${safari} Mobile/15E148 Safari/604.1`));
  assert.ok(usesPhonePlayer('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'));
  assert.ok(!usesPhonePlayer(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${safari} Safari/605.1.15`));
});

test('封面取预览图里对应的那一格，第 100 格起在第二张拼图', () => {
  const at = posterAt => posterTile(first, { posterAt });
  assert.equal(at(269).src, first.previews[0]);
  assert.equal(at(269).y, 4 * 270);
  assert.equal(Math.round(at(269).x), 5 * 480 + 164);
  assert.equal(at(593).src, first.previews[0]);
  assert.equal(at(594).src, first.previews[1]);
  assert.equal(at(660).y, 270);
});

test('封面盖多久跟着网速走：快的 1.8 秒，慢的更久，最多 5 秒', () => {
  // [拼图用时, 播放器页面加载用时, 实测最慢多久画面才对]
  for (const [sheet, load, right] of [[134, 300, 1410], [481, 790, 1780], [814, 1030, 2630], [1940, 1940, 4850]]) {
    assert.ok(phoneSeekTime(sheet, load) >= right, `下载好拼图后，${sheet} 毫秒`);
    assert.ok(phoneSeekTime(3, load) >= right - 60, `拼图在缓存里，${load} 毫秒`);
  }
  assert.equal(phoneSeekTime(134, 300), 1800);
  assert.equal(phoneSeekTime(0, 0), 1800);
  assert.equal(phoneSeekTime(9000, 9000), 5000);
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

test('iPhone 上点了播放才开始计时，一直没点就一直等', () => {
  const clock = createClipClock(20, { waitsForTap: true });
  assert.equal(run(clock, 60), 'playing');
  assert.equal(run(clock, 19, { touching: true }), 'playing');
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
