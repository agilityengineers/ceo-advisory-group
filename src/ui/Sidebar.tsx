"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import type { NavGroup } from "./nav";

/**
 * The sidebar. On a wide screen it is exactly as drawn. On a phone it
 * folds to a bar with a Menu button so the page content comes first.
 */
export type SidebarLogo = {
  src: string;
  show: boolean;
  /** "Logo background: White" on Front page. */
  whiteBackground: boolean;
  /** The platform's own white logo, which is drawn dark on a white plate. */
  isDefault: boolean;
};

export function Sidebar(props: {
  brandName: string;
  logo: SidebarLogo;
  nav: NavGroup[];
  who: ReactNode;
  /** The navigation's name for screen readers. "Dashboard" unless said otherwise. */
  navLabel?: string;
  /** Anything that ends the navigation, such as a Trusted Advisor's Sign out. */
  navEnd?: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const floatRef = useRef<HTMLDivElement>(null);
  const [stickyTop, setStickyTop] = useState(22);

  useEffect(() => {
    const el = floatRef.current;
    if (!el) return;
    const update = () => {
      // If the menu fits in the viewport, float at the top (22px).
      // If it is taller than the viewport, let the page scroll reveal the
      // bottom items first, then float with the page — no inner scrollbar.
      const top = Math.min(22, window.innerHeight - el.offsetHeight - 24);
      setStickyTop(top);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [pathname]);

  const isCurrent = (href: string, exact?: boolean) => pathname === href || (!exact && pathname.startsWith(`${href}/`));

  return (
    <aside className="dash-side" data-open={open ? "true" : "false"}>
      <div className="dash-side-track">
        <div className="dash-side-float" ref={floatRef} style={{ top: `${stickyTop}px` }}>
          <div className="dash-side-top">
            <div className="dash-brand">
              {props.logo.show ? (
                <span className={props.logo.whiteBackground ? "dash-logo dash-logo-white" : "dash-logo"}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={props.logo.src} alt="" className={props.logo.isDefault ? "dash-logo-default" : undefined} />
                </span>
              ) : null}
              <span className="dash-brand-name">{props.brandName}</span>
            </div>
            <button
              type="button"
              className="dash-menu-toggle"
              aria-expanded={open}
              aria-controls="dash-nav"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? "Close menu" : "Menu"}
            </button>
          </div>
          <nav className="nav" id="dash-nav" aria-label={props.navLabel ?? "Dashboard"}>
            {props.nav.map((group) => (
              <div key={group.label} role={group.label ? "group" : undefined} aria-label={group.label || undefined} style={{ display: "contents" }}>
                {group.label ? <div className={group.admin ? "nav-group is-admin" : "nav-group"}>{group.label}</div> : null}
                {group.links.map((link) => (
                  <Fragment key={link.href}>
                    <Link
                      href={link.href}
                      aria-current={isCurrent(link.href, link.exact) ? "page" : undefined}
                      onClick={() => setOpen(false)}
                    >
                      {link.label}
                    </Link>
                    {isCurrent(link.href, link.exact)
                      ? link.parts?.map((part) => (
                          // Plain anchors: these jump within the page already open.
                          <a key={part.href} href={part.href} className="nav-part" onClick={() => setOpen(false)}>
                            {part.label}
                          </a>
                        ))
                      : null}
                  </Fragment>
                ))}
              </div>
            ))}
            {props.navEnd}
          </nav>
        </div>
      </div>
      <div className="dash-who">{props.who}</div>
    </aside>
  );
}
