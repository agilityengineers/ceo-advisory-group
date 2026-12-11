import { notFound } from "next/navigation";

/** Any address the app does not know ends up here. */
export default function Missing() {
  notFound();
}
