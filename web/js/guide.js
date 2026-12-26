/** 网址里的步骤号（从 1 数）→ 第几页（从 0 数）。没写或超出范围时落在最近的一页 */
export function stepIndex(episode, text) {
  const number = Math.trunc(Number(text)) || 1;
  return Math.min(Math.max(number, 1), episode.steps.length) - 1;
}

/**
 * 每个动作的封面：从 B 站拖进度条时用的预览图里取一格，不用自己截图。
 * 一张拼图 10×10 格，每格 480×270，大约 6 秒一格；竖版画面在格子正中。
 * 返回拼图地址，和竖版画面在拼图上的位置、大小。
 */
export function posterTile(episode, step) {
  const tile = Math.floor(step.posterAt / 6) + 1;
  const width = 270 * 9 / 16;
  return {
    src: episode.previews[Math.floor(tile / 100)],
    x: (tile % 10) * 480 + (480 - width) / 2,
    y: Math.floor(tile % 100 / 10) * 270,
    width,
    height: 270,
  };
}

/**
 * B 站外链播放器，从这一段的起点放，autoplay 是加载完自己放还是等人点。同一个地址，手机上会转到另一个播放器，两边认的参数不一样：
 * 手机版要同时有 aid 和 cid，只给 bvid 会去查视频信息，被拦下后就放「非常抱歉」的报错视频；
 * autoplay 只认 true 和 false；后面几个参数只有手机版认，电脑版关弹幕用 danmaku=0。
 * 不能自动出声时，autoplayMode=unmuted 是停在开头等人点，点了就有声音；
 * 不写的话有时停住、有时静音放，静音后要先暂停才能点到喇叭。
 * useHls 是分段加载，只有 iPhone 用得上：默认的 mp4 要先下完整个视频的索引，10 Mbps 下点了要等 1 到 9 秒，分段后稳定在 2 到 3 秒。
 */
export const clipURL = (episode, step, autoplay = true) =>
  `https://player.bilibili.com/player.html?bvid=${episode.id}&aid=${episode.aid}&cid=${episode.cid}`
  + `&t=${step.start}&autoplay=${autoplay}&danmaku=0`
  + `&endTime=${step.end}&autoplayMode=unmuted&danmakuClosed=true&noToast=true&useHls=true`;

/** B 站会不会转到手机版播放器，判断方法和它自己的一样 */
export const usesPhonePlayer = userAgent => /AppleWebKit.*Mobile/.test(userAgent);

/** iPhone 不让网页自动出声，得直接点到播放器上才放 */
export const waitsForTap = userAgent => /iPhone|iPad|iPod/.test(userAgent);

/**
 * 手机版播放器先从 0 秒放起，再跳到这一段的起点，中间会卡一下。这是点了以后多少毫秒画面才对，封面要盖到那时候。
 * 实测最慢：直连 1.4 秒，30 Mbps 1.8 秒，10 Mbps 2.6 秒，4 Mbps 4.9 秒。
 * 网页问不到网速，拿下载一张封面拼图（约 0.5 MB）的用时来估，上面四种网速分别是 0.13、0.48、0.81、1.94 秒。
 * 拼图是从缓存里拿的（几乎不花时间）就看不出网速，改用播放器页面的加载用时，没那么准，所以多留一些。
 */
export function phoneSeekTime(sheetMs, loadMs) {
  const estimate = sheetMs > 50 ? 1100 + sheetMs * 2.2 : loadMs * 2.5;
  return Math.min(Math.max(estimate, 1800), 5000);
}

/** 刚打开就点了播放器，多半是没能自动播放、手动点的开始 */
const LATE_START_MS = 8000;

/**
 * 估计一段放完了没有。播放器不告诉外面播到哪，只能自己计时：
 * 没碰过播放器，时间到了就是放完了（ended），可以关掉；
 * 碰过就可能暂停或拖动过，计时不准，只提示（asking），不打断。
 * waitsForTap 时点了播放器才开始计时。
 */
export function createClipClock(seconds, { waitsForTap = false } = {}) {
  let elapsed = 0;
  let touched = false;
  return {
    tick(ms, { visible, touching }) {
      if (touching && !touched) {
        touched = true;
        if (elapsed < LATE_START_MS) elapsed = 0;
      }
      if (waitsForTap && !touched) return 'playing';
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
