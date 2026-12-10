"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { NavGroup } from "./nav";

/**
 * The sidebar. On a wide screen it is exactly as drawn. On a phone it
 * folds to a bar with a Menu button so the page content comes first.
 */
export function Sidebar(props: {
  brandName: string;
  logoSrc: string;
  nav: NavGroup[];
  who: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <aside className="dash-side" data-open={open ? "true" : "false"}>
      <div className="dash-side-top">
        <div className="dash-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={props.logoSrc} alt="" />
          <span>{props.brandName}</span>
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
      <nav className="nav" id="dash-nav" aria-label="Dashboard">
        {props.nav.map((group) => (
          <div key={group.label} role="group" aria-label={group.label} style={{ display: "contents" }}>
            <div className={group.admin ? "nav-group is-admin" : "nav-group"}>{group.label}</div>
            {group.links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isCurrent(link.href) ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                {link.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="dash-who">{props.who}</div>
    </aside>
  );
}
