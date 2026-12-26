import { html } from '../dom.js';
import * as F from '../format.js';
import { CHEVRON, confirmSheet, templateName } from './common.js';
import { cardioName, isCardio } from '../cardio.js';

export function historyView(app) {
  const { catalog, store } = app;
  const list = store.visibleWorkouts().sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return {
    html: html`
      <header class="page-header">
        <h1 class="large-title">记录</h1>
        <a href="#/settings">设置</a>
      </header>
      ${list.length
        ? html`<ul class="list">${list.map(w => html`<li><a class="row" href="#/history/${w.id}">
            ${dayBadge(w.date)}
            <div class="row-text">
              <strong>${title(catalog, w)}</strong>
              <span>${F.weekday(w.date)}</span>
            </div>
            ${isCardio(w)
              ? html`<div class="row-end num"><b>${F.minutes(w.durationSeconds)}<small>分钟</small></b><span>${cardioNote(w.cardio)}</span></div>`
              : html`<div class="row-end num"><b>${w.sets.length}<small>组</small></b><span>${F.duration(w.durationSeconds)}</span></div>`}
            ${CHEVRON}
          </a></li>`)}</ul>`
        : html`<div class="empty"><strong>还没有训练记录</strong><p>完成一次训练后会出现在这里</p><a class="button primary" href="#/today">查看今天的训练</a></div>`}`,
  };
}

export function workoutDetailView(app, id) {
  const { catalog, store } = app;
  const workout = store.visibleWorkouts().find(w => w.id === id);
  if (!workout) return { html: html`<p class="empty">找不到这次训练</p>` };

  return {
    html: html`
      <nav class="navbar"><a class="back" href="#/history">‹ 记录</a></nav>
      <header class="detail-head">
        <h1 class="large-title">${title(catalog, workout)}</h1>
        <p class="meta num"><span>${F.dateLong(workout.date)}</span>${isCardio(workout) ? '' : html`<span>用时 ${F.duration(workout.durationSeconds)}</span>`}</p>
      </header>
      ${isCardio(workout) ? cardioDetail(workout) : strengthDetail(catalog, workout)}
      <button class="button destructive" data-action="delete">删除这次训练</button>`,
    mount(root) {
      root.querySelector('[data-action=delete]').addEventListener('click', async () => {
        if (!await confirmSheet({ title: '删除这次训练？', message: '删除后无法恢复。', confirmLabel: '删除', danger: true })) return;
        store.markDeleted(id);
        app.sync();
        app.navigate('#/history');
      });
    },
  };
}

const title = (catalog, w) => (isCardio(w) ? cardioName(w.cardio?.type) : templateName(catalog, w.templateId));

/** 列表右下角：有距离显示距离，否则显示卡路里 */
function cardioNote(cardio = {}) {
  if (cardio.distanceMi) return `${F.number(cardio.distanceMi)} 英里`;
  if (cardio.calories) return `${F.number(cardio.calories)} 千卡`;
  return '';
}

/** 没填的距离、卡路里不显示 */
function cardioDetail(workout) {
  const { distanceMi, calories } = workout.cardio ?? {};
  const pairs = [
    ['时长', `${F.minutes(workout.durationSeconds)} 分钟`],
    distanceMi && ['距离', `${F.number(distanceMi)} 英里`],
    calories && ['卡路里', `${F.number(calories)} 千卡`],
  ].filter(Boolean);
  return html`<ul class="group">${pairs.map(([label, text]) => html`<li class="pair"><span>${label}</span><span class="num">${text}</span></li>`)}</ul>`;
}

function strengthDetail(catalog, workout) {
  return html`${F.groupSets(workout.sets).map(group => {
        const exercise = catalog.exercise(group.exerciseId);
        return html`
          <h3 class="section-header">${exercise?.nameZh ?? group.exerciseId}</h3>
          <ul class="group">${group.sets.map(set => html`<li class="pair"><span>第 ${set.setIndex + 1} 组</span><span class="num">${F.setText(set, exercise)}</span></li>`)}</ul>`;
      })}`;
}

const MONTH = new Intl.DateTimeFormat('zh-CN', { month: 'short' });

/** 历史列表左边的日期块：大号日子，下面月份 */
function dayBadge(iso) {
  const d = new Date(iso);
  return html`<span class="day num"><b>${d.getDate()}</b><span>${MONTH.format(d)}</span></span>`;
}
