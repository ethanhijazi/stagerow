# Install Stagerow

Stagerow has no published downloads yet, so you build it from source on the computer that holds your code. You need [Git](https://git-scm.com/downloads), [Vite+](https://viteplus.dev/guide/) (it brings the right Node version) and, for the desktop app, [Rust](https://rustup.rs).

```sh
curl -fsSL https://vite.plus | bash
git clone https://github.com/ethanhijazi/stagerow.git
cd stagerow
vp i
```

On Windows, install Vite+ with `irm https://vite.plus/ps1 | iex` and clone with `git clone -c core.longpaths=true`.

## Desktop app

Build an installer for your computer. It lands in `release/`.

| Platform            | Command                         |
| ------------------- | ------------------------------- |
| Mac (Apple silicon) | `vp run dist:desktop:dmg:arm64` |
| Mac (Intel)         | `vp run dist:desktop:dmg:x64`   |
| Linux               | `vp run dist:desktop:linux`     |
| Windows             | `vp run dist:desktop:win`       |

These builds are unsigned, so macOS may ask you to approve the app once under **System Settings → Privacy & Security**. The [development runbook](../operations/00_development.md#desktop-artifacts) lists the extra tools each platform needs.

To update, pull the latest code, run `vp i` and build again.

### Run the Mac app from source with an Update button

This keeps a checkout in `~/Stagerow-app` and puts a launcher on your Desktop. Clone and set it up as above, then run:

```sh
cd ~/Stagerow-app && git pull --ff-only && printf '%s\n' '#!/bin/zsh -l' 'exec "$HOME/Stagerow-app/scripts/stagerow-launcher.sh"' > ~/Desktop/Stagerow.command && chmod +x ~/Desktop/Stagerow.command
```

Double-click **Stagerow** on the Desktop. It updates, builds and opens the app. See [updating](./updating.md) for what the **Update Stagerow** button does.

## In the browser

```sh
vp run --filter t3 build
node apps/server/dist/bin.mjs
```

This opens the web app. Add `serve` for a headless server. If a server already owns this data directory, use `pair` to connect. Everywhere the guides say `stagerow`, use `node apps/server/dist/bin.mjs` until you have the desktop app, which sets up the `stagerow` command for you. See the [CLI reference](./cli.md).

## First run

On the Welcome page choose **Set up** for one [provider](#providers), install it if needed and sign in. Choose **Start**, open a folder and select [New thread](./thread-sidebar.md#start-a-thread).

Stagerow keeps its data in `~/.stagerow`. It does not read or change a T3 Code install on the same computer.

### The `stagerow` command

The desktop app bundles `stagerow` and sets it up on first launch (manage anytime under **Settings → About → stagerow command**). Use **Add to PATH** if needed, then open a new terminal. Run `stagerow app ../my-project` to open a folder in the running app.

### Windows Subsystem for Linux

Select a WSL distro in **Settings → Sharing & access** to run agents and projects inside WSL (install provider CLIs inside that distro). WSL needs a desktop build made with `--wsl-runtime`.

## Providers

In **Settings → Providers**, select the machine running your agents. Choose **Add provider** for another account. If the service can't find a working CLI, set **Command** to its absolute path on that machine.

| Provider           | Install and authenticate                                                                                                                | Guide                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Codex**          | **Set up** on the Welcome page installs [Codex CLI](https://developers.openai.com/codex/cli) and signs in, or run `codex login`.        | [Codex](./providers-codex.md)             |
| **Claude**         | **Set up** on the Welcome page installs [Claude Code](https://claude.com/product/claude-code) and signs in, or run `claude auth login`. | [Claude](./providers-claude.md)           |
| **Grok Build**     | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                                     | [Grok Build](./providers-grok.md)         |
| **Antigravity**    | **Set up** on the Welcome page installs Google's CLI (or the managed runtime) and signs in with Google.                                 | [Antigravity](./providers-antigravity.md) |
| **OpenCode**       | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                                  | [OpenCode](./providers-opencode.md)       |
| **Kiro**           | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                                | [Kiro](./providers-kiro.md)               |
| **Pi**             | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                               | [Pi](./providers-pi.md)                   |
| **Muse Code**      | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                                           | [Muse Code](./providers-muse.md)          |
| **fx**             | Install [fx](https://fx.sh) and run `fx login`.                                                                                         | [fx](./providers-fx.md)                   |
| **GitHub Copilot** | Install the [Copilot CLI](./providers-copilot.md) (`npm install -g @github/copilot`), then sign in from the Welcome page or Settings.   | [GitHub Copilot](./providers-copilot.md)  |
| **ACP Registry**   | Add other agents in **Settings → Providers → Add provider → More agents**.                                                              | [ACP](./providers-acp.md)                 |

### Provider check timeouts

If a working CLI times out, set `T3CODE_CODEX_PROBE_TIMEOUT_MS=60000` on the server or in [`service.env`](./background-service.md#configure-the-service-environment) and restart. Replace `CODEX` with `CLAUDE`, `CURSOR` (Grok Build), `ANTIGRAVITY`, `KIRO`, `FX`, `PI`, `MUSE`, `OPENCODE`, `COPILOT` or `ACP_REGISTRY`.

## Import projects and conversations

Open **Settings → Projects → Import projects and their threads** on the right environment, or **Settings → About → Welcome page → Open**. Choose **Review all** for Claude Code, Codex and Pi sessions active in the last 30 days. Enable Pi under **Add more agents** first. For your home, Downloads or temp directory, add the folder as a project first.

Repeat for more than 100 conversations or 4 GiB per project. Import skips duplicates and inactive sessions older than 30 days. It also skips sessions over 4 GiB, 100,000 records or 32 MiB of retained history. Imported threads keep the first prompt and recent messages (200 total), omitting attachments and tool activity. For an old Stagerow database, see [V1 recovery](./updating.md#recover-v1-threads).
