import { notFound } from "next/navigation";

/** Anything else on a dashboard's main address. */
export default function DashboardPageMissing() {
  notFound();
}
