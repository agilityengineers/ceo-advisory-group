"use client";

import { StatusPage } from "@/ui/StatusPage";

/** A page on the app's own address failed. What went wrong is in the server log, never on the screen. */
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <title>Something went wrong · CEO Advisory Group</title>
      <StatusPage
        logo
        title="Something went wrong"
        text="This page could not be shown. Nothing was changed. Try again in a moment."
        home={{ href: "/dashboard", label: "Go to your dashboard" }}
        retry={retry}
      />
    </>
  );
}
