import { html } from '../dom.js';
import { thumbnailURL, watchURL } from '../catalog.js';
import { posterTile, stepIndex, waitsForTap } from '../guide.js';
import * as F from '../format.js';
import { mountBack } from './common.js';
import { mountDrawer } from './drawer.js';
import { noteSheetTime, playClip } from './player.js';

/** 播放器要用到的几个服务器，提前连好，点进去能快一些。B 站的播放器页面会从第一个转到第二个 */
const PLAYER_HOSTS = ['player.bilibili.com', 'www.bilibili.com', 's1.hdslb.com', 'api.bilibili.com'];
const preconnect = html`${PLAYER_HOSTS.map(host => html`<link rel="preconnect" href="https://${host}">`)}`;

/** 动作库顶部的入口：4 集横着排，和示范视频一个样式 */
export function guideStrip(guide) {
  return html`${preconnect}<h3 class="section-header">${guide.nameZh}</h3>
    <div class="videos">${guide.episodes.map(episode => html`<a class="video" href="#/guide/${episode.number}">
      <span class="video-thumb">${cover(episode)}</span>
      <span class="video-title">${episode.nameZh}</span>
      <span class="footnote secondary">第 ${episode.number} 集${episode.steps.length ? '' : '，还没整理'}</span>
    </a>`)}</div>`;
}

/** 装饰图。B 站封面有防盗链，不带来源（referrer）才能加载 */
const cover = episode => html`<img src="${thumbnailURL(episode)}" alt="" referrerpolicy="no-referrer" data-cover>`;

/** 封面加载失败（没网或地址过期）就去掉，留下底色，不显示破图 */
export function mountCovers(root) {
  for (const image of root.querySelectorAll('[data-cover]')) image.addEventListener('error', () => image.remove());
}

/** 一集教学：上面放视频，下面的卡片一个动作一张，左右滑动，往上拉看要点。第几张写在网址里，刷新后还在原处 */
export function guideView(app, number, stepText) {
  const episode = app.catalog.episode(Number(number));
  if (!episode) return { html: html`<p class="empty">找不到这一集</p>` };
  const { steps } = episode;

  if (!steps.length) {
    return {
      html: html`<nav class="navbar"><button class="back" data-action="back">‹ 返回</button><span>第 ${episode.number} 集</span></nav>
        <div class="empty">
          <strong>${episode.nameZh}</strong>
          <p>还没整理</p>
          <a class="button primary" href="${watchURL(episode)}" target="_blank" rel="noopener">去 B 站看原视频</a>
        </div>`,
      mount: root => mountBack(root, app, '#/library'),
    };
  }

  let current = stepIndex(episode, stepText);
  return {
    html: html`${preconnect}<div class="lesson folded">
      <button class="lesson-back" data-action="back">‹ 返回</button>
      <div class="stage"><div class="stage-video" data-video><div class="stage-player"></div><div class="stage-cover"></div></div></div>
      <div class="lesson-sheet">
        <button class="grabber" aria-label="动作要点" aria-expanded="false"></button>
        <div class="steps" data-steps style="--count: ${steps.length}; --at: ${current}">
          ${steps.map((step, i) => html`<button data-step="${i}" aria-label="第 ${i + 1} 个动作，${step.nameZh}"></button>`)}
        </div>
        <div class="pager" data-pager>${steps.map(card)}</div>
      </div>
    </div>`,
    mount(root) {
      mountBack(root, app, '#/library');
      const pager = root.querySelector('[data-pager]');
      const video = root.querySelector('[data-video]');
      const [player, cover] = video.children;
      const bar = root.querySelector('[data-steps]');
      const buttons = [...bar.children];
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
      /** iPhone 上要直接点到播放器才能出声，所以提前在封面底下加载好 */
      const tapToPlay = waitsForTap(navigator.userAgent);
      /** 点过播放之后，翻到哪个动作就接着放哪个 */
      let watching = false;
      let settling = null;
      /** 第几个动作 → 它的播放器。iPhone 上除了当前这个，还提前放好下一个，压在底下 */
      const clips = new Map();
      const poster = posterSet(episode);

      const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-current', i === current ? 'step' : 'false'));
      const goTo = i => {
        if (i < 0 || i >= steps.length) return;
        pager.scrollTo({ left: i * pager.clientWidth, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      };

      /** 拿走播放器，只留第 keep 个 */
      const drop = keep => {
        for (const [i, clip] of clips) {
          if (i === keep) continue;
          clip.stop();
          clip.box.remove();
          clips.delete(i);
        }
      };
      /** 盖上封面，上面叠 content。state 决定封面怎么显示、点到哪里，见 app.css */
      const showCover = (state, content) => {
        video.querySelector('.asking')?.remove();
        cover.innerHTML = String(html`<div class="poster-frame"></div>${content}`);
        cover.firstChild.append(poster(current));
        cover.dataset.state = state;
      };
      /** 换到这个动作。提前加载好的直接能点；停稳后会马上开始加载的，先转圈，不闪一下播放键 */
      const showPlay = () => {
        drop(current);
        const waiting = navigator.onLine && (tapToPlay || watching) ? 'loading' : 'idle';
        showCover(clips.get(current)?.state ?? waiting, playButton(steps[current]));
      };
      const finished = (extraClass = '') => html`<div class="stage-end ${extraClass}" role="status">
        ${current + 1 < steps.length ? html`<button class="primary" data-action="next">下一个动作</button>` : ''}
        <button data-action="play">重播</button>
      </div>`;
      const offline = html`<div class="stage-end" role="status">
        <p>没有网络</p>
        <button class="primary" data-action="play">重试</button>
      </div>`;
      /** 放进第 i 个动作的播放器，已经有了就不动 */
      const addClip = i => {
        if (clips.has(i) || !steps[i]) return;
        const clip = { box: document.createElement('div'), state: 'loading' };
        clip.box.className = 'clip';
        // 当前的放最上面，手指才点得到它；重播时下一个动作的已经在里面了
        if (i === current) player.append(clip.box);
        else player.prepend(clip.box);
        clips.set(i, clip);
        clip.stop = playClip(clip.box, {
          episode,
          step: steps[i],
          tapToPlay,
          onChange(state) {
            clip.state = state;
            if (i === current) showClip(state);
          },
        });
      };
      const showClip = state => {
        if (state === 'asking') return void video.insertAdjacentHTML('beforeend', String(finished('asking')));
        if (state === 'ended' || state === 'left') {
          drop();
          return showCover(...(state === 'ended' ? ['ended', finished()] : ['idle', playButton(steps[current])]));
        }
        cover.dataset.state = state;
        if (!['ready', 'playing'].includes(state)) return;
        steps.forEach((_, i) => poster(i));
        if (tapToPlay) addClip(current + 1);
      };
      /** 加载这个动作的播放器，封面等画面好了再淡出 */
      const load = () => {
        addClip(current);
        showClip(clips.get(current).state);
      };
      const play = () => {
        watching = true;
        drop(current + 1);
        if (!navigator.onLine) return showCover('ended', offline);
        showCover('loading', playButton(steps[current]));
        load();
      };
      video.addEventListener('click', event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'play' && !['loading', 'starting'].includes(cover.dataset.state)) play();
        if (action === 'next') goTo(current + 1);
        // 点偏了，落在播放器外面那圈：播放键跳一下，告诉人往哪点
        if (event.target === cover && !reducedMotion.matches) cover.querySelector('svg').animate({ scale: [1, 1.15, 1] }, 250);
      });

      showPlay();
      if (tapToPlay && navigator.onLine) load();
      mark();
      pager.scrollLeft = current * pager.clientWidth;
      // 顶上的指示条跟着手指走；翻过一半就算到了新的一张
      let changed = false;
      pager.addEventListener('scroll', () => {
        const at = pager.scrollLeft / pager.clientWidth;
        bar.style.setProperty('--at', Math.min(Math.max(at, 0), steps.length - 1));
        const next = stepIndex(episode, Math.round(at) + 1);
        if (next !== current) {
          current = next;
          changed = true;
          mark();
          showPlay();
          app.replaceHash(`#/guide/${episode.number}/${current + 1}`);
        }
        // 停稳了再放：从第 1 个跳到第 5 个时，中间经过的不用加载
        clearTimeout(settling);
        settling = setTimeout(() => {
          if (changed && navigator.onLine && (tapToPlay || watching)) load();
          changed = false;
        }, 160);
      }, { passive: true });
      for (const button of buttons) button.addEventListener('click', () => goTo(Number(button.dataset.step)));

      // 在封面上左右滑也能翻。视频放起来以后不行，播放器会收走手指的动作
      const closeDrawer = mountDrawer(root.querySelector('.lesson'), by => goTo(current + by));

      // 转屏后每张的宽度变了，停在原来那一张。只看宽度：浏览器地址栏收起时高度也会变，那时不能打断滑动
      let width = pager.clientWidth;
      const resized = new ResizeObserver(() => {
        if (pager.clientWidth === width) return;
        width = pager.clientWidth;
        pager.scrollLeft = current * width;
      });
      resized.observe(pager);
      return () => {
        closeDrawer();
        resized.disconnect();
        clearTimeout(settling);
        drop();
      };
    },
  };
}

/**
 * 每个动作的封面。拼图加载好就把用到它的几格都剪下来放着，翻到哪个都能马上显示，不会先黑一下。
 * 返回 poster(i)：第 i 个动作的封面，还没有的话这时开始加载。
 */
function posterSet(episode) {
  const tiles = episode.steps.map(step => ({ ...posterTile(episode, step), canvas: document.createElement('canvas') }));
  const sheets = new Set();
  const draw = async (src, crop) => {
    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.src = src;
    await image.decode();
    if (crop) noteSheetTime(performance.getEntriesByName(image.src)[0]?.duration ?? 0);
    return ({ canvas, ...tile }) => {
      const { x, y, width, height } = crop ? tile : { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
    };
  };
  for (const { canvas } of tiles) canvas.className = 'poster';
  return i => {
    const { src, canvas } = tiles[i];
    if (!sheets.has(src)) {
      sheets.add(src);
      const mine = tiles.filter(tile => tile.src === src);
      // 拼图加载不了就换成这一集的封面，还不行就只留底色，下次翻到再试
      draw(src, true)
        .catch(() => (sheets.delete(src), draw(thumbnailURL(episode), false)))
        .then(paint => mine.forEach(paint), () => {});
    }
    return canvas;
  };
}

function playButton(step) {
  const length = F.duration(step.end - step.start);
  return html`<button class="stage-play" data-action="play" aria-label="看${step.nameZh}的讲解，时长 ${length}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z"/></svg>
    <span class="stage-wait"></span>
    <span class="video-duration">${length}</span>
  </button>`;
}

function card(step) {
  return html`<section class="page" aria-label="${step.nameZh}">
    <h1 class="title">${step.nameZh}</h1>
    <p class="meta num"><span>${step.setsZh}</span><span>${step.repsZh}</span></p>
    <ol class="tips">${step.tipsZh.map(tip => html`<li>${tip}</li>`)}</ol>
  </section>`;
}
