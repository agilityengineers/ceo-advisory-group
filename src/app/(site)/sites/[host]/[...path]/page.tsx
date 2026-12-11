import { notFound } from "next/navigation";

/** Site pages that do not exist yet. Each feature adds its own routes. */
export default function SiteMissing() {
  notFound();
}
