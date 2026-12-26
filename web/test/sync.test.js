import test from 'node:test';
import assert from 'node:assert/strict';
import { coalesce, decodeBase64, encodeBase64, refreshAfterSync, SyncError, syncWorkouts } from '../js/sync.js';

const w = (id, day, extra = {}) => ({
  id, date: new Date(day * 86_400_000).toISOString(), durationSeconds: 60, templateId: 'A', sets: [], deleted: false, ...extra,
});
const fileText = workouts => JSON.stringify({ version: 1, workouts }, null, 2) + '\n';

/** 假的 GitHub Contents API：一个文件，PUT 时检查 sha */
function fakeGitHub({ text = null, status = null } = {}) {
  const state = { file: text === null ? null : { text, sha: 'sha0' }, puts: [], beforePut: null };
  const fetchFn = async (url, init = {}) => {
    assert.equal(url, 'https://api.github.com/repos/me/data/contents/workouts.json');
    assert.equal(init.headers.Authorization, 'Bearer tok');
    if (status) return new Response('{}', { status });
    if ((init.method ?? 'GET') === 'GET') {
      return state.file
        ? Response.json({ content: encodeBase64(state.file.text), sha: state.file.sha })
        : new Response('{"message":"Not Found"}', { status: 404 });
    }
    const body = JSON.parse(init.body);
    state.puts.push(body);
    if (state.beforePut) {
      const change = state.beforePut;
      state.beforePut = null;
      change(state);
    }
    if (state.file?.sha !== body.sha) return new Response('{}', { status: 409 });
    state.file = { text: decodeBase64(body.content), sha: `sha${state.puts.length}` };
    return Response.json({ content: { sha: state.file.sha } }, { status: 200 });
  };
  return { state, fetchFn, remote: () => JSON.parse(state.file.text).workouts };
}

const run = (gh, local) => syncWorkouts({ token: 'tok', repo: 'me/data', local, fetchFn: gh.fetchFn });

test('base64 支持中文', () => {
  assert.equal(decodeBase64(encodeBase64('训练 A ✓')), '训练 A ✓');
  assert.equal(decodeBase64(encodeBase64('训练').replace(/(.{4})/g, '$1\n')), '训练');
});

test('GitHub 上还没有文件：用本地记录新建', async () => {
  const gh = fakeGitHub();
  const merged = await run(gh, [w('a', 1)]);
  assert.deepEqual(merged.map(x => x.id), ['a']);
  assert.equal(gh.state.puts.length, 1);
  assert.equal(gh.state.puts[0].sha, undefined);
  assert.deepEqual(gh.remote().map(x => x.id), ['a']);
  assert.equal(gh.state.file.text, fileText(merged));
});

test('两边各有新记录：合并后写回', async () => {
  const gh = fakeGitHub({ text: fileText([w('remote', 2)]) });
  const merged = await run(gh, [w('local', 1)]);
  assert.deepEqual(merged.map(x => x.id), ['local', 'remote']);
  assert.deepEqual(gh.remote().map(x => x.id), ['local', 'remote']);
  assert.equal(gh.state.puts[0].sha, 'sha0');
});

test('没有变化：不上传', async () => {
  const gh = fakeGitHub({ text: fileText([w('a', 1)]) });
  await run(gh, [w('a', 1)]);
  assert.equal(gh.state.puts.length, 0);
});

test('换手机：本地是空的，拉回全部记录', async () => {
  const gh = fakeGitHub({ text: fileText([w('a', 1), w('b', 2)]) });
  const merged = await run(gh, []);
  assert.deepEqual(merged.map(x => x.id), ['a', 'b']);
  assert.equal(gh.state.puts.length, 0);
});

test('上传时文件刚被别处改过：重新下载合并再上传', async () => {
  const gh = fakeGitHub({ text: fileText([w('a', 1)]) });
  gh.state.beforePut = state => { state.file = { text: fileText([w('a', 1), w('other', 3)]), sha: 'shaX' }; };
  const merged = await run(gh, [w('local', 2)]);
  assert.deepEqual(merged.map(x => x.id), ['a', 'local', 'other']);
  assert.deepEqual(gh.remote().map(x => x.id), ['a', 'local', 'other']);
  assert.equal(gh.state.puts.length, 2);
});

test('GitHub 上的文件坏了：报错，不覆盖', async () => {
  for (const text of ['不是 JSON', '{"workouts": "x"}', '{"workouts": [{"id": 1}]}']) {
    const gh = fakeGitHub({ text });
    await assert.rejects(run(gh, [w('a', 1)]), e => e instanceof SyncError && e.message.includes('格式不对'));
    assert.equal(gh.state.puts.length, 0);
  }
});

test('记录里的字段值不对（日期写坏、组缺少重量）：报错，不合并也不覆盖', async () => {
  const badDate = { ...w('a', 1), date: '昨天' };
  const badSet = { ...w('b', 1), sets: [{ exerciseId: 'Leg_Press', setIndex: 0, value: 12 }] };
  const badDuration = { ...w('c', 1), durationSeconds: '30' };
  const badCardio = { ...w('d', 1), templateId: 'cardio', cardio: { type: 'bike', distanceMi: '3' } };
  for (const bad of [badDate, badSet, badDuration, badCardio]) {
    const gh = fakeGitHub({ text: fileText([bad]) });
    await assert.rejects(run(gh, [w('x', 2)]), e => e instanceof SyncError && e.message.includes('格式不对'));
    assert.equal(gh.state.puts.length, 0);
  }
});

test('有氧记录能同步', async () => {
  const cardio = w('c', 2, { templateId: 'cardio', cardio: { type: 'treadmill', distanceMi: 2.5 } });
  const gh = fakeGitHub({ text: fileText([cardio]) });
  const merged = await run(gh, [w('a', 1)]);
  assert.deepEqual(merged.map(x => x.id), ['a', 'c']);
  assert.deepEqual(gh.remote()[1].cardio, { type: 'treadmill', distanceMi: 2.5 });
});

test('令牌无效、没权限、找不到仓库：给出对应提示', async () => {
  const cases = [[401, '令牌无效'], [403, '没有这个仓库的写入权限'], [500, '500']];
  for (const [status, text] of cases) {
    await assert.rejects(run(fakeGitHub({ status }), []), e => e instanceof SyncError && e.message.includes(text));
  }
});

test('仓库不存在：GET 和 PUT 都是 404', async () => {
  const fetchFn = async () => new Response('{}', { status: 404 });
  await assert.rejects(
    syncWorkouts({ token: 'tok', repo: 'me/data', local: [], fetchFn }),
    e => e instanceof SyncError && e.message.includes('找不到仓库'),
  );
});

test('没网：给出网络提示', async () => {
  const fetchFn = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(
    syncWorkouts({ token: 'tok', repo: 'me/data', local: [], fetchFn }),
    e => e instanceof SyncError && e.message.includes('网络'),
  );
});

test('同步进行中又被调用：结束后再跑一次，且只多跑一次', async () => {
  let runs = 0;
  let release;
  const sync = coalesce(async () => {
    runs++;
    if (runs === 1) await new Promise(r => { release = r; });
  });
  const first = sync();
  const second = sync();
  const third = sync();
  release();
  await Promise.all([first, second, third]);
  assert.equal(runs, 2);
  await sync();
  assert.equal(runs, 3);
});

test('等待中的调用要等补跑的那次结束才算完', async () => {
  const order = [];
  let release;
  let runs = 0;
  const sync = coalesce(async () => {
    runs++;
    if (runs === 1) await new Promise(r => { release = r; });
    order.push(`run${runs}`);
  });
  sync();
  const waiting = sync().then(() => order.push('caller done'));
  release();
  await waiting;
  assert.deepEqual(order, ['run1', 'run2', 'caller done']);
});

test('403 和 429：区分限流、SSO 和权限不够', async () => {
  const respond = (status, headers) => async () => new Response('{}', { status, headers });
  const cases = [
    [respond(403, { 'x-ratelimit-remaining': '0' }), '请求太频繁'],
    [respond(429, {}), '请求太频繁'],
    [respond(403, { 'x-github-sso': 'required; url=https://github.com/x' }), 'SSO'],
    [respond(403, {}), '没有这个仓库的写入权限'],
  ];
  for (const [fetchFn, text] of cases) {
    await assert.rejects(
      syncWorkouts({ token: 'tok', repo: 'me/data', local: [], fetchFn }),
      e => e instanceof SyncError && e.message.includes(text),
      text,
    );
  }
});

test('同步结束后：动作库和训练页不刷新，正在输入时不刷新，其他页面刷新', () => {
  assert.equal(refreshAfterSync('#/today', false), true);
  assert.equal(refreshAfterSync('', false), true);
  assert.equal(refreshAfterSync('#/history', false), true);
  assert.equal(refreshAfterSync('#/settings', false), true);
  assert.equal(refreshAfterSync('#/done/abc', false), true);
  assert.equal(refreshAfterSync('#/settings', true), false);
  assert.equal(refreshAfterSync('#/library', false), false);
  assert.equal(refreshAfterSync('#/library?q=leg', false), false);
  assert.equal(refreshAfterSync('#/exercise/Leg_Press', false), false);
  assert.equal(refreshAfterSync('#/guide/1/2', false), false);
  assert.equal(refreshAfterSync('#/workout', false), false);
});
