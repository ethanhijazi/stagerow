import type { SVGProps } from "react";

import { STAGEROW_MARK_PARTS, STAGEROW_MARK_PATH, STAGEROW_MARK_VIEWBOX } from "./stagerowMarkPath";

const VIEWBOX = `${STAGEROW_MARK_VIEWBOX.x} ${STAGEROW_MARK_VIEWBOX.y} ${STAGEROW_MARK_VIEWBOX.width} ${STAGEROW_MARK_VIEWBOX.height}`;

/** One colour, taken from the text, unless `brand` asks for the violet and cyan logo. */
export function StagerowMark({
  brand = false,
  ...props
}: SVGProps<SVGSVGElement> & { brand?: boolean }) {
  return (
    <svg {...props} viewBox={VIEWBOX} xmlns="http://www.w3.org/2000/svg">
      {brand ? (
        STAGEROW_MARK_PARTS.map((part) => <path key={part.fill} d={part.d} fill={part.fill} />)
      ) : (
        <path d={STAGEROW_MARK_PATH} fill="currentColor" />
      )}
    </svg>
  );
}
