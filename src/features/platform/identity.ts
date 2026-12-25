/**
 * What the platform calls itself: the product a chair signs in to.
 *
 * This is the one place that says it. The sign-in screens, the dashboards'
 * page titles, the platform's own emails and its legal pages read it from
 * here, so no screen names a different product from the one before it.
 *
 * It is not the name of anybody's public site. The general site on the
 * main domain is CEO Advisory Group, and each chair's site has the name
 * its chair gave it: those come from `sites.name`, never from here.
 *
 * No server imports: client components read it too.
 */
export const PLATFORM = {
  name: "Chair Dashboard",
  /** Who answers a chair: "The Chair Dashboard team will be in touch." */
  team: "The Chair Dashboard team",
  /** The company that keeps it, for a footer line and the legal pages. */
  company: "Agility Engineers, LLC",
  /** The mark, for a light background and for a dark one. */
  logo: "/brand/dashboard-logo.png",
  logoOnDark: "/brand/dashboard-logo-white.png",
  /** The picture a shared link shows when the super admin has not chosen one. */
  sharePicture: "/brand/dashboard-share.png",
} as const;

/**
 * Icons for the browser tab and a phone's home screen. Paths of their own
 * on purpose: a chair's public site keeps /favicon.ico and /icon.png, and
 * one path must not answer with two pictures.
 */
export function platformIcons() {
  return {
    icon: [
      { url: "/brand/dashboard-favicon.ico", sizes: "any" },
      { url: "/brand/dashboard-icon.png", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/brand/dashboard-apple-icon.png", sizes: "180x180", type: "image/png" }],
  };
}

/** "© 2026 Chair Dashboard | an Agility Engineers, LLC Platform" */
export function platformCredit(year: number): string {
  return `© ${year} ${PLATFORM.name} | an ${PLATFORM.company} Platform`;
}
