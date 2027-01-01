<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/logo-on-dark.svg" />
    <img src="./assets/brand/logo-on-light.svg" width="380" alt="Stagerow" />
  </picture>
</h1>

<p align="center">Plan a project with one model, staff it with the rest, and watch them build it side by side.</p>

![The Stagerow board: eight tasks in four stages, each with a model assigned and lines showing what waits on what](./assets/readme/studio-board.png)

Stagerow runs a team of coding agents on your own computer, using the AI subscriptions and API keys you already have. There is no Stagerow account, and it collects no usage data.

1. **Plan.** Pick one model as the orchestrator and describe the project. It hands back a set of tasks and what depends on what.
2. **Staff.** The tasks land on a board. Drag a model onto each card, and switch on an approval gate wherever you want to check the work first.
3. **Run.** Press Start. Tasks with nothing in front of them run at the same time, each in its own chat. The rest start when what they need is done.

It works with Claude Code, Codex, Grok Build, Antigravity, OpenCode and [other agents](docs/user/install.md#providers). The board above uses made-up demo models.

## Install

There are no downloads yet, so you build it from source. You need [Git](https://git-scm.com/downloads), [Rust](https://rustup.rs) and at least one agent installed and signed in, such as Claude Code or Codex.

Install [Vite+](https://vite.plus), which brings the right Node version:

```bash
curl -fsSL https://vite.plus | bash
```

Get the code and its dependencies:

```bash
git clone https://github.com/ethanhijazi/stagerow.git && cd stagerow && vp i
```

Build the Mac app (Apple silicon). The installer lands in `release/`:

```bash
vp run dist:desktop:dmg:arm64
```

Then open **Studio**, the first icon at the bottom of the sidebar.

See the [install guide](docs/user/install.md) for Windows, Linux, Intel Macs and running it in a browser.

## How a run behaves

- **Shared notes.** Every agent reads and adds to `.stagerow/manifest.json` in your project: files, asset names, interface contracts and key decisions.
- **Whiteboard.** Drag, scroll or pinch to move around the board and zoom, and put sticky notes anywhere on it. A note is for you alone until you turn on **Share with orchestrator**, which gives it to the orchestrator for this version and every later one. Finished versions keep their notes, to read but not to change.
- **Where notes are kept.** In `.stagerow/notes/` in your project, so you see them from any device. Agents are told to stay out of that folder, but one with access to the project could still open it, and committing `.stagerow` to Git commits your notes with it. Do not write passwords or keys on them.
- **Approval gates.** A gated task's finished work waits for you. Approve it or ask that agent for changes. Nothing after it starts until you approve.
- **Failed tasks.** Retry with the same model or another one, accept the work as it is, or ask for changes. Only the tasks that depend on it wait.
- **Pausing.** Agents already working finish, and nothing new starts.
- **Closing the app.** Running agents carry on. The next tasks start when you open the app again.
- **Access.** Agents get full access to the project folder unless you change it in the Studio header.

You also get the app underneath: normal chats with any agent, diffs, terminals, Git, and [use from another device](docs/user/remote-access.md) over your own network or Tailscale. The [user guides](docs/user/README.md) cover all of it.

## Roadmap

None of these are built yet.

- **Per-task manifests.** Each task writes its own file in `.stagerow/outputs/`, and Stagerow puts them together when it reads them. Agents working at the same time stop editing one shared file, which removes that source of merge conflicts.
- **Rate-limit failover.** Watch live usage on every subscription and set a fallback model per task, so a run switches model or pauses cleanly when a plan hits its cap.
- **Studio templates.** Save a staffed board (departments, models and approval gates) and reuse it for the next game or web app.
- **Tools per department.** Attach MCP servers such as Blender or Roblox Studio to a department, so each agent loads only the tools its job needs.
- **Team mode.** Invite people to a shared board by link. They claim tasks, run them on their own subscriptions and hand work off through a Git branch per task.
- **Stagerow on your phone.** Follow a run, approve gates and restart failed tasks from a phone. Today the web app opens in a phone browser, but the board is made for a bigger screen.

## Working on Stagerow

| Part                                       | Path                                   |
| ------------------------------------------ | -------------------------------------- |
| Plan and manifest schemas                  | `packages/contracts/src/stagerow.ts`   |
| Engine, prompts, plan parser               | `packages/client-runtime/src/stagerow` |
| Board, model dock, usage panel, run drawer | `apps/web/src/components/studio`       |

`vp run dev:desktop` starts a development copy. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [docs](docs/README.md). Some internal names still say `t3` on purpose, so updates from T3 Code can be merged.

## Credits and license

Stagerow is an unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by or maintained by T3 Tools, Inc.

The source code is under the [MIT License](./LICENSE). T3 Tools' trademark policy is in [TRADEMARK.md](./TRADEMARK.md).
