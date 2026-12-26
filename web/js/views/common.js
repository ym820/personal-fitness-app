import { html } from '../dom.js';
import * as F from '../format.js';

export const art = name => html`<img class="art" src="img/${name}.svg" alt="">`;

/** 缩略图用结束姿势：多数动作的结束姿势最有辨识度（比如推起、拉到底） */
export const thumb = (exercise, size = '') => html`<span class="thumb ${size}">${art(exercise.images.at(-1))}</span>`;

export const templateName = (catalog, id) => catalog.template(id)?.nameZh ?? id;

/** 整行可点时，行尾的箭头 */
export const CHEVRON = html`<span class="chevron" aria-hidden="true">›</span>`;

/** 「返回」按钮：回到来的那一页；直接打开这一页、没有上一页时去 fallback */
export function mountBack(root, app, fallback) {
  root.querySelector('[data-action=back]').addEventListener('click', () => {
    if (history.length > 1) history.back();
    else app.navigate(fallback);
  });
}

/**
 * 代替系统的 confirm()：从底部弹出的确认框，和换动作的列表一个样式。
 * 点确认得到 true；点取消、点遮罩或按返回键得到 false
 */
export function confirmSheet({ title, message = '', confirmLabel, cancelLabel = '取消', danger = false }) {
  const sheet = document.createElement('dialog');
  sheet.className = 'sheet confirm';
  sheet.innerHTML = String(html`
    <h2>${title}</h2>
    ${message ? html`<p>${message}</p>` : ''}
    <div class="stack">
      <button class="button ${danger ? 'danger' : 'primary'}" data-answer="yes">${confirmLabel}</button>
      <button class="button" data-answer="no">${cancelLabel}</button>
    </div>`);
  document.body.append(sheet);
  sheet.showModal();
  return new Promise(resolve => {
    let answered = false;
    const answer = yes => {
      if (answered) return;
      answered = true;
      resolve(yes);
      // 先往下滑出再移除；不播动画（减弱动态效果）时靠定时器兜底
      sheet.dataset.closing = '';
      const remove = () => { sheet.close(); sheet.remove(); };
      sheet.addEventListener('animationend', remove, { once: true });
      setTimeout(remove, 300);
    };
    sheet.querySelector('[data-answer=yes]').addEventListener('click', () => answer(true));
    sheet.querySelector('[data-answer=no]').addEventListener('click', () => answer(false));
    sheet.addEventListener('click', event => { if (event.target === sheet) answer(false); });
    sheet.addEventListener('cancel', event => { event.preventDefault(); answer(false); });
  });
}

/** 大号数字输入框，带 − / + 按钮。name 是输入框的 name，step 是每点一下加减多少 */
export function stepper(name, label, note, text, step, unit, inputmode) {
  return html`
    <div class="dial" data-stepper data-step="${step}">
      <div class="dial-label"><span>${label}</span><span>${note}</span></div>
      <div class="dial-row">
        <label class="dial-value">
          <input name="${name}" inputmode="${inputmode}" value="${text}" placeholder="0" aria-label="${label}" style="--len: ${fitLength(text)}">
          <span>${unit}</span>
        </label>
        <button type="button" class="round" data-delta="-1" aria-label="减少${label}">−</button>
        <button type="button" class="round" data-delta="1" aria-label="增加${label}">+</button>
      </div>
    </div>`;
}

/** 输入框按数字位数变宽，单位紧跟在数字后面 */
export const fitLength = text => Math.max(1, String(text).length);

/** 让页面里的 stepper 能用：点 − / + 加减，输入框按位数变宽；值变了调用 onChange */
export function mountSteppers(root, onChange = () => {}) {
  for (const box of root.querySelectorAll('[data-stepper]')) {
    const field = box.querySelector('input');
    const step = Number(box.dataset.step);
    const changed = () => {
      field.style.setProperty('--len', fitLength(field.value));
      onChange();
    };
    for (const button of box.querySelectorAll('[data-delta]')) {
      button.addEventListener('click', () => {
        const current = Number(field.value) || 0;
        field.value = F.inputNumber(Math.max(0, current + step * Number(button.dataset.delta)));
        changed();
      });
    }
    field.addEventListener('input', changed);
  }
}
