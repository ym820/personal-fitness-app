import { html } from '../dom.js';
import { isWeighted } from '../catalog.js';
import { estimatedDurationSeconds, nextWorkout } from '../plan.js';
import * as F from '../format.js';
import { CHEVRON, templateName, thumb } from './common.js';
import { startSession } from './workout.js';
import { isCardio } from '../cardio.js';

export function todayView(app) {
  const { catalog, store } = app;
  const done = store.visibleWorkouts();
  const workout = nextWorkout(catalog, done);
  const last = done.filter(w => !isCardio(w)).reduce((a, w) => (!a || Date.parse(w.date) > Date.parse(a.date) ? w : a), null);
  const rest = catalog.plan.restSeconds;

  return {
    html: html`
      <header class="hero">
        <h1>${templateName(catalog, workout.templateId)}</h1>
        <p class="meta"><span>${F.approxMinutes(estimatedDurationSeconds(workout, rest))}</span>${last ? html`<span>上次训练 ${F.dateShort(last.date)}</span>` : ''}</p>
      </header>
      <ul class="list">${workout.exercises.map(t => row(catalog.exercise(t.exerciseId), t))}</ul>
      <div class="bottom-action">
        <button class="button primary" data-action="start">${store.loadSession() ? '继续训练' : '开始训练'}</button>
        <a class="link cardio-link" href="#/cardio">记录有氧</a>
      </div>`,
    mount(root) {
      root.querySelector('[data-action=start]').addEventListener('click', () => {
        if (!store.loadSession()) store.saveSession(startSession(workout, rest));
        app.navigate('#/workout');
      });
    },
  };
}

function row(exercise, t) {
  return html`<li><a class="row" href="#/exercise/${exercise.id}">
    ${thumb(exercise)}
    <div class="row-text">
      <strong>${exercise.nameZh}</strong>
      <span class="num">${t.sets} × ${F.target(t.targetMin, t.targetMax, exercise.unit)}</span>
    </div>
    ${weight(exercise, t)}
    ${CHEVRON}
  </a></li>`;
}

function weight(exercise, t) {
  if (!isWeighted(exercise)) return '';
  if (t.weightLb === null) return html`<div class="row-end"><span>第一次做</span></div>`;
  return html`<div class="row-end num">
    <b>${F.number(t.weightLb)}<small>lb</small></b>
    ${t.suggestIncrease ? html`<span class="accent">加了 ${F.number(exercise.increment)}</span>` : ''}
  </div>`;
}
