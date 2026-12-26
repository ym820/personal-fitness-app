import { html } from '../dom.js';
import { isWeighted } from '../catalog.js';
import { WorkoutFlow } from '../flow.js';
import * as F from '../format.js';
import { confirmSheet, fitLength, mountSteppers, stepper, thumb } from './common.js';
import { elapsedSeconds, isPaused, pauseSession, resumeSession } from '../session.js';

/** 新的进行中训练。id 在开始时就定下，结束时用它存记录，重复结束也只有一条 */
export function startSession(workout, restSeconds) {
  return {
    id: crypto.randomUUID(),
    flow: new WorkoutFlow(workout, restSeconds).toJSON(),
    startedAt: new Date().toISOString(),
    restEndsAt: null,
    draft: null,
    pausedAt: null,
    pausedSeconds: 0,
  };
}

export function workoutView(app) {
  const session = app.store.loadSession();
  if (!session) {
    queueMicrotask(() => app.navigate('#/today'));
    return { html: '' };
  }
  const flow = WorkoutFlow.fromJSON(session.flow);
  if (flow.phase.type === 'finished') {
    // 上次「结束」存完记录后页面被关了，这里补完
    queueMicrotask(() => finish(app, session, flow));
    return { html: '' };
  }
  return flow.phase.type === 'resting' ? restScreen(app, session, flow) : setScreen(app, session, flow);
}

const PAUSE_ICON = html`<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1"/><rect x="9.5" y="2" width="3.5" height="12" rx="1"/></svg>`;

/** 顶部：结束、暂停和已练时长、第几组；下面每个动作一段进度条 */
function header(session, flow) {
  const doneOf = id => flow.completedSets.filter(s => s.exerciseId === id).length;
  return html`
    <header class="workout-header">
      <button class="end" data-action="end">结束</button>
      <button class="clock num" data-action="pause" aria-label="暂停">${PAUSE_ICON}<b data-elapsed>${F.duration(elapsedSeconds(session))}</b></button>
      <span class="count num">${Math.min(flow.completedSets.length + 1, flow.totalSets)} / ${flow.totalSets}</span>
    </header>
    <div class="segments" aria-hidden="true">${flow.workout.exercises.map(e =>
      html`<i style="--p: ${e.sets ? Math.round((doneOf(e.exerciseId) / e.sets) * 100) : 100}%"></i>`)}</div>`;
}

/** 器械被占时换到别的没做完的动作：底部弹出列表，点哪个就换到哪个 */
function switchSheet(app, flow) {
  if (flow.switchable().length === 0) return '';
  const current = flow.position.exerciseIndex;
  return html`
    <dialog class="sheet" data-switch-sheet>
      <h2>换动作</h2>
      <ul class="list">${flow.workout.exercises.map((target, i) => {
        if (i === current) return '';
        const exercise = app.catalog.exercise(target.exerciseId);
        const left = target.sets - flow.doneSets(i);
        return html`<li><button class="row" data-switch-to="${i}" ${left > 0 ? '' : 'disabled'}>
          ${thumb(exercise)}
          <div class="row-text"><strong>${exercise.nameZh}</strong><span>${exercise.nameEn}</span></div>
          <div class="row-end num"><span>${left > 0 ? `还剩 ${left} 组` : '已完成'}</span></div>
        </button></li>`;
      })}</ul>
      <button class="button" data-action="close-sheet">取消</button>
    </dialog>`;
}

function mountSwitch(root, app, session, flow, extra = () => ({})) {
  const sheet = root.querySelector('[data-switch-sheet]');
  if (!sheet) return;
  root.querySelector('[data-action=switch]').addEventListener('click', () => sheet.showModal());
  sheet.querySelector('[data-action=close-sheet]').addEventListener('click', () => sheet.close());
  // 点遮罩关闭
  sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close(); });
  for (const button of sheet.querySelectorAll('[data-switch-to]')) {
    button.addEventListener('click', () => {
      flow.switchTo(Number(button.dataset.switchTo));
      app.store.saveSession({ ...session, ...extra(), flow: flow.toJSON(), draft: null });
      sheet.close();
      app.refresh();
    });
  }
}

/**
 * 暂停时盖住整个训练页：已练时长停住，休息倒计时也停住，只能继续或结束。
 * 点结束时在原处换成确认的文字和按钮，不在弹层上再开一个弹层
 */
function pauseScreen(session, flow) {
  if (!isPaused(session)) return '';
  const prompt = endPrompt(flow);
  return html`
    <dialog class="paused" data-paused>
      <h2 data-paused-title>已暂停</h2>
      <p class="countdown">${F.duration(elapsedSeconds(session))}</p>
      <p class="num" data-paused-note>已完成 ${flow.completedSets.length} / ${flow.totalSets} 组</p>
      <div class="stack" data-paused-actions>
        <button class="button primary" data-action="resume">继续训练</button>
        <button class="button" data-action="ask-end">结束训练</button>
      </div>
      <div class="stack" data-paused-confirm hidden>
        <button class="button ${prompt.danger ? 'danger' : 'primary'}" data-action="end-paused">${prompt.confirmLabel}</button>
        <button class="button" data-action="resume">${prompt.cancelLabel}</button>
      </div>
    </dialog>`;
}

/** 两个页面共用的：结束、暂停 / 继续、每秒刷新已练时长、屏幕常亮（暂停时不常亮） */
function mountChrome(root, app, session, flow) {
  root.querySelector('[data-action=end]').addEventListener('click', () => endWorkout(app, session, flow));
  root.querySelector('[data-action=pause]').addEventListener('click', () => {
    app.store.saveSession(pauseSession(app.store.loadSession()));
    app.refresh();
  });
  const overlay = root.querySelector('[data-paused]');
  if (overlay) {
    overlay.addEventListener('cancel', event => event.preventDefault());
    for (const button of overlay.querySelectorAll('[data-action=resume]')) {
      button.addEventListener('click', () => {
        app.store.saveSession(resumeSession(app.store.loadSession()));
        app.refresh();
      });
    }
    overlay.querySelector('[data-action=ask-end]').addEventListener('click', () => {
      const prompt = endPrompt(flow);
      overlay.querySelector('[data-paused-title]').textContent = prompt.title;
      overlay.querySelector('[data-paused-note]').textContent = prompt.message;
      overlay.querySelector('[data-paused-actions]').hidden = true;
      overlay.querySelector('[data-paused-confirm]').hidden = false;
    });
    overlay.querySelector('[data-action=end-paused]').addEventListener('click', () => endNow(app, session, flow));
    overlay.showModal();
    return () => {};
  }
  const label = root.querySelector('[data-elapsed]');
  const timer = setInterval(() => { label.textContent = F.duration(elapsedSeconds(session)); }, 1000);
  const release = keepAwake();
  return () => {
    clearInterval(timer);
    release();
  };
}

function setScreen(app, session, flow) {
  const { catalog, store } = app;
  const target = flow.current;
  const exercise = catalog.exercise(target.exerciseId);
  const position = flow.position;
  const weighted = isWeighted(exercise);
  const defaultWeight = flow.defaultWeight();
  const draft = session.draft ?? {};
  const valueText = draft.value ?? String(flow.defaultValue());
  const weightText = draft.weight ?? (defaultWeight === null ? '' : F.inputNumber(defaultWeight));

  return {
    html: html`
      ${header(session, flow)}
      <section class="set-head">
        <div>
          <h1>${exercise.nameZh}</h1>
          <p>${exercise.nameEn}</p>
          <a class="link" href="#/exercise/${exercise.id}">看示范</a>
        </div>
        ${thumb(exercise, 'large')}
      </section>
      <p class="set-meta num"><b>第 ${position.setIndex + 1} 组，共 ${target.sets} 组</b><span class="secondary">目标 ${F.target(target.targetMin, target.targetMax, exercise.unit)}</span>${flow.switchable().length
        ? html`<button class="link switch" data-action="switch">换动作</button>` : ''}</p>
      ${stepper('value', exercise.unit === 'seconds' ? '秒数' : '次数', '', valueText, exercise.unit === 'seconds' ? 5 : 1, F.unitZh(exercise.unit), 'numeric')}
      ${weighted
        ? stepper('weight', '重量', defaultWeight === null
          ? html`<span class="accent">第一次做，先填一个重量</span>`
          : '', weightText, exercise.increment, 'lb', 'decimal')
        : ''}
      <div class="bottom-action"><button class="button primary" data-action="done">完成这组</button></div>
      ${switchSheet(app, flow)}
      ${pauseScreen(session, flow)}`,
    mount(root) {
      const input = name => root.querySelector(`input[name=${name}]`);
      const done = root.querySelector('[data-action=done]');
      const read = () => ({
        value: F.parseCount(input('value').value),
        weight: weighted ? F.parseWeight(input('weight').value) : 0,
      });
      const refreshButton = () => {
        const d = read();
        done.disabled = d.value === null || d.weight === null;
      };
      const saveDraft = () => {
        for (const field of root.querySelectorAll('.dial input')) field.style.setProperty('--len', fitLength(field.value));
        refreshButton();
        store.saveSession({ ...session, draft: { value: input('value').value, weight: input('weight')?.value } });
      };

      mountSteppers(root, saveDraft);
      refreshButton();

      done.addEventListener('click', () => {
        const d = read();
        if (d.value === null || d.weight === null) return;
        flow.completeSet(d.value, d.weight);
        const restEndsAt = flow.phase.type === 'resting' ? Date.now() + flow.restSeconds * 1000 : null;
        store.saveSession({ ...session, flow: flow.toJSON(), draft: null, restEndsAt });
        app.refresh();
      });
      mountSwitch(root, app, session, flow);
      return mountChrome(root, app, session, flow);
    },
  };
}

/** 休息圆环的周长，半径 132、画布 290 */
const RING = 2 * Math.PI * 132;

/** 暂停时按暂停那一刻算，倒计时停住 */
const secondsLeft = (endsAt, session) => Math.max(0, Math.ceil((endsAt - (session.pausedAt ?? Date.now())) / 1000));

function restScreen(app, session, flow) {
  const { catalog, store } = app;
  const target = flow.current;
  const next = catalog.exercise(target.exerciseId);
  const nextWeight = isWeighted(next) ? flow.defaultWeight() : null;
  let endsAt = session.restEndsAt ?? Date.now();
  // 圆环按剩余时间占比画；+30 秒后超过原定休息时间，就按加长后的总时长算
  const fraction = left => left / Math.max(flow.restSeconds, left, 1);

  return {
    html: html`
      ${header(session, flow)}
      <section class="rest">
        <div class="ring">
          <svg viewBox="0 0 290 290" aria-hidden="true">
            <circle class="track" cx="145" cy="145" r="132"/>
            <circle class="bar" cx="145" cy="145" r="132" stroke-dasharray="${RING}" stroke-dashoffset="${RING * (1 - fraction(secondsLeft(endsAt, session)))}" data-ring/>
          </svg>
          <div class="ring-text">
            <p class="countdown" data-countdown>${F.duration(secondsLeft(endsAt, session))}</p>
            <span>休息</span>
          </div>
        </div>
        <div class="next">
          ${thumb(next)}
          <div class="row-text"><strong>${next.nameZh}</strong><span class="num">接下来第 ${flow.position.setIndex + 1} 组</span></div>
          <div class="row-end num">
            ${nextWeight !== null ? html`<b>${F.number(nextWeight)}<small>lb</small></b>` : ''}
            <span>${F.target(target.targetMin, target.targetMax, next.unit)}</span>
          </div>
        </div>
        ${flow.switchable().length ? html`<button class="link switch" data-action="switch">换动作</button>` : ''}
      </section>
      <div class="bottom-action row-buttons">
        <button class="button" data-action="add">+30 秒</button>
        <button class="button primary" data-action="skip">跳过休息</button>
      </div>
      ${switchSheet(app, flow)}
      ${pauseScreen(session, flow)}`,
    mount(root) {
      const label = root.querySelector('[data-countdown]');
      const ring = root.querySelector('[data-ring]');
      const finishRest = () => {
        flow.finishRest();
        store.saveSession({ ...session, flow: flow.toJSON(), restEndsAt: null, draft: null });
        app.refresh();
      };
      // 按实际时间算，锁屏回来也是对的
      const tick = () => {
        const left = secondsLeft(endsAt, session);
        label.textContent = F.duration(left);
        ring.style.strokeDashoffset = RING * (1 - fraction(left));
        if (left === 0) finishRest();
      };
      const timer = isPaused(session) ? null : setInterval(tick, 250);
      root.querySelector('[data-action=add]').addEventListener('click', () => {
        endsAt += 30_000;
        store.saveSession({ ...session, restEndsAt: endsAt });
        tick();
      });
      root.querySelector('[data-action=skip]').addEventListener('click', finishRest);
      // 休息倒计时照常走，只换休息完要做的动作
      mountSwitch(root, app, session, flow, () => ({ restEndsAt: endsAt }));
      const stopChrome = mountChrome(root, app, session, flow);
      return () => {
        clearInterval(timer);
        stopChrome();
      };
    },
  };
}

function endPrompt(flow) {
  const done = flow.completedSets.length;
  return done
    ? { title: '结束训练？', message: `已完成 ${done} / ${flow.totalSets} 组，会保存到记录里。`, confirmLabel: '结束并保存', cancelLabel: '继续训练' }
    : { title: '结束训练？', message: '还没有完成任何一组，不会保存记录。', confirmLabel: '结束', cancelLabel: '继续训练', danger: true };
}

async function endWorkout(app, session, flow) {
  if (await confirmSheet(endPrompt(flow))) endNow(app, session, flow);
}

function endNow(app, session, flow) {
  flow.endEarly();
  finish(app, session, flow);
}

/** 先存记录再清掉进行中的训练：中间被关掉，下次打开会再走一遍这里，按 id 去重不会重复 */
function finish(app, session, flow) {
  const { store } = app;
  if (flow.completedSets.length === 0) {
    store.clearSession();
    app.navigate('#/today');
    return;
  }
  store.addWorkout({
    id: session.id,
    date: session.startedAt,
    durationSeconds: Math.round(elapsedSeconds(session)),
    templateId: flow.workout.templateId,
    sets: flow.completedSets,
    deleted: false,
  });
  store.clearSession();
  app.sync();
  app.navigate(`#/done/${session.id}`);
}

/** 训练时保持屏幕常亮。不支持或被拒绝时照常用，只是可能自动锁屏 */
function keepAwake() {
  let lock = null;
  let released = false;
  const request = async () => {
    try {
      const next = await navigator.wakeLock?.request('screen');
      if (released) next?.release();
      else lock = next ?? null;
    } catch {
      // 不支持或没有权限
    }
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible' && !released) request();
  };
  request();
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    released = true;
    document.removeEventListener('visibilitychange', onVisible);
    lock?.release().catch(() => {});
  };
}

export function doneView(app, id) {
  const { store } = app;
  const workout = store.visibleWorkouts().find(w => w.id === id);
  if (!workout) return { html: html`<p class="empty">找不到这次训练</p>` };
  const { token } = store.loadSettings();
  const status = store.loadSyncStatus();
  const syncText = !token
    ? html`记录只保存在这台手机上。<a href="#/settings">开启 GitHub 同步</a>`
    : app.syncing
      ? '正在同步到 GitHub…'
      : status.error
        ? `同步失败：${status.error}`
        : '已同步到 GitHub。';

  return {
    html: html`
      <section class="done">
        <h1>训练完成</h1>
        <p class="meta num"><span>${workout.sets.length} 组</span><span>用时 ${F.duration(workout.durationSeconds)}</span></p>
        <p class="section-footer">${syncText}</p>
        <a class="button primary" href="#/today">回到今天</a>
      </section>`,
  };
}
