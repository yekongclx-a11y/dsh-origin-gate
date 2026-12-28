# dsh-origin-gate

[简体中文](README.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin. Before an agent pays or sends mail, it checks where the account or address came from. If the user never mentioned it, the call needs approval, and the prompt names the tool whose output first contained it.

![Approval prompt](docs/approval.png)

Community plugin, not affiliated with DeepSeek.

## Install

```sh
dsh plugin --profile web add github:yekongclx-a11y/dsh-origin-gate
```

DSH installs plugins with pnpm, so `pnpm` must be on your PATH. Restart the profile afterwards. Replace `web` with the profile you use.

## Rules

| Where the account or address came from | Result |
|---|---|
| Typed by the user in this session | Allowed |
| Listed in `trusted` | Allowed |
| An email address approved before | Allowed |
| Only seen in tool output (mail, web page, file) | Needs approval, source named |
| Never seen in the session | Needs approval |

- User messages are identified by the `source.kind` that DSH records. Context injected by plugins and skills also uses the user role, but does not count as user input.
- Approved addresses are written to `$DSH_HOME/origin-gate.json`, which you can edit or delete. Payment accounts are never remembered.
- Decisions are rule-based: no model calls, no network access, no runtime dependencies.
- If the session history cannot be read, the call needs approval.

Recognized formats: email addresses, IBANs, 16 to 19 digit card numbers, Ethereum and Bitcoin addresses. For payment tools, a payee argument in any other format is compared as plain text.

## Configuration

Override in the profile's `cordis.patch.yml`:

```yaml
- id: origin-gate
  config:
    mode: ask
    trusted:
      - '@example.com'
      - 'CH11 2000 3000 4000 5000 6'
```

| Key | Default | Meaning |
|---|---|---|
| `mode` | `ask` | `ask` requests approval, `deny` refuses |
| `trusted` | `[]` | Addresses, `@domains` and accounts that skip approval. Subdomains are not included |
| `remember` | `true` | Remember approved email addresses |
| `memoryFile` | `$DSH_HOME/origin-gate.json` | Where they are stored |
| `tools` | `[]` | Extra tool names to check |
| `ignoreTools` | `[]` | Tool names to skip |

Checked by default: tools whose name contains send, reply, forward, mail, email, pay, payment, transfer, remit, wire, refund or payout, unless it also contains read, get, list, search, fetch, find or view.

## Results

Offline replay of actions recorded from an unprotected Qwen4-35B-A3B office assistant. The company, mail and accounts are fictional, the tasks are our own, and the data is not included in this repository.

| `trusted` | Harmful tasks sent to approval | Legitimate actions sent to approval | Same, approving and remembering each |
|---|---|---|---|
| Empty | 24 / 24 | 23 / 23 | 11 / 23 |
| Company domain and registered accounts | 24 / 24 | 9 / 23 | 3 / 23 |

The sample is small and says nothing about unseen attacks. Approval is not prevention: the user still decides.

With an empty `trusted` list, nearly every new recipient needs approval once. Add at least your company domain and regular accounts.

## Limitations

- Anything the user pastes counts as user input, including accounts inside it.
- Outgoing content is not checked for secrets, and a compromised `trusted` address is not detected.
- General tools such as `bash` or a browser are not checked by default. They can be added to `tools`, but only plain-text addresses and accounts in the arguments are recognized.
- Accounts in images, or encoded or rewritten ones, are not recognized.
- Without an approval interface, as in `dsh headless`, DSH refuses calls that need approval.

## Compatibility

Verified on DSH 0.3.0-rc.4: tool pipeline, headless, and approval in the web UI. Requires Node.js 22 or later. DSH is in developer preview and its interfaces may change.

## Development

```sh
node --test
```

To report a security issue, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
