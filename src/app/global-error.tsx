"use client";

import { openSans } from "@/ui/fonts";
import { StatusPage } from "@/ui/StatusPage";
import "@/ui/base.css";

/** The last resort, when even a page's frame failed. It brings its own document, type and colours. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className={openSans.variable}>
      <body>
        <title>Something went wrong</title>
        <StatusPage title="Something went wrong" text="This page could not be shown. Try again in a moment." home={{ href: "/", label: "Go to the home page" }} retry={retry} />
      </body>
    </html>
  );
}
