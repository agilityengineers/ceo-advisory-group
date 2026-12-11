import type { FrontPageView } from "../view";
import { ClassicTemplate } from "./Classic";
import { ModernTemplate } from "./Modern";

/** A site's front page in the template its chair chose. */
export function FrontPage({ view }: { view: FrontPageView }) {
  if (view.template === "classic") return <ClassicTemplate view={view} />;
  return <ModernTemplate view={view} />;
}
