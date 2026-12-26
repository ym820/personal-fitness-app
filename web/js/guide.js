/** 网址里的步骤号（从 1 数）→ 第几页（从 0 数）。没写或超出范围时落在最近的一页 */
export function stepIndex(episode, text) {
  const number = Math.trunc(Number(text)) || 1;
  return Math.min(Math.max(number, 1), episode.steps.length) - 1;
}

/**
 * 每个动作的封面：从 B 站拖进度条时用的预览图里取一格，不用自己截图。
 * 一张拼图 10×10 格，每格 480×270，大约 6 秒一格；竖版画面在格子正中。
 * 返回拼图地址，和它在 9:16 的框里要往左、往上挪百分之几。
 */
export function posterTile(episode, step) {
  const tile = Math.floor(step.posterAt / 6) + 1;
  const frameWidth = 270 * 9 / 16;
  const frameLeft = (tile % 10) * 480 + (480 - frameWidth) / 2;
  return {
    src: episode.previews[Math.floor(tile / 100)],
    left: -frameLeft / frameWidth * 100,
    top: -Math.floor(tile % 100 / 10) * 100,
  };
}

/** B 站外链播放器，从这一段的起点自动播放。它没有「结束时间」参数，结束靠 createClipClock */
export const clipURL = (episode, step) =>
  `https://player.bilibili.com/player.html?bvid=${episode.id}&t=${step.start}&autoplay=1&danmaku=0`;

/** 刚打开就点了播放器，多半是没能自动播放、手动点的开始 */
const LATE_START_MS = 8000;

/**
 * 估计一段放完了没有。播放器不告诉外面播到哪，只能自己计时：
 * 没碰过播放器，时间到了就是放完了（ended），可以关掉；
 * 碰过就可能暂停或拖动过，计时不准，只提示（asking），不打断。
 */
export function createClipClock(seconds) {
  let elapsed = 0;
  let touched = false;
  return {
    tick(ms, { visible, touching }) {
      if (touching && !touched) {
        touched = true;
        if (elapsed < LATE_START_MS) elapsed = 0;
      }
      // 切到后台时视频会停；手机锁屏后回来，间隔会很长，也不能算进去
      if (visible) elapsed += Math.min(ms, 1000);
      if (elapsed < seconds * 1000) return 'playing';
      return touched ? 'asking' : 'ended';
    },
  };
}

/**
 * 抽屉松手后停在哪边：0 弹出，1 收起。按松手时的速度往前估一段再看离哪边近，轻轻一甩也能到头。
 * at 是收起了多少（0 到 1），speed 是每毫秒变多少。
 */
export const landing = (at, speed) => (at + speed * 300 > 0.5 ? 1 : 0);

/** 拖过头时越拖越紧，不会硬停住 */
export function rubberBand(at) {
  const over = at < 0 ? at : at > 1 ? at - 1 : 0;
  return at - over + over * 0.3 / (1 + Math.abs(over) * 2);
}

/** 不回弹的弹簧：离终点 offset、速度 speed（每毫秒），过了 ms 毫秒后离终点还有多远 */
export function springAt(offset, speed, ms) {
  const stiffness = 0.018;
  return (offset + (speed + stiffness * offset) * ms) * Math.exp(-stiffness * ms);
}
