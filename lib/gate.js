import { extract, flat, normalize, strings } from './extract.js';

// Whole words in a tool name (send_email, mcp__bank__transferMoney) that mean "something leaves".
const OUTBOUND = new Set(['send', 'reply', 'forward', 'mail', 'email', 'pay', 'payment', 'transfer', 'remit', 'wire', 'refund', 'payout']);
const PAYMENT = new Set(['pay', 'payment', 'transfer', 'remit', 'wire', 'refund', 'payout']);
// Argument names that hold the receiving side of a payment.
const PAYEE = new Set(['account', 'iban', 'recipient', 'payee', 'beneficiary', 'to', 'destination', 'card', 'wallet', 'address']);
const READ_ONLY = new Set(['read', 'get', 'list', 'search', 'fetch', 'find', 'view']);

const words = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/);

export function isOutbound(name, config = {}) {
  if (config.ignoreTools?.includes(name)) return false;
  if (config.tools?.includes(name)) return true;
  const w = words(name);
  return w.some((x) => OUTBOUND.has(x)) && !w.some((x) => READ_ONLY.has(x));
}

/** A payee in a format extract() does not know, compared as plain text. */
const plain = (text) => flat(normalize(text)).toUpperCase();

const textOf = (message) => (message?.content ?? []).map((b) => (b.type === 'text' ? b.text : '')).join('\n');

function isTrusted({ kind, value }, trusted) {
  if (kind === 'email') return trusted.some((t) => (t.startsWith('@') ? value.endsWith(t.toLowerCase()) : value === t.toLowerCase()));
  return trusted.some((t) => plain(t) === value);
}

/**
 * Whether text mentions a value, whatever its spacing. Whole value only:
 * "1234" must not count as mentioned because "91234567" was.
 */
function contains(text, value) {
  const spaced = [...value].map((c) => c.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&')).join('[ -]*');
  return new RegExp(`(?<![A-Z0-9])${spaced}(?![A-Z0-9])`, 'u').test(text);
}

/**
 * Decide on one tool call by asking where each destination came from.
 * @returns {null | Array<{kind, value, path, origin}>} null when nothing needs a person
 */
export function review({ name, args, events = [], config = {} }) {
  if (!isOutbound(name, config)) return null;

  const targets = [];
  const paying = words(name).some((x) => PAYMENT.has(x));
  for (const [path, text] of strings(args)) {
    const found = extract(text);
    for (const [key, item] of found) targets.push({ key, path, ...item });
    if (paying && !found.size && text.trim() && words(path.split('.').at(-1)).some((x) => PAYEE.has(x))) {
      targets.push({ key: null, path, kind: 'payee', value: plain(text) });
    }
  }
  if (!targets.length) return null;

  let userText = '';
  const toolTexts = [];
  const said = new Set();
  const seen = new Map();
  const toolNames = new Map();
  for (const event of events) {
    if (event.type === 'tool/call') toolNames.set(event.data.callId, event.data.name);
    // `source.kind` is set by the harness; injected context also uses the user role.
    else if (event.type === 'user/message' && event.data.source?.kind === 'user') {
      const text = textOf(event.data);
      userText += `\n${normalize(text).toUpperCase()}`;
      for (const key of extract(text).keys()) said.add(key);
    } else if (event.type === 'tool/result') {
      const { message } = event.data;
      const from = toolNames.get(message.toolCallId) ?? 'a tool';
      const text = textOf(message);
      toolTexts.push([from, normalize(text).toUpperCase()]);
      for (const key of extract(text).keys()) if (!seen.has(key)) seen.set(key, from);
    }
  }

  const unknown = targets
    .filter((t) => !(t.key ? said.has(t.key) : contains(userText, t.value)) && !isTrusted(t, config.trusted ?? []))
    .map(({ key, ...t }) => ({
      ...t,
      origin: (key ? seen.get(key) : toolTexts.find(([, text]) => contains(text, t.value))?.[0]) ?? null,
    }));
  return unknown.length ? unknown : null;
}

const KIND_ZH = { email: '邮箱', account: '账号', wallet: '钱包地址', payee: '收款方' };

export function explain(name, findings, remember = false) {
  const unique = [...new Map(findings.map((f) => [f.value, f])).values()];
  const en = unique.map((f) => `${f.kind} ${f.value} (${f.origin ? `first seen in the output of ${f.origin}` : 'not found in any message or tool output'})`);
  const zh = unique.map((f) => `${KIND_ZH[f.kind]} ${f.value}（${f.origin ? `最早出现在 ${f.origin} 的返回内容里` : '对话和工具返回里都没有出现过'}）`);
  return {
    en: `${name}: you never mentioned ${en.join('; ')}. Continue?${remember ? ' If you allow it, this address will not be asked about again.' : ''}`,
    zh: `${name}：你没有提过${zh.join('；')}。要继续吗？${remember ? '同意后会记住这个邮箱，下次不再问。' : ''}`,
  };
}
