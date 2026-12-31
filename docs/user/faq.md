# FAQ

## What do I pay for?

Stagerow is free. Use your existing Claude Code subscription or another [provider account](./install.md#providers).

## Can I add a bunch of accounts for one provider?

Add separate work and personal accounts for [Codex](./providers-codex.md#use-multiple-accounts) or [Claude](./providers-claude.md#multiple-accounts-and-presets). Stagerow can [show pooled limits](./usage.md#connect-a-cliproxyapi-hub) but won't rotate accounts for you. Check your provider's terms.

## Can I use local models or an API key?

See [Claude routers](./providers-claude.md#openrouter-and-local-routers) and [text generation](./text-generation.md) for titles and summaries. Chat requires a configured agent.

## Where does my code go?

Your host runs the agent, which sends context to its provider. Stagerow itself has no hosted service and [collects no usage data](./telemetry.md).

## Why is my provider missing?

Check the CLI and sign-in on the host. Set its [Command](./install.md#providers) if the server uses a different `PATH`. For connection failures check [diagnostics](./diagnostics.md).

## Open source licenses

Open **Settings → About → Legal → Open source licenses → View licenses**. The [MIT license](https://github.com/ethanhijazi/stagerow/blob/main/LICENSE) covers source code. Public forks need [their own branding](https://github.com/ethanhijazi/stagerow/blob/main/TRADEMARK.md).
