import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";

import { deriveProjectIdentity } from "../../projectIdentity";
import { ProjectFavicon } from "../ProjectFavicon";
import { ProjectMonogram } from "../ProjectMonogram";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export const hasProjectPicture = (
  project: Pick<EnvironmentProject, "faviconPath" | "projectIcon">,
): boolean => project.faviconPath != null || project.projectIcon != null;

/** The picture the user chose, or the first letter of the project's name. */
export function StudioProjectIcon({
  project,
  className,
}: {
  readonly project: EnvironmentProject;
  readonly className: string;
}) {
  if (hasProjectPicture(project)) return <ProjectFavicon project={project} className={className} />;
  const { monogram, color } = deriveProjectIdentity(project.title);
  const [first] = graphemes.segment(monogram);
  return <ProjectMonogram text={first?.segment ?? monogram} color={color} className={className} />;
}
