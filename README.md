<p align="center">
  <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="Stagerow logo" />
</p>

<h1 align="center">Stagerow</h1>

<p align="center">Plan a project with one model, staff it with the rest, and watch them build it side by side.</p>

Stagerow runs a team of coding agents on your own machine, using the subscriptions and API keys you already have.

1. **Plan.** Pick one connected model as the orchestrator and describe the project. It hands back a set of tasks and what depends on what.
2. **Staff.** The tasks land on a board. Drag a model onto each card, and switch on an approval gate wherever you want to check the work first.
3. **Run.** Press Start. Tasks with nothing in front of them run at the same time, each in its own thread. The rest start when what they need is done.

Every agent reads and adds to `.stagerow/manifest.json` in your project: files, asset names, interface contracts and key decisions.

## Run it

You need macOS, Linux or Windows, plus at least one agent installed and signed in, such as Claude Code or Codex.

Install [Vite+](https://vite.plus), the toolchain this repository uses:

```bash
curl -fsSL https://vite.plus | bash
```

Get the code and install its dependencies:

```bash
git clone https://github.com/ethanhijazi/stagerow.git && cd stagerow && vp i
```

Start the desktop app:

```bash
vp run dev:desktop
```

Or run it in a browser and open the `pairingUrl` it prints:

```bash
vp run dev
```

Then open **Studio**, the first icon at the bottom of the sidebar (also in the command palette). The chats, diffs, terminals and settings from the app underneath all still work.

## How a run behaves

- **Gate:** a gated task's finished work waits for you. Approve it, or ask that agent for changes. Nothing after it starts until you approve.
- **Failed task:** retry it (with another model if you like), accept it as is, or ask for changes. Only the tasks that depend on it wait.
- **Pause:** agents already working finish, and nothing new starts.
- **Closing the app:** the app starts each next task. If you close every window, running agents carry on, and the next tasks start when you open the app again.
- **Access:** agents get full access to the project folder unless you change it in the Studio header.

## Where things are

| Part                                       | Path                                   |
| ------------------------------------------ | -------------------------------------- |
| Plan and manifest schemas                  | `packages/contracts/src/stagerow.ts`   |
| Engine, prompts, plan parser               | `packages/client-runtime/src/stagerow` |
| Board, model dock, usage panel, run drawer | `apps/web/src/components/studio`       |
| Icons                                      | `scripts/export-stagerow-icons.ts`     |

Package names, storage keys, the `t3` command and the `~/.t3` data folder keep their original names so that upstream changes still merge.

## Credits and license

Stagerow is an unofficial fork based on the T3 Code source code. It is not affiliated with or endorsed by T3 Tools, Inc.

The source code is under the [MIT License](./LICENSE). See [TRADEMARK.md](./TRADEMARK.md) for T3 Tools' trademark policy.
