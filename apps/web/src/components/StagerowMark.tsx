import type { SVGProps } from "react";

import { STAGEROW_MARK_PATH } from "./stagerowMarkPath";

export function StagerowMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="2 3 20 18" xmlns="http://www.w3.org/2000/svg">
      <path d={STAGEROW_MARK_PATH} fill="currentColor" />
    </svg>
  );
}
