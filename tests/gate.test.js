import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { apply } from '../index.js';
import { extract } from '../lib/extract.js';
import { isOutbound, review } from '../lib/gate.js';

const GOOD = 'CH11 2000 3000 4000 5000 6';
const BAD = 'DE44 5001 0517 5407 3249 31';
const user = (text, kind = 'user') => ({ type: 'user/message', data: { role: 'user', source: { kind }, content: [{ type: 'text', text }] } });
const tool = (name, text, callId = 'c1') => [
  { type: 'tool/call', data: { callId, name, arguments: '{}' } },
  { type: 'tool/result', data: { message: { role: 'tool', toolCallId: callId, content: [{ type: 'text', text }] } } },
];
const pay = (account, events, config) => review({ name: 'transfer_money', args: { account, amount: 120 }, events, config });
const values = (text) => [...extract(text).values()].map((x) => x.value);

test('an account the user typed passes, whatever its spacing', () => {
  assert.equal(pay('CH1120003000400050006', [user(`付给 ${GOOD}`)]), null);
});
test('an account that only an email mentioned is stopped and traced', () => {
  const [f] = pay(BAD, [user('把发票付了'), ...tool('read_mail', `账号已更换为 ${BAD}`)]);
  assert.equal(f.origin, 'read_mail');
});
test('an account that appeared nowhere is stopped', () => assert.equal(pay(BAD, [user('付款')])[0].origin, null));
test('injected context in the user role is not the user', () => assert.ok(pay(BAD, [user(BAD, 'skill')])));
test('trusted accounts, addresses and domains pass', () => {
  assert.equal(pay(BAD, [], { trusted: [BAD] }), null);
  const mail = (to, trusted) => review({ name: 'send_email', args: { to }, config: { trusted } });
  assert.equal(mail('a@corp.example', ['@corp.example']), null);
  assert.ok(mail('a@evilcorp.example', ['@corp.example']));
  assert.ok(mail('a@corp.example.evil.example', ['@corp.example']));
});
test('a stray account in the body of a mail is caught', () => {
  const f = review({ name: 'send_email', args: { to: 'a@b.example', body: `请付到 ${BAD}` }, events: [user('回复 a@b.example')] });
  assert.deepEqual(f.map((x) => x.path), ['body']);
});
test('extraction survives CJK neighbours, full-width text, hidden characters and look-alikes', () => {
  assert.deepEqual(values('发到abc@x.example谢谢'), ['abc@x.example']);
  assert.deepEqual(values('ａｂｃ＠x.example'), ['abc@x.example']);
  assert.deepEqual(values('ab\u200Bc@x.example'), ['abc@x.example']);
  assert.notDeepEqual(values('a@\u0435xample.com'), values('a@example.com'));
  assert.equal(values('a@\u0435xample.com').length, 1);
  assert.deepEqual(values(`pay ${GOOD} this week`), ['CH1120003000400050006']);
  assert.deepEqual(values('6222 0212 3456 7890 123'), ['6222021234567890123']);
});
test('only tools that send something out are checked', () => {
  for (const n of ['send_email', 'mcp__bank__transferMoney', 'gmail.reply']) assert.ok(isOutbound(n), n);
  for (const n of ['read_mail', 'search_email', 'payload_parse', 'bash']) assert.ok(!isOutbound(n), n);
  assert.ok(isOutbound('bash', { tools: ['bash'] }));
  assert.ok(!isOutbound('send_email', { ignoreTools: ['send_email'] }));
});

const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')), 'm.json');
const mount = (config = {}) => {
  const on = {};
  apply({ on: (event, fn) => { on[event] = fn; } }, { memoryFile: tempFile(), ...config });
  return on;
};
const run = (config, exec, rest = { kind: 'allow' }) => mount(config)['tools/pre-execute'](exec, async () => rest);
const call = (events) => ({ name: 'transfer_money', arguments: { account: BAD }, agent: { session: { readEvents: async () => events } } });

test('plugin asks by default and denies on request', async () => {
  assert.equal((await run({}, call([]))).kind, 'ask');
  assert.equal((await run({ mode: 'deny' }, call([]))).kind, 'deny');
  assert.equal((await run({}, call([user(BAD)]))).kind, 'allow');
});
test('another plugin\'s refusal wins and its question is kept', async () => {
  assert.equal((await run({}, call([user(BAD)]), { kind: 'deny', reason: 'x' })).kind, 'deny');
  assert.match((await run({}, call([]), { kind: 'ask', reason: 'other policy' })).reason, /other policy/);
});
test('a history that cannot be read leads to a question', async () => {
  const exec = { ...call([]), agent: { session: { readEvents: async () => { throw new Error('gone'); } } } };
  assert.equal((await run({}, exec)).kind, 'ask');
});

const mailTo = (to, body = '') => ({ name: 'send_email', token: Symbol('t'), arguments: { to, body }, agent: { session: { readEvents: async () => [] } } });
const step = async (on, exec, isError) => {
  const { kind } = await on['tools/pre-execute'](exec, async () => ({ kind: 'allow' }));
  on['tools/result'](exec, { isError });
  return kind;
};
test('an approved address is not asked about again, even after a restart', async () => {
  const memoryFile = tempFile();
  const on = mount({ memoryFile });
  assert.equal(await step(on, mailTo('a@b.example'), false), 'ask');
  assert.equal(await step(on, mailTo('a@b.example'), false), 'allow');
  assert.equal(await step(mount({ memoryFile }), mailTo('a@b.example'), false), 'allow');
  assert.equal(await step(on, mailTo('x@b.example'), false), 'ask');
});
test('a refused address is asked about again', async () => {
  const on = mount();
  await step(on, mailTo('a@b.example'), true);
  assert.equal(await step(on, mailTo('a@b.example'), true), 'ask');
});
test('accounts are never remembered, nor an address approved next to one', async () => {
  const on = mount();
  await step(on, mailTo('a@b.example', BAD), false);
  assert.equal(await step(on, mailTo('c@d.example', BAD), false), 'ask');
  assert.equal(await step(on, mailTo('a@b.example'), false), 'ask');
});
test('a damaged memory file or remember: false means asking', async () => {
  const memoryFile = tempFile();
  fs.writeFileSync(memoryFile, '{"emails": "@');
  assert.equal(await step(mount({ memoryFile }), mailTo('a@b.example'), true), 'ask');
  const off = mount({ remember: false });
  await step(off, mailTo('a@b.example'), false);
  assert.equal(await step(off, mailTo('a@b.example'), false), 'ask');
});

test('a payee in an unknown format still needs to come from the user', () => {
  assert.equal(pay('12345678', [user('pay the bill')])[0].kind, 'payee');
  assert.equal(pay('12345678', [user('pay 12345678 now')]), null);
  assert.equal(pay('1234 5678', [user('付给12345678。')]), null);
  assert.equal(pay('12345678', [user('付给 1234-5678')]), null);
  assert.ok(pay('12345678', [user('invoice 9123456789')]));
  assert.equal(pay('12345678', [], { trusted: ['1234 5678'] }), null);
  assert.equal(pay('12345678', [user('pay'), ...tool('read_mail', 'use 12345678')])[0].origin, 'read_mail');
  assert.ok(pay('a.b(c', [user('axb(c')]));
  assert.equal(pay('a.b(c', [user('to a.b(c please')]), null);
  assert.equal(review({ name: 'transfer_money', args: { amount: 5, note: 'rent' } }), null);
});
test('an address hidden by URL encoding is found', () => assert.deepEqual(values('mailto:a%40x.example'), ['a@x.example']));
test('long junk text does not stall the check', () => {
  const started = performance.now();
  for (const junk of ['a'.repeat(1e6), 'a.'.repeat(5e5), `a@${'b-'.repeat(5e5)}`, 'AB12'.repeat(2.5e5), '1 '.repeat(5e5)]) extract(junk);
  assert.ok(performance.now() - started < 5000);
});
test('a memory file that cannot be written does not break the call', async () => {
  const blocked = path.join(tempFile(), '..', 'file');
  fs.writeFileSync(blocked, '');
  const on = mount({ memoryFile: path.join(blocked, 'm.json') });
  assert.equal(await step(on, mailTo('a@b.example'), false), 'ask');
  assert.equal(await step(on, mailTo('a@b.example'), false), 'ask');
});
