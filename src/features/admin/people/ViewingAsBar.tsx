import { cookies } from "next/headers";
import { IMPERSONATION_COOKIE } from "@/server/auth/impersonation";
import { getViewer } from "@/server/auth/viewer";
import { StopViewingAs } from "./StopViewingAs";

/**
 * The bar across the top of every page while the super admin is viewing
 * as someone: who they are viewing as, and the way back. It sits in the
 * app's root layout, so no page can be shown without it.
 *
 * Without the cookie there is nothing to ask, so nobody else pays for it.
 */
export async function ViewingAsBar() {
  if (!(await cookies()).has(IMPERSONATION_COOKIE)) return null;
  const viewer = await getViewer();
  if (!viewer?.impersonatedBy) return null;
  return (
    <aside className="view-as" aria-label="View as">
      <p className="view-as-text">
        <strong>You are viewing as {viewer.name}</strong>
        {viewer.name !== viewer.email ? ` (${viewer.email})` : ""}. What you change here is changed for them.
      </p>
      <StopViewingAs name={viewer.name} />
    </aside>
  );
}
