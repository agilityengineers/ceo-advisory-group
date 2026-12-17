"use client";

import { useTransition } from "react";
import { stopViewingAsAction } from "./actions";

/**
 * The bar's button. Once the server has ended "View as" the page is
 * loaded afresh at People, so no screen drawn for the other person, and
 * no "Page not found" they were shown, is kept on the way back.
 */
export function StopViewingAs({ name }: { name: string }) {
  const [pending, start] = useTransition();
  return (
    <form
      // Used as it stands if the button is pressed before the page's scripts are ready.
      action={stopViewingAsAction}
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          await stopViewingAsAction();
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose: nothing drawn for the other person is kept
          window.location.assign("/admin/people");
        });
      }}
    >
      <button type="submit" className="view-as-stop" disabled={pending}>
        Stop viewing as {name}
      </button>
    </form>
  );
}
