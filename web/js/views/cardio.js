import { html } from '../dom.js';
import { CARDIO_TYPES, lastCardio, makeCardioWorkout } from '../cardio.js';
import * as F from '../format.js';
import { mountSteppers, stepper } from './common.js';

/** 记一次有氧：选类型，填时长，距离和卡路里可选。练完再记，保存时间按现在往前推时长 */
export function cardioView(app) {
  const { store } = app;
  const last = lastCardio(store.visibleWorkouts());
  const type = last?.cardio?.type ?? CARDIO_TYPES[0].id;
  const minutes = last ? Math.round(last.durationSeconds / 60) : 30;

  return {
    html: html`
      <nav class="navbar"><a class="back" href="#/today">‹ 今天</a></nav>
      <p class="eyebrow">${F.dateShort(new Date().toISOString())}</p>
      <h1 class="large-title">有氧</h1>
      <div class="chips" role="radiogroup" aria-label="类型">
        ${CARDIO_TYPES.map(t => html`<label class="chip">
          <input type="radio" name="type" value="${t.id}" ${t.id === type ? 'checked' : ''}><span>${t.nameZh}</span>
        </label>`)}
      </div>
      ${stepper('minutes', '时长', '', String(minutes), 5, '分钟', 'numeric')}
      ${stepper('distance', '距离', '可不填', '', 0.5, '英里', 'decimal')}
      ${stepper('calories', '卡路里', '可不填，看器械或手表', '', 10, '千卡', 'numeric')}
      <p class="section-footer">做完有氧再记。有氧不影响力量训练的 A / B 顺序。</p>
      <div class="bottom-action">
        <button class="button primary" data-action="save">保存</button>
      </div>`,
    mount(root) {
      const save = root.querySelector('[data-action=save]');
      const field = name => root.querySelector(`input[name=${name}]`);
      /** 时长必须是大于 0 的整数；距离、卡路里留空或 0 都算没填，填了不是数字就不能保存 */
      const read = () => {
        const optional = (name, parse) => {
          const text = field(name).value.trim();
          if (text === '') return { ok: true, value: null };
          const value = parse(text);
          return { ok: value !== null, value: value || null };
        };
        const minutes = F.parseCount(field('minutes').value);
        const distance = optional('distance', F.parseWeight);
        const calories = optional('calories', F.parseCount);
        const ok = minutes !== null && minutes > 0 && distance.ok && calories.ok;
        return ok ? { minutes, distanceMi: distance.value, calories: calories.value } : null;
      };
      const refresh = () => { save.disabled = read() === null; };
      mountSteppers(root, refresh);
      refresh();

      save.addEventListener('click', () => {
        const values = read();
        if (!values) return;
        const workout = makeCardioWorkout({
          id: crypto.randomUUID(),
          type: root.querySelector('input[name=type]:checked').value,
          ...values,
        });
        store.addWorkout(workout);
        app.sync();
        app.navigate(`#/history/${workout.id}`);
      });
    },
  };
}
