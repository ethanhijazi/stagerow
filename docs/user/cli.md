# CLI reference (`stagerow`)

The `stagerow` command runs and manages Stagerow servers, background services, remote access, threads, workflows, and diagnostics. Run `stagerow --help` or `stagerow <command> --help` for full flags.

See [Install Stagerow](./install.md#command-line) for installation (`curl -fsSL https://raw.githubusercontent.com/ethanhijazi/stagerow/main/scripts/install.sh | sh`, `irm https://raw.githubusercontent.com/ethanhijazi/stagerow/main/scripts/install.ps1 | iex`, or `stagerow@latest`).

## Running and connecting

| Command                        | Description                                                                                                                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `t3 [path]` / `stagerow start` | Start a foreground server and open the web app (optionally in a project directory).                                              |
| `stagerow serve`               | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                     |
| `stagerow app [path]`          | Open a directory as a project/thread in the running desktop app.                                                                 |
| `stagerow up`                  | Interactive setup for remote access (T3 Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `stagerow connect`             | Manage T3 Connect (`stagerow connect`, `--for <email>`, `request`, `status`, `login`, `logout`, `link`, `unlink`).               |
| `stagerow status`              | Show how other devices can reach this host (`--json`).                                                                           |
| `stagerow pair`                | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                    |

## Background service and updates

| Command                     | Description                                                                                                                                         |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stagerow service`          | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `stagerow update [version]` | Update `stagerow` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                              |
| `stagerow install`          | Install this version as the `stagerow` command. To install the background service, run `stagerow service install`.                                  |
| `stagerow uninstall`        | Remove the launcher, background service, and downloaded versions (keeps `~/.stagerow/userdata` and `service.env`).                                  |

## Threads, projects, and workflows

| Command             | Description                                                                                                                                                                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stagerow thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `settle`, `unsettle`, `list`; supports `--wait`, `--json`, `--worktree`, `--local`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-t3-thread). |
| `stagerow project`  | Manage projects on the host (e.g. `stagerow project add <path> --track <folder>`).                                                                                                                                                                          |
| `stagerow workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                                                      |

## Environments, auth, themes, and policy

| Command                | Description                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stagerow environment` | Name this environment on every device (`stagerow environment name "Big Box"`, `--reset`), or link peer environments (`link <addr> --pairing-code <code> --access <mode>`, `--from <file>`). |
| `stagerow auth`        | Manage pairing codes, sessions, and T3 Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`).                                      |
| `stagerow theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                                                         |
| `stagerow policy`      | Validate, inspect, sign, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`, `sign`).                                     |

## Diagnostics and maintenance

| Command                  | Description                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `stagerow doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read. |
| `stagerow browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `stagerow browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.   |
| `stagerow trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `stagerow triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the T3 triage playbook.                    |
| `stagerow feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
