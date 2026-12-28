import { explain, review } from './lib/gate.js';
import { openMemory } from './lib/memory.js';

export const name = 'dsh-origin-gate';
export const inject = ['tools'];

/**
 * @param {object} config
 * @param {'ask'|'deny'} [config.mode] ask a person (default) or refuse outright
 * @param {string[]} [config.trusted] addresses, "@domains" and accounts that never need asking
 * @param {boolean} [config.remember] remember approved email addresses (default true); accounts never are
 * @param {string} [config.memoryFile] where to remember them
 * @param {string[]} [config.tools] extra tool names to check
 * @param {string[]} [config.ignoreTools] tool names to leave alone
 */
export function apply(ctx, config = {}) {
  const memory = config.remember === false ? null : openMemory(config.memoryFile);
  const waiting = new Map(); // execution token -> addresses the person is being asked about

  ctx.on('tools/pre-execute', async (exec, next) => {
    const rest = await next();
    if (rest.kind === 'deny' || rest.kind === 'cancel') return rest;

    let message;
    try {
      const events = (await exec.agent?.session.readEvents()) ?? [];
      const trusted = [...(config.trusted ?? []), ...(memory?.emails() ?? [])];
      const findings = review({ name: exec.name, args: exec.arguments, events, config: { ...config, trusted } });
      if (!findings) return rest;
      // One account in the call and nothing is remembered: approving a payment is not vouching for an address.
      const remember = config.mode !== 'deny' && memory && findings.every((f) => f.kind === 'email');
      if (remember) waiting.set(exec.token, findings.map((f) => f.value));
      message = explain(exec.name, findings, remember);
    } catch (error) {
      // An unreadable history must not become silent permission.
      message = { en: `${exec.name}: origin check failed (${error.message}). Continue?`, zh: `${exec.name}：来源检查出错（${error.message}）。要继续吗？` };
    }

    if (config.mode === 'deny') return { kind: 'deny', reason: message.en };
    // Another plugin may already be asking: keep its reason next to ours.
    const other = rest.kind === 'ask' && (rest.displayReason?.en ?? rest.reason);
    const join = (s) => (other ? `${s}\n${other}` : s);
    return { kind: 'ask', reason: join(message.en), displayReason: { en: join(message.en), zh: join(message.zh) } };
  });

  // The tool only runs, and only succeeds, after the person said yes.
  ctx.on('tools/result', (exec, result) => {
    const emails = waiting.get(exec.token);
    waiting.delete(exec.token);
    if (!emails || result.isError) return;
    try {
      memory.add(emails);
    } catch {
      // The mail is already sent; failing to remember only means asking again.
    }
  });
}
