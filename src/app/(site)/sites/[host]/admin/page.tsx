import { redirect } from "next/navigation";
import { appOrigin } from "@/server/invitations";

/** Sends /admin on a chair's custom domain to the app host's login entry point. */
export default function SiteAdminRedirect() {
  redirect(`${appOrigin()}/admin`);
}
