"use client";

import { StatusPage } from "@/ui/StatusPage";

/** A page on a chair's site failed. What went wrong is in the server log, never on the screen. */
export default function SiteError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <title>Something went wrong</title>
      <StatusPage
        title="Something went wrong"
        text="This page could not be shown. Try again in a moment."
        home={{ href: "/", label: "Go to the home page" }}
        retry={retry}
      />
    </>
  );
}
