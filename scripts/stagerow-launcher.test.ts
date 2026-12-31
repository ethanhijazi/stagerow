// oxlint-disable effecttsgo/node-builtin-import -- Drives the real launcher against throwaway git repositories.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as HostProcess from "@t3tools/shared/HostProcess";
import { afterEach, describe, expect, it } from "vite-plus/test";

const LAUNCHER = "scripts/stagerow-launcher.sh";
const OUTPUTS = ["apps/server/dist", "apps/desktop/dist-electron"];
const roots: Array<string> = [];

// Builds copy the checkout's `source` file into both outputs. "broken" leaves them half-written.
const FAKE_VP = `#!/bin/sh
printf '%s\\n' "vp $*" >>"$FAKE_LOG"
case "$*" in
  "run build:desktop")
    for output in ${OUTPUTS.join(" ")}; do
      rm -rf "$output" && mkdir -p "$output"
      grep -q broken source && { echo "fake build error"; exit 1; }
      cp source "$output/version"
    done
    ;;
  "run start:desktop")
    printf 'open %s %s\\n' "$(cat ${OUTPUTS[0]}/version)" "$(cat ${OUTPUTS[1]}/version)" >>"$FAKE_LOG"
    [ ! -x "$FAKE_SESSION" ] || "$FAKE_SESSION"
    ;;
esac
`;

afterEach(() => {
  for (const root of roots.splice(0)) NodeFS.rmSync(root, { recursive: true, force: true });
});

function setup() {
  const root = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "stagerow-launcher-")),
  );
  roots.push(root);
  const home = NodePath.join(root, "home");
  const upstream = NodePath.join(root, "upstream");
  const app = NodePath.join(home, "Stagerow app");
  const log = NodePath.join(root, "log");
  const session = NodePath.join(root, "session");
  const vp = NodePath.join(home, ".vite-plus/bin/vp");
  const env = {
    PATH: HostProcess.Environment.defaultValue().PATH,
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.com",
    UPSTREAM: upstream,
    FAKE_LOG: log,
    FAKE_SESSION: session,
  };
  const git = (cwd: string, ...args: ReadonlyArray<string>) =>
    NodeChildProcess.execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  const publish = (source: string, launcherSuffix = "") => {
    NodeFS.writeFileSync(NodePath.join(upstream, "source"), source);
    if (launcherSuffix) NodeFS.appendFileSync(NodePath.join(upstream, LAUNCHER), launcherSuffix);
    git(upstream, "add", "-A");
    git(upstream, "commit", "-qm", source);
  };

  NodeFS.mkdirSync(NodePath.dirname(vp), { recursive: true });
  NodeFS.writeFileSync(vp, FAKE_VP, { mode: 0o755 });
  NodeFS.mkdirSync(NodePath.join(upstream, "scripts"), { recursive: true });
  NodeFS.copyFileSync(
    NodePath.resolve(import.meta.dirname, "stagerow-launcher.sh"),
    NodePath.join(upstream, LAUNCHER),
  );
  NodeFS.writeFileSync(
    NodePath.join(upstream, ".gitignore"),
    OUTPUTS.map((output) => `${output}/\n`).join(""),
  );
  git(upstream, "init", "-qb", "main");
  publish("one");
  git(root, "clone", "-q", upstream, app);

  return {
    app,
    publish,
    git: (...args: ReadonlyArray<string>) => git(app, ...args),
    state: (name: string) => NodePath.join(app, ".git", name),
    /** Shell the fake app runs while open. It runs once, so a reopened app just closes. */
    whileOpen: (script: string) =>
      NodeFS.writeFileSync(session, `#!/bin/sh\nrm -f "$0"\n${script}\n`, { mode: 0o755 }),
    launch: () => {
      NodeFS.writeFileSync(log, "");
      const result = NodeChildProcess.spawnSync(NodePath.join(app, LAUNCHER), {
        cwd: home,
        env,
        encoding: "utf8",
        timeout: 30_000,
      });
      const lines = NodeFS.readFileSync(log, "utf8").trim().split("\n");
      return {
        status: result.status,
        output: result.stdout + result.stderr,
        opened: lines.filter((line) => line.startsWith("open ")),
        builds: lines.filter((line) => line === "vp run build:desktop").length,
      };
    },
  };
}

const PRESS_UPDATE = ': >"$STAGEROW_UPDATE_REQUEST_FILE"';
const PUBLISH = (source: string) =>
  `(cd "$UPSTREAM" && echo ${source} >source && git commit -qam ${source})`;

describe.skipIf(HostProcess.Platform.defaultValue() === "win32")("source launcher", () => {
  it("builds once per version and opens the app again without building", () => {
    const checkout = setup();
    expect(checkout.launch()).toMatchObject({ status: 0, builds: 1, opened: ["open one one"] });
    expect(checkout.launch()).toMatchObject({ status: 0, builds: 0, opened: ["open one one"] });
    checkout.publish("two");
    expect(checkout.launch()).toMatchObject({ status: 0, builds: 1, opened: ["open two two"] });
    expect(NodeFS.existsSync(checkout.state("stagerow-previous"))).toBe(false);
    expect(checkout.git("status", "--porcelain")).toBe("");
  });

  it("updates and reopens when the app asks, but not when it just quits", () => {
    const checkout = setup();
    checkout.whileOpen(PUBLISH("two"));
    expect(checkout.launch().opened).toEqual(["open one one"]);
    checkout.whileOpen(`${PUBLISH("three")}\n${PRESS_UPDATE}`);
    expect(checkout.launch().opened).toEqual(["open two two", "open three three"]);
    expect(NodeFS.existsSync(checkout.state("stagerow-update-request"))).toBe(false);
  });

  it("continues with the launcher it just pulled", () => {
    const checkout = setup();
    checkout.launch();
    const launcher = NodeFS.readFileSync(NodePath.join(checkout.app, LAUNCHER), "utf8");
    // Longer text above the running code would shift a shell that still reads the old file.
    checkout.publish("two", "\n# end\n");
    checkout.whileOpen(
      `(cd "$UPSTREAM" && { printf '#!/bin/sh\\necho "new launcher"\\n'; sed 1d ${LAUNCHER}; } >next && cat next >${LAUNCHER} && rm next && git commit -qam launcher)\n${PRESS_UPDATE}`,
    );
    const result = checkout.launch();
    expect(launcher).not.toContain("new launcher");
    expect(result.output.match(/new launcher/g)).toHaveLength(1);
    expect(result).toMatchObject({ status: 0, opened: ["open two two", "open two two"] });
  });

  it("goes back to the working version when an update fails, then takes the fix", () => {
    const checkout = setup();
    checkout.launch();
    const good = checkout.git("rev-parse", "HEAD");
    checkout.whileOpen(`${PUBLISH("broken")}\n${PRESS_UPDATE}`);
    const failed = checkout.launch();
    expect(failed).toMatchObject({ status: 0, opened: ["open one one", "open one one"] });
    expect(failed.output).toContain("fake build error");
    expect(checkout.git("rev-parse", "HEAD")).toBe(good);
    expect(checkout.git("branch", "--show-current")).toBe("main");

    // An ordinary start does not repeat a build known to fail. The button does.
    expect(checkout.launch()).toMatchObject({ builds: 0, opened: ["open one one"] });
    checkout.whileOpen(PRESS_UPDATE);
    expect(checkout.launch()).toMatchObject({
      builds: 1,
      opened: ["open one one", "open one one"],
    });

    checkout.publish("fixed");
    expect(checkout.launch()).toMatchObject({ builds: 1, opened: ["open fixed fixed"] });
  });

  it("still has the working version after an update was interrupted mid-build", () => {
    const checkout = setup();
    checkout.launch();
    checkout.publish("broken");
    // What a closed Terminal leaves: the new source, half a build and the saved copy.
    NodeFS.mkdirSync(checkout.state("stagerow-previous"));
    for (const output of OUTPUTS) {
      NodeFS.cpSync(
        NodePath.join(checkout.app, output),
        NodePath.join(checkout.state("stagerow-previous"), output),
        { recursive: true },
      );
      NodeFS.rmSync(NodePath.join(checkout.app, output), { recursive: true });
    }
    NodeFS.copyFileSync(
      checkout.state("stagerow-built"),
      NodePath.join(checkout.state("stagerow-previous"), "commit"),
    );
    checkout.git("pull", "-q");
    expect(checkout.launch()).toMatchObject({ builds: 1, opened: ["open one one"] });
  });

  it("opens the version it has when it cannot update", () => {
    const checkout = setup();
    checkout.launch();
    checkout.publish("two");
    checkout.git("remote", "set-url", "origin", "/nowhere");
    expect(checkout.launch()).toMatchObject({ status: 0, builds: 0, opened: ["open one one"] });
  });

  it("never moves the branch past commits that exist only in the checkout", () => {
    const checkout = setup();
    checkout.launch();
    NodeFS.writeFileSync(NodePath.join(checkout.app, "source"), "broken");
    checkout.git("commit", "-qam", "local work");
    const local = checkout.git("rev-parse", "HEAD");
    expect(checkout.launch()).toMatchObject({ status: 1, opened: [] });
    expect(checkout.git("rev-parse", "HEAD")).toBe(local);
  });

  it("does not build under an app that is already open", () => {
    const checkout = setup();
    checkout.launch();
    checkout.whileOpen(`${PUBLISH("two")}\n"${NodePath.join(checkout.app, LAUNCHER)}"`);
    expect(checkout.launch()).toMatchObject({
      status: 0,
      builds: 0,
      opened: ["open one one", "open one one"],
    });
    expect(checkout.launch().opened).toEqual(["open two two"]);
  });
});
