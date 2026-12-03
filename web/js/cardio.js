/** 有氧记录和力量训练存在同一个列表里，templateId 是 cardio，没有组，详细数据在 cardio 字段 */
export const CARDIO = 'cardio';

export const CARDIO_TYPES = [
  { id: 'treadmill', nameZh: '跑步机' },
  { id: 'elliptical', nameZh: '椭圆机' },
  { id: 'bike', nameZh: '动感单车' },
  { id: 'rower', nameZh: '划船机' },
  { id: 'stairs', nameZh: '爬楼机' },
  { id: 'outdoor', nameZh: '户外跑步 / 快走' },
  { id: 'other', nameZh: '其他' },
];

export const isCardio = workout => workout.templateId === CARDIO;

export const cardioName = type => CARDIO_TYPES.find(t => t.id === type)?.nameZh ?? '有氧';

/**
 * 练完后补记一次有氧。date 和力量训练一样记开始时间，按结束时间往前推时长。
 * 距离（英里）、卡路里没填就不存
 */
export function makeCardioWorkout({ id, type, minutes, distanceMi = null, calories = null, endedAt = new Date() }) {
  const durationSeconds = Math.round(minutes * 60);
  return {
    id,
    date: new Date(endedAt.getTime() - durationSeconds * 1000).toISOString(),
    durationSeconds,
    templateId: CARDIO,
    sets: [],
    cardio: {
      type,
      ...(distanceMi ? { distanceMi } : {}),
      ...(calories ? { calories } : {}),
    },
    deleted: false,
  };
}

/** 最近一次有氧，用来预填类型和时长 */
export function lastCardio(workouts) {
  let last = null;
  for (const w of workouts) if (isCardio(w) && (!last || Date.parse(w.date) > Date.parse(last.date))) last = w;
  return last;
}

const isNumber = v => typeof v === 'number' && Number.isFinite(v);

/** 同步下来的 cardio 字段：没有就算对；有的话类型是字符串，距离、卡路里没有或是数字 */
export const validCardio = c =>
  c === undefined ||
  (typeof c?.type === 'string' &&
    (c.distanceMi === undefined || isNumber(c.distanceMi)) &&
    (c.calories === undefined || isNumber(c.calories)));
