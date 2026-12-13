"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import type { MenuCollapseMode, MenuScrollMode } from "./dashboard-prefs";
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

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={open ? "nav-chevron is-open" : "nav-chevron"}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function Sidebar(props: {
  brandName: string;
  logo: SidebarLogo;
  nav: NavGroup[];
  who: ReactNode;
  /** How groups collapse and expand. Defaults to "start_open". */
  collapseMode?: MenuCollapseMode;
  /** Whether the sidebar floats with scroll or stays static. Defaults to "floating". */
  scrollMode?: MenuScrollMode;
  /** The navigation's name for screen readers. "Dashboard" unless said otherwise. */
  navLabel?: string;
  /** Anything that ends the navigation, such as a Trusted Advisor's Sign out. */
  navEnd?: ReactNode;
}) {
  const pathname = usePathname();
  const collapseMode = props.collapseMode ?? "start_open";
  const scrollMode = props.scrollMode ?? "floating";
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [accordionGroup, setAccordionGroup] = useState<{ pathname: string; label: string | null } | null>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const [stickyTop, setStickyTop] = useState(22);

  const isCurrent = (href: string, exact?: boolean) => pathname === href || (!exact && pathname.startsWith(`${href}/`));

  const activeGroupLabel =
    props.nav.find((group) => group.links.some((link) => isCurrent(link.href, link.exact)))?.label ??
    props.nav[0]?.label ??
    null;

  const openAccordionLabel =
    accordionGroup && accordionGroup.pathname === pathname ? accordionGroup.label : activeGroupLabel;

  const toggleGroup = (label: string) => {
    if (collapseMode === "accordion") {
      setAccordionGroup({ pathname, label: openAccordionLabel === label ? null : label });
    } else if (collapseMode === "start_open") {
      setCollapsed((prev) => ({ ...prev, [label]: !prev[label] }));
    }
  };

  useEffect(() => {
    if (scrollMode !== "floating") return;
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
  }, [pathname, collapsed, accordionGroup, collapseMode, scrollMode]);

  return (
    <aside className="dash-side" data-open={open ? "true" : "false"} data-scroll={scrollMode}>
      <div className="dash-side-track">
        <div
          className="dash-side-float"
          ref={floatRef}
          style={scrollMode === "floating" ? { top: `${stickyTop}px` } : undefined}
        >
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
            {props.nav.map((group) => {
              const hasLabel = Boolean(group.label);
              const isCollapsible = hasLabel && collapseMode !== "always_open";
              const groupOpen =
                !hasLabel ||
                collapseMode === "always_open" ||
                (collapseMode === "accordion" ? openAccordionLabel === group.label : !collapsed[group.label]);
              return (
                <div
                  key={group.label || "__ungrouped"}
                  className={group.admin ? "nav-section is-admin" : "nav-section"}
                  role={hasLabel ? "group" : undefined}
                  aria-label={group.label || undefined}
                >
                  {hasLabel ? (
                    isCollapsible ? (
                      <button
                        type="button"
                        className="nav-group-btn"
                        aria-expanded={groupOpen}
                        onClick={() => toggleGroup(group.label)}
                      >
                        <span>{group.label}</span>
                        <Chevron open={groupOpen} />
                      </button>
                    ) : (
                      <div className="nav-group-static">{group.label}</div>
                    )
                  ) : null}
                  {groupOpen ? (
                    <div className="nav-group-links">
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
                  ) : null}
                </div>
              );
            })}
            {props.navEnd}
          </nav>
        </div>
      </div>
      <div className="dash-who">{props.who}</div>
    </aside>
  );
}
