# Security

Report a bypass privately through **Security → Report a vulnerability** on GitHub. Do not include real accounts, addresses or keys; a fictional example that reproduces the problem is enough.

Known gaps are listed under Limitations in the README.

The plugin reads the session history and tool arguments in memory, makes no network requests, and writes only the approved email addresses to `origin-gate.json`.
