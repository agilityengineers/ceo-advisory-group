"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ARRANGE_LABEL, ARRANGES, arrangePages, countPages, pagesText, SHOW_LABEL, SHOWS, summaryText, type Arrange, type Show } from "./list";
import type { LandingListItem } from "./store";
import "./landing-list.css";

type Props = {
  slug: string;
  /** The site's address, shown before each page name. */
  address: string;
  /** The site's address with its scheme, for a link to a published page. */
  siteOrigin: string;
  /** Newest first. */
  pages: LandingListItem[];
  /** The pages whose meeting wording was written for a meeting that has passed or changed. */
  oldWording: string[];
};

/** What the last Copy link did, and for which page. */
type Copied = { id: string; ok: boolean; title: string };

const COLUMNS = 6;

/**
 * Dashboard, Landing pages: "Your landing pages", every page the chair
 * has made.
 *
 * The table is drawn in LandingSetup.dc.html. The rest is the owner's
 * addition and is not in the drawing: the list has the screen's full
 * width above the two columns, and a chair can find a page, show only
 * the published ones or the drafts, arrange the list under headings, and
 * copy a published page's link. Each of those has its own line; the
 * drawn heading, sentence and columns stay as drawn.
 *
 * Where the table has no room for its six columns, each page is drawn as
 * a card instead (landing-list.css). The roles are spelled out so a
 * screen reader still reads a table either way.
 */
export function LandingList(props: Props) {
  const [find, setFind] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [arrange, setArrange] = useState<Arrange>("group");
  const [copied, setCopied] = useState<Copied | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const counts = countPages(props.pages);
  // A choice that no longer has a page, such as "Drafts" once the last draft is published, falls back to every page.
  const showing: Show = show !== "all" && counts[show] === 0 ? "all" : show;
  const groups = arrangePages(props.pages, { find, show: showing, arrange });
  const shown = groups.reduce((total, group) => total + group.pages.length, 0);

  async function copy(page: LandingListItem) {
    let ok = true;
    try {
      await navigator.clipboard.writeText(`${props.siteOrigin}/for/${page.slug}`);
    } catch {
      ok = false;
    }
    setCopied({ id: page.id, ok, title: page.title });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 2500);
  }

  return (
    <section className="card ll" id="your-pages" aria-labelledby="lp-h">
      <h2 className="h2" id="lp-h">
        Your landing pages
      </h2>
      <p className="help">Review a draft, edit any of its wording, then publish it.</p>
      {props.pages.length === 0 ? (
        <div className="note">No landing pages yet. Describe who a page is for below, then choose Generate draft.</div>
      ) : (
        <>
          {/* The owner's addition: finding, showing and arranging the list. Not worth the room for a single page. */}
          {props.pages.length > 1 ? (
            <div className="ll-tools">
              <div className="ll-tool-find">
                <label className="lbl" htmlFor="ll-find">
                  Find a page
                </label>
                <input
                  id="ll-find"
                  className="field"
                  type="search"
                  autoComplete="off"
                  placeholder="Industry, area or page name"
                  value={find}
                  onChange={(event) => setFind(event.target.value)}
                />
              </div>
              <div className="ll-tool">
                <label className="lbl" htmlFor="ll-show">
                  Show
                </label>
                <select id="ll-show" className="field" value={showing} onChange={(event) => setShow(event.target.value as Show)}>
                  {SHOWS.filter((option) => option === "all" || counts[option] > 0).map((option) => (
                    <option key={option} value={option}>
                      {SHOW_LABEL[option]} ({counts[option]})
                    </option>
                  ))}
                </select>
              </div>
              <div className="ll-tool">
                <label className="lbl" htmlFor="ll-arrange">
                  Arrange by
                </label>
                <select id="ll-arrange" className="field" value={arrange} onChange={(event) => setArrange(event.target.value as Arrange)}>
                  {ARRANGES.map((option) => (
                    <option key={option} value={option}>
                      {ARRANGE_LABEL[option]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}
          <p className="help ll-summary" role="status">
            {summaryText(counts, shown)}
          </p>
          {shown === 0 ? (
            <div className="note note-action">
              <span>No page matches that.</span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  setFind("");
                  setShow("all");
                }}
              >
                Show every page
              </button>
            </div>
          ) : (
            <div className="ll-wrap">
              <table className="t ll-table" role="table" aria-labelledby="lp-h" data-arrange={arrange}>
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader" className="ll-c-page">
                      Page
                    </th>
                    <th scope="col" role="columnheader" className="ll-c-audience">
                      Audience
                    </th>
                    <th scope="col" role="columnheader" className="ll-c-status">
                      Status
                    </th>
                    <th scope="col" role="columnheader" className="ll-c-visits">
                      Visits
                    </th>
                    <th scope="col" role="columnheader" className="ll-c-clicks">
                      Interview clicks
                    </th>
                    <th scope="col" role="columnheader" className="ll-c-open">
                      Open
                    </th>
                  </tr>
                </thead>
                {groups.map((group) => (
                  <tbody key={group.key} role="rowgroup" data-group={group.label || undefined}>
                    {group.label ? (
                      <tr role="row" className="ll-group">
                        <th scope="rowgroup" role="rowheader" colSpan={COLUMNS} aria-colspan={COLUMNS}>
                          <span className="ll-group-name">{group.label}</span>
                          <span className="ll-group-count">{pagesText(group.pages.length)}</span>
                        </th>
                      </tr>
                    ) : null}
                    {group.pages.map((page) => {
                      const live = page.status === "published";
                      const path = `${props.address}/for/${page.slug}`;
                      const copyText = copied?.id !== page.id ? "Copy link" : copied.ok ? "Copied" : "Not copied";
                      return (
                        <tr key={page.id} role="row" className="ll-page" data-page={page.slug}>
                          <th scope="row" role="rowheader" className="ll-c-page">
                            <div className="row-title">{page.title}</div>
                            <div className="lp-address">
                              {live ? (
                                <a href={`${props.siteOrigin}/for/${page.slug}`} target="_blank" rel="noopener">
                                  {path}
                                  <span className="sr-only"> (opens in a new tab)</span>
                                </a>
                              ) : (
                                path
                              )}
                            </div>
                          </th>
                          <td role="cell" className="ll-c-audience">
                            <span className="ll-label" aria-hidden="true">
                              Audience
                            </span>
                            <div className="cell-text">{page.audience}</div>
                          </td>
                          <td role="cell" className="ll-c-status">
                            <span className="ll-label" aria-hidden="true">
                              Status
                            </span>
                            <span className={live ? "pill pill-ok" : "pill pill-warn"}>{live ? "Published" : "Draft"}</span>
                            {page.hasChanges ? <div className="row-note">Changes not published</div> : null}
                            {props.oldWording.includes(page.id) ? (
                              <div className="row-note" data-note="wording">
                                Meeting wording needs a refresh
                              </div>
                            ) : null}
                          </td>
                          <td role="cell" className="ll-c-visits">
                            <span className="ll-label" aria-hidden="true">
                              Visits
                            </span>
                            <div className="cell-text" data-count="visits">
                              {live ? page.visits : "Not live"}
                            </div>
                          </td>
                          <td role="cell" className="ll-c-clicks">
                            <span className="ll-label" aria-hidden="true">
                              Interview clicks
                            </span>
                            <div className="cell-text" data-count="clicks">
                              {live ? page.interviewClicks : "Not live"}
                            </div>
                          </td>
                          <td role="cell" className="ll-c-open">
                            <div className="lp-open">
                              {/* The owner's addition: the address to paste into a message. Only a page visitors can open has one. */}
                              {live ? (
                                <button type="button" className="btn btn-small ll-copy" aria-label={`${copyText}: ${page.title}`} onClick={() => void copy(page)}>
                                  {copyText}
                                </button>
                              ) : null}
                              <Link className="btn btn-small lp-review" href={`/dashboard/${props.slug}/landing-pages/${page.id}`} aria-label={`Review ${page.title}`}>
                                Review
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                ))}
              </table>
            </div>
          )}
          <p role="status" className="sr-only" data-copied>
            {copied ? (copied.ok ? `Copied the link to ${copied.title}.` : `The link to ${copied.title} was not copied. Select the address and copy it.`) : ""}
          </p>
        </>
      )}
    </section>
  );
}
