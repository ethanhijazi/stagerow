import type { StagerowController } from "@t3tools/client-runtime/stagerow/controller";
import { taskRunOf, taskStatus } from "@t3tools/client-runtime/stagerow/engine";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { StagerowBoard, StagerowPlan, StagerowTask } from "@t3tools/contracts/stagerow";
import { T, useGT } from "gt-react";

import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { useNeedsAnswer } from "./TaskCard";
import { TaskClock } from "./taskStatus";

/** Where the run stands, and what only the user can move on. */
export function RunPanel({
  plan,
  board,
  controller,
  environmentId,
  onOpenTask,
}: {
  readonly plan: StagerowPlan;
  readonly board: StagerowBoard;
  /** Null for a finished version, which nothing can change. */
  readonly controller: StagerowController | null;
  readonly environmentId: EnvironmentId;
  readonly onOpenTask: (taskId: string) => void;
}) {
  const gt = useGT();
  const { run } = board;
  if (run === null) return null;
  const done = plan.tasks.filter((task) => taskStatus(board, task) === "done").length;
  const total = plan.tasks.length;
  return (
    <section aria-label={gt`Run`} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">
          {run.status === "completed" ? (
            <T>Run complete</T>
          ) : run.status === "paused" && controller ? (
            <T>Run paused</T>
          ) : (
            gt`${done} of ${total} done`
          )}
        </h2>
        <span className="text-xs text-muted-foreground tabular-nums">
          <TaskClock startedAt={run.startedAt} endedAt={run.endedAt} />
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={gt`Finished tasks`}
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        className="flex gap-0.5"
      >
        {plan.tasks.map((task) => {
          const status = taskStatus(board, task);
          return (
            <span
              key={task.id}
              className={
                status === "done"
                  ? "h-1.5 flex-1 rounded-xs bg-success"
                  : status === "failed"
                    ? "h-1.5 flex-1 rounded-xs bg-destructive"
                    : status === "awaiting_approval"
                      ? "h-1.5 flex-1 rounded-xs bg-warning"
                      : status === "running"
                        ? "h-1.5 flex-1 rounded-xs bg-info"
                        : "h-1.5 flex-1 rounded-xs bg-foreground/10"
              }
            />
          );
        })}
      </div>
      {run.status === "paused" && controller ? (
        <p className="text-xs text-muted-foreground">
          <T>Agents already at work finish. Nothing new starts until you resume.</T>
        </p>
      ) : null}
      <ul className="flex flex-col gap-2 empty:hidden">
        {plan.tasks.map((task) => (
          <Attention
            key={task.id}
            task={task}
            board={board}
            controller={controller}
            environmentId={environmentId}
            onOpen={() => onOpenTask(task.id)}
          />
        ))}
      </ul>
    </section>
  );
}

function Attention({
  task,
  board,
  controller,
  environmentId,
  onOpen,
}: {
  readonly task: StagerowTask;
  readonly board: StagerowBoard;
  readonly controller: StagerowController | null;
  readonly environmentId: EnvironmentId;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const state = taskRunOf(board, task.id)?.state;
  const needsAnswer = useNeedsAnswer(environmentId, board, task.id);
  if (state !== "awaiting_approval" && state !== "failed" && !needsAnswer) return null;
  return (
    <li className="flex flex-col gap-2 rounded-md border p-2.5">
      <div>
        <p dir="auto" className="text-sm font-medium">
          {task.title}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {needsAnswer ? (
            <T>The agent has a question for you.</T>
          ) : controller === null ? (
            state === "failed" ? (
              <T>Failed in this version.</T>
            ) : (
              <T>Finished, but never signed off.</T>
            )
          ) : state === "failed" ? (
            <T>Failed. What depends on it is on hold.</T>
          ) : (
            <T>Finished and waiting for your sign-off.</T>
          )}
        </p>
      </div>
      <div className="flex gap-1.5">
        {state === "awaiting_approval" && controller ? (
          <Button
            size="xs"
            onClick={() =>
              void controller.approve(task.id).catch((error: unknown) =>
                toastManager.add({
                  type: "error",
                  title: gt`That did not go through`,
                  description: error instanceof Error ? error.message : String(error),
                }),
              )
            }
          >
            <T>Approve</T>
          </Button>
        ) : null}
        <Button size="xs" variant="outline" onClick={onOpen}>
          {needsAnswer ? <T>Answer</T> : <T>Review</T>}
        </Button>
      </div>
    </li>
  );
}
