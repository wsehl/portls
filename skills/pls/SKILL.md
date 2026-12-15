---
name: pls
description: Find and stop local dev servers with the `pls` CLI. Use when a port is already in use, when checking whether a dev server is running and on which port, or when cleaning up servers started earlier.
---

# pls

`pls` lists listening TCP ports with the process, its directory and which agent, editor or terminal started it. If it is not installed, run it with `npx @wsehl/pls`.

- `pls --json`: every dev server, machine-readable (`port`, `pid`, `label`, `cwd`, `launcher`). Prefer this over parsing the table.
- `pls 3000`: what holds port 3000, with its command line and process tree.
- `pls <name|dir>`: servers by process name (`vite`) or directory (`my-app`).
- `pls kill <port|name|dir>`: SIGTERM everything `pls <same targets>` lists; `-f` for SIGKILL.

Rules:

- Run `pls <targets>` before `pls kill <targets>`; both select the same listeners.
- Only stop servers you started (check `launcher` and `cwd`) unless the user asks. A server whose agent session ended is shown as `session ended`.
- System services and apps are hidden by default; `--all` shows them. Never kill those.
