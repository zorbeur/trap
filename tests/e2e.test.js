// End to end: real API, MariaDB and Redis taken from MYSQL_* / REDIS_URL, and a local SMTP sink.
// Use a throwaway database and Redis: the test sends, fails and retries messages.
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..');
const mails = []; let smtpDown = false;
const sink = net.createServer(c => { let data = '', inData = false, buf = '';
  c.write('220 sink\r\n');
  c.on('data', d => { buf += d; let i;
    while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2);
      if (inData) { if (l === '.') { inData = false; mails.push(data); data = ''; c.write('250 ok\r\n'); } else data += l + '\n'; continue; }
      const v = l.slice(0, 4).toUpperCase();
      if (v === 'DATA') { inData = true; c.write('354 go\r\n'); } else if (v === 'QUIT') { c.end('221 bye\r\n'); }
      else if (v === 'MAIL' && smtpDown) c.write('451 later\r\n'); else c.write('250 ok\r\n'); } }); });

const env = { ...process.env, TQ_EMAIL_SERVICE_API_KEY: 'k-test', ADMIN_PASSWORD: 'p-test', PORT: '3000', SMTP_ENABLED: 'true',
  SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', MAILER_PROVIDER_ORDER: 'smtp', MAILER_MAX_ATTEMPTS: '2', MAILER_RETRY_DELAY_MS: '3000' };
const wait = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://127.0.0.1:3000';
const admin = 'Basic ' + Buffer.from('admin:p-test').toString('base64');
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(B + path, { method, headers: { authorization: 'Bearer k-test', 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const t = await r.text(); try { return [r.status, JSON.parse(t)]; } catch { return [r.status, t.slice(0, 120)]; } };
const body = m => m.replace(/=\n/g, '').replace(/=3D/g, '=');

const send = (extra, headers) => call('POST', '/v1/emails/send-templated', { to: { email: 'a@example.org', name: '<img src=x onerror=1>' },
  template_id: 'simulation_completed', template_data: { user_name: 'Ada', formula: 'MARQUEUR-Si8' }, ...extra }, headers);
const until = async (probe, ms = 15000) => {
  for (let t = 0; t < ms; t += 200) { if (await probe()) return; await wait(200); }
  throw new Error('timed out');
};
const status = async (id) => (await call('GET', `/v1/emails/${id}/status`))[1].status;

test('mailer end to end', async (t) => {
  await new Promise((r) => sink.listen(1025, '127.0.0.1', r));
  const app = spawn('node', ['src/index.js'], { cwd: root, env, stdio: 'ignore' });
  try {
    await until(async () => (await fetch(B + '/v1/health').catch(() => null))?.ok);

    await t.test('invalid requests say why', async () => {
      const [code, res] = await send({ to: { email: 'nope' } });
      assert.equal(code, 400);
      assert.deepEqual(res.details[0].path, ['to', 'email']);
      for (const template_id of ['nope_nope', '../config', 'admin_settings']) assert.equal((await send({ template_id }))[0], 400);
    });

    await t.test('variables reach the message', async () => {
      await send({});
      await until(() => mails.length === 1);
      assert.match(body(mails[0]), /MARQUEUR-Si8/);
    });

    await t.test('one idempotency key, one message', async () => {
      const key = `k-${Date.now()}`;
      const replies = await Promise.all([1, 2, 3, 4, 5].map(() => send({}, { 'idempotency-key': key })));
      assert.deepEqual(replies.map((r) => r[0]), [202, 202, 202, 202, 202]);
      assert.equal(new Set(replies.map((r) => r[1].message_id)).size, 1);
    });

    await t.test('queued while attempts remain, then failed, then retried with its variables', async () => {
      await wait(1000);
      smtpDown = true;
      const [, f] = await send({});
      await wait(1000);
      assert.equal(await status(f.message_id), 'queued');
      await until(async () => (await status(f.message_id)) === 'failed');
      smtpDown = false; mails.length = 0;
      const [code] = await call('POST', `/admin/api/logs/${f.message_id}/retry`, undefined, { authorization: admin });
      assert.equal(code, 200);
      await until(() => mails.length === 1);
      assert.match(body(mails[0]), /MARQUEUR-Si8/);
    });

    await t.test('parallel guesses cannot exceed the attempt limit', async () => {
      const email = `otp-${Date.now()}@example.org`;
      await call('POST', '/v1/otp/generate-and-send', { email });
      const replies = await Promise.all(Array.from({ length: 20 }, (_, i) => call('POST', '/v1/otp/verify', { email, code: String(100000 + i) })));
      assert.equal(replies.filter((r) => /incorrect/i.test(r[1].error || '')).length, 3);
    });

    await t.test('another site cannot change settings', async () => {
      const [code] = await call('POST', '/admin/api/providers/smtp/toggle', undefined,
        { authorization: admin, origin: 'http://evil.example', 'sec-fetch-site': 'cross-site' });
      assert.equal(code, 403);
    });
  } finally {
    app.kill();
    sink.close();
  }
});
