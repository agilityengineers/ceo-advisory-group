"use client";

import { PLATFORM } from "@/features/platform/identity";
import { StatusPage } from "@/ui/StatusPage";

/** A dashboard screen failed: the sidebar stays, so the person can go elsewhere. */
export default function DashboardError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <title>{`Something went wrong · ${PLATFORM.name}`}</title>
      <StatusPage
        inside
        title="Something went wrong"
        text="This screen could not be shown. Nothing was changed. Try again in a moment."
        home={{ href: "/dashboard", label: "Go to your dashboard" }}
        retry={retry}
      />
    </>
  );
}
