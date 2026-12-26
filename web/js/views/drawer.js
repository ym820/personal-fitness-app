import { landing, rubberBand, springAt } from '../guide.js';

/** 手指挪了这么多才算拖动，少于这个算点一下 */
const SLOP = 4;
/** 左右滑过这么多才换动作 */
const FLICK = 40;
/** 只看松手前这么久的移动来算速度 */
const TRAIL_MS = 80;

/**
 * 教学页下面的抽屉：一开始收着，视频是大的；往上拉弹出要点，往下拖再收起来。整张卡片和封面都能拖，拖动条也能点。
 *
 * at 是收起了多少，0 是要点全露出来，1 是只剩动作名和组数。拖动和松手后的滑动只改 transform，
 * 停稳了才加上 folded 类换成真正的尺寸，播放器只重排一次。
 * 在封面上左右滑时调 onFlick(1 或 -1)。返回清理函数。
 */
export function mountDrawer(lesson, onFlick) {
  const sheet = lesson.querySelector('.lesson-sheet');
  const grabber = lesson.querySelector('.grabber');
  const stage = lesson.querySelector('.stage');
  const video = lesson.querySelector('.stage-video');
  const pager = lesson.querySelector('.pager');
  const pages = [...pager.children];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /** 收起、弹出之间差多高；横屏不能收，是 0 */
  let drop = 0;
  /** 视频在两种状态下的位置，[弹出, 收起] */
  let frames = [];
  let at = 1;
  let goal = 1;
  let folded = true;
  let animation = null;
  let gesture = null;
  let dragged = false;
  let stale = false;

  const measure = () => {
    if (gesture || animation) {
      stale = true;
      return;
    }
    stale = false;
    for (const page of pages) page.classList.toggle('long', page.scrollHeight > page.clientHeight + 1);
    // 组数那一行有的卡片会折成两行，按最高的留
    const head = Math.max(...pages.map(page =>
      page.querySelector('.meta').getBoundingClientRect().bottom - page.getBoundingClientRect().top + page.scrollTop));
    drop = grabber.offsetHeight ? Math.max(0, pager.clientHeight - head - 14) : 0;
    lesson.style.setProperty('--drop', `${drop}px`);
    frames = [false, true].map(state => {
      lesson.classList.toggle('folded', state);
      return video.getBoundingClientRect();
    });
    lesson.classList.toggle('folded', folded);
  };

  const render = () => {
    const folding = Math.min(Math.max(at, 0), 1);
    const mix = read => read(frames[0]) + (read(frames[1]) - read(frames[0])) * folding;
    const middle = frame => frame.top + frame.height / 2;
    const rest = frames[Number(folded)];
    lesson.classList.add('moving');
    lesson.style.setProperty('--shown', 1 - folding);
    sheet.style.transform = `translateY(${at * drop}px)`;
    video.style.transform = `translateY(${mix(middle) - middle(rest)}px) scale(${mix(frame => frame.width) / rest.width})`;
  };

  const settle = () => {
    animation = null;
    at = goal;
    folded = goal === 1;
    lesson.classList.toggle('folded', folded);
    lesson.classList.remove('moving');
    lesson.style.removeProperty('--shown');
    sheet.style.transform = '';
    video.style.transform = '';
    if (folded) for (const page of pages) page.scrollTop = 0;
    if (stale) measure();
  };

  /** 从现在的位置、带着松手时的速度滑到 target，中途随时可以再抓住 */
  const glide = (target, speed = 0) => {
    cancelAnimationFrame(animation);
    goal = target;
    grabber.setAttribute('aria-expanded', String(target === 0));
    if (reducedMotion.matches) return settle();
    const from = at - target;
    const start = performance.now();
    const step = now => {
      const offset = springAt(from, speed, Math.max(0, now - start));
      at = target + offset;
      if (now - start > 100 && Math.abs(offset) * drop < 0.5) return settle();
      render();
      animation = requestAnimationFrame(step);
    };
    animation = requestAnimationFrame(step);
  };

  /** 要点太长、卡片里自己能滚时，只有滚到顶再往下拉才算拖抽屉 */
  const canPull = y => {
    if (!drop) return false;
    const { page } = gesture;
    return !page?.classList.contains('long') || at > 0 || (y > 0 && page.scrollTop <= 0);
  };

  const onDown = event => {
    if (!event.isPrimary || event.button) return;
    dragged = false;
    gesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY, kind: null, trail: [],
      page: event.target.closest('.page'), onStage: stage.contains(event.target), caught: animation !== null,
    };
    cancelAnimationFrame(animation);
    animation = null;
  };

  const onMove = event => {
    if (event.pointerId !== gesture?.id) return;
    const x = event.clientX - gesture.x;
    const y = event.clientY - gesture.y;
    if (!gesture.kind) {
      if (Math.hypot(x, y) < SLOP) return;
      gesture.kind = Math.abs(x) >= Math.abs(y) ? 'across' : canPull(y) ? 'pull' : 'scroll';
      if (gesture.kind !== 'pull') return;
      gesture.from = at;
      lesson.setPointerCapture(event.pointerId);
      getSelection().removeAllRanges();
    }
    if (gesture.kind !== 'pull') return;
    at = rubberBand(gesture.from + y / drop);
    gesture.trail.push({ at, time: event.timeStamp });
    render();
  };

  const onUp = event => {
    if (event.pointerId !== gesture?.id) return;
    const { kind, trail, caught, onStage, x } = gesture;
    gesture = null;
    dragged = kind !== null;
    if (kind === 'pull') {
      const recent = trail.filter(point => event.timeStamp - point.time <= TRAIL_MS);
      const [first, last] = [recent[0], recent.at(-1)];
      const speed = recent.length > 1 && last.time > first.time ? (last.at - first.at) / (last.time - first.time) : 0;
      glide(landing(at, speed), speed);
    } else if (caught) {
      glide(goal);
    } else if (stale) {
      measure();
    }
    const across = event.clientX - x;
    if (kind === 'across' && onStage && event.type === 'pointerup' && Math.abs(across) > FLICK) onFlick(-Math.sign(across));
  };

  lesson.addEventListener('pointerdown', onDown);
  lesson.addEventListener('pointermove', onMove);
  lesson.addEventListener('pointerup', onUp);
  lesson.addEventListener('pointercancel', onUp);
  // 卡片自己能滚时，浏览器会抢着滚；已经算拖抽屉了就不让它滚
  lesson.addEventListener('touchmove', event => {
    if (gesture?.kind === 'pull' && event.cancelable) event.preventDefault();
  }, { passive: false });
  // 鼠标拖完松手还会补一个点击，不能算点了播放（detail 是 0 的是键盘触发的，不拦）
  lesson.addEventListener('click', event => {
    if (!dragged || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  grabber.addEventListener('click', () => glide(goal === 0 ? 1 : 0));
  // 收起后点露出来的动作名，也能弹出来
  pager.addEventListener('click', () => { if (drop && goal === 1) glide(0); });

  measure();
  const resized = new ResizeObserver(measure);
  resized.observe(lesson);
  resized.observe(pager);
  return () => {
    resized.disconnect();
    cancelAnimationFrame(animation);
  };
}
