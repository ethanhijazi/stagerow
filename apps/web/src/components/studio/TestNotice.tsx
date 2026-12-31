import type { ReactNode } from "react";

import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";

export function TestNotice({
  title,
  body,
  children,
}: {
  readonly title: string;
  readonly body: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader className="w-full">
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription className="w-full">{body}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap items-center justify-center gap-2">{children}</div>
      </EmptyContent>
    </Empty>
  );
}

/** What there is to test on the start side, and the controls for what is shown on the end side. */
export function TestToolbar({
  tabs,
  children,
}: {
  readonly tabs: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 max-md:px-3">
      {tabs}
      {children}
    </div>
  );
}
