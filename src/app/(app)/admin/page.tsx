import { redirect } from "next/navigation";
import { requireViewer } from "@/server/auth/guards";

/**
 * Login entry point for /admin: signed-out visitors are sent to sign in,
 * and signed-in users go straight to their dashboard.
 */
export default async function AdminEntryPage() {
  await requireViewer();
  redirect("/dashboard");
}
