import { StatusPage } from "@/ui/StatusPage";

export const metadata = { title: "Page not found" };

/** Any address on the app's own host that does not exist, or that this person may not open. */
export default function NotFound() {
  return (
    <StatusPage
      logo
      title="Page not found"
      text="That page does not exist, or you do not have access to it."
      home={{ href: "/dashboard", label: "Go to your dashboard" }}
    />
  );
}
