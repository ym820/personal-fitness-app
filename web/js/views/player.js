import { html } from '../dom.js';
import { watchURL } from '../catalog.js';
import { clipURL, createClipClock, usesPhonePlayer, waitsForTap } from '../guide.js';

/** 播放器页面加载完到真正开始放，大约要这么久 */
const START_DELAY_SECONDS = 2;

/**
 * 在 box 里放一个动作的讲解片段，返回停止计时的函数（播放器由调用方换掉）。
 * 放完调 onEnd；中途碰过播放器、计时不准时改调 onAsk，视频继续放；去 B 站看原视频时调 onLeave。
 */
export function playClip(box, { episode, step, onEnd, onAsk, onLeave }) {
  // 电脑版播放器右上角自带「进入哔哩哔哩」，手机版没有，不能盖一个看不见的链接
  const link = usesPhonePlayer(navigator.userAgent) ? '' : html`<a class="to-source" href="${watchURL(episode)}?t=${step.start}"
    target="_blank" rel="noopener" draggable="false" aria-label="去 B 站看原视频"></a>`;
  // sandbox 里不给弹窗权限：手机上点视频画面会跳去 B 站，这样只会暂停
  box.innerHTML = String(html`<iframe src="${clipURL(episode, step)}" title="${step.nameZh}讲解视频"
    sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; fullscreen" allowfullscreen></iframe>${link}`);
  const frame = box.firstElementChild;
  // 等链接打开了再停掉这边的视频，不然两边一起出声
  box.querySelector('.to-source')?.addEventListener('click', () => setTimeout(onLeave));
  const clock = createClipClock(step.end - step.start + START_DELAY_SECONDS, { waitsForTap: waitsForTap(navigator.userAgent) });
  let timer;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  frame.addEventListener('load', () => {
    if (stopped) return;
    let last = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      const state = clock.tick(now - last, { visible: !document.hidden, touching: document.activeElement === frame });
      last = now;
      if (state === 'playing') return;
      stop();
      if (state === 'ended') onEnd();
      else onAsk();
    }, 500);
  }, { once: true });
  return stop;
}
