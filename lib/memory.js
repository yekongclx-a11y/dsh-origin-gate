import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const defaultFile = () => path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'origin-gate.json');

/** Addresses a person has approved, kept in a small JSON file they can edit or delete. */
export function openMemory(file = defaultFile()) {
  const load = () => {
    try {
      const { emails } = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(emails) ? emails.filter((e) => typeof e === 'string' && !e.startsWith('@')) : [];
    } catch {
      return []; // Missing or damaged: forget, which only means asking again.
    }
  };
  return {
    file,
    emails: load,
    add(emails) {
      const all = [...new Set([...load(), ...emails])].sort();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, `${JSON.stringify({ emails: all }, null, 2)}\n`);
      fs.renameSync(temp, file);
    },
  };
}
