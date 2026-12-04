import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

let child, url;
before(async () => {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  url = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('.', import.meta.url), env: { ...process.env, PORT: String(port) }, stdio: 'ignore'
  });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Server exited');
    try { if ((await fetch(url)).ok) return; } catch {}
    await delay(20);
  }
  throw new Error('Server did not start');
});
after(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
});
async function post(body) {
  const response = await fetch(`${url}/api/triage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body
  });
  return { status: response.status, body: await response.json() };
}
for (const [text, topic] of [['Где доставка?', 'delivery'], ['Какая цена?', 'pricing'], ['Здравствуйте', 'other']]) {
  test(`ready: ${topic}`, async () => {
    assert.deepEqual(await post(JSON.stringify({ text })), {
      status: 200, body: { status: 'ready', topic, draft: 'Спасибо за обращение. Уточним детали заявки.' }
    });
  });
}
for (const body of ['{', '{}', 'null', '[]', '{"text":null}', '{"text":42}', '{"text":""}', '{"text":"  "}']) {
  test(`invalid input: ${body}`, async () => {
    assert.deepEqual(await post(body), { status: 400, body: { status: 'invalid_input' } });
  });
}
for (const marker of ['[timeout]', '[error]', '[bad-json]', '[bad-topic]', '[empty-draft]']) {
  test(`manual review: ${marker}`, async () => {
    const start = performance.now();
    assert.deepEqual(await post(JSON.stringify({ text: marker })), {
      status: 200, body: { status: 'manual_review', topic: null, draft: null }
    });
    if (marker === '[timeout]') assert.ok(performance.now() - start < 900, 'Must not wait for full mock delay');
  });
}
