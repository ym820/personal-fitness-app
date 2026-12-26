import { html } from '../dom.js';
import { watchURL } from '../catalog.js';
import { clipURL, createClipClock, phoneSeekTime, usesPhonePlayer } from '../guide.js';

/** 播放器页面加载完后，大约还要这么久才能点。加载得慢，这一步也跟着慢 */
const settleTime = load => Math.max(500, load * 0.4);
/** 这么久还没加载完就不等了，拿走封面，让人看到播放器自己的样子 */
const GIVE_UP_MS = 12000;
/** 播放器页面加载完以后，视频还要在后台加载这么久。没加载完就点，剩下的也要等 */
const PHONE_BUFFER_MS = 1700;
/** 电脑版是跳好了再放，页面加载完很快就有画面 */
const DESKTOP_SEEK_MS = 900;
/** 从开始放到真正有画面的时间，算片段放完时要加上 */
const PHONE_START_DELAY_SECONDS = 3;
const DESKTOP_START_DELAY_SECONDS = 2;

/** 用来估网速的两个数，都取最慢的一次：下载一张封面拼图、加载播放器页面各用了多少毫秒 */
let slowestSheet = 0;
let slowestLoad = 0;
export const noteSheetTime = ms => { slowestSheet = Math.max(slowestSheet, ms); };
const seekTime = phone => phone ? phoneSeekTime(slowestSheet, slowestLoad) : DESKTOP_SEEK_MS;

/**
 * 在 box 里加载一个动作的讲解片段，返回停止计时的函数（播放器由调用方清掉）。
 * 播放器不告诉外面任何事，只能按时间和有没有点到它来猜，走到哪一步就调 onChange：
 *   ready     加载好了，等人点它（只有 tapToPlay 时有；不然加载好就自己放）
 *   starting  开始放了，但画面还没跳到起点
 *   playing   画面对了，可以拿走封面
 *   ended     放完了
 *   asking    差不多放完了，但中途碰过播放器，计时不准
 *   left      去 B 站看原视频了
 */
export function playClip(box, { episode, step, tapToPlay, onChange }) {
  const phone = usesPhonePlayer(navigator.userAgent);
  // 电脑版播放器右上角自带「进入哔哩哔哩」，手机版没有，不能盖一个看不见的链接
  const link = phone ? '' : html`<a class="to-source" href="${watchURL(episode)}?t=${step.start}"
    target="_blank" rel="noopener" draggable="false" aria-label="去 B 站看原视频"></a>`;
  // sandbox 里不给弹窗权限：手机上点视频画面会跳去 B 站，这样只会暂停
  box.innerHTML = String(html`<iframe src="${clipURL(episode, step, !tapToPlay)}" title="${step.nameZh}讲解视频"
    sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; fullscreen" allowfullscreen></iframe>${link}`);
  const frame = box.firstElementChild;
  // 等链接打开了再停掉这边的视频，不然两边一起出声
  box.querySelector('.to-source')?.addEventListener('click', () => setTimeout(onChange, 0, 'left'));
  const delay = phone ? PHONE_START_DELAY_SECONDS : DESKTOP_START_DELAY_SECONDS;
  const clock = createClipClock(step.end - step.start + delay, { waitsForTap: tapToPlay });
  const inserted = performance.now();
  let phase = 'loading';
  /** 进入这一步的时刻 */
  let since = inserted;
  let last = inserted;
  /** 播放器页面加载完的时刻 */
  let loadedAt = 0;
  /** 开始放以后，画面大约在这个时刻才对 */
  const rightAt = () => Math.max(since, tapToPlay ? loadedAt + PHONE_BUFFER_MS : 0) + seekTime(phone);
  const enter = next => {
    phase = next;
    since = performance.now();
    onChange(next);
  };
  frame.addEventListener('load', () => {
    // 手机上会从一个地址转到另一个，可能加载完两次，按后一次算
    loadedAt = performance.now();
    if (phase === 'loading') slowestLoad = Math.max(slowestLoad, loadedAt - inserted);
  });
  const timer = setInterval(() => {
    const now = performance.now();
    const waited = now - since;
    const touching = document.activeElement === frame;
    const state = loadedAt ? clock.tick(now - last, { visible: !document.hidden, touching }) : 'playing';
    last = now;
    if (!loadedAt && waited >= GIVE_UP_MS && phase === 'loading') enter('playing');
    else if (loadedAt && phase === 'loading' && !tapToPlay) enter('starting');
    else if (loadedAt && phase === 'loading' && now - loadedAt >= settleTime(loadedAt - inserted)) enter('ready');
    else if (phase === 'ready' && touching) enter('starting');
    else if (phase === 'starting' && now >= rightAt()) enter('playing');
    if (state === 'playing') return;
    clearInterval(timer);
    onChange(state);
  }, 100);
  return () => clearInterval(timer);
}
