"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { MoreDomainsView, SiteAddressView } from "@/server/more-domains";
import {
  addDomainAction,
  addDomainRecordsAction,
  checkDomainAction,
  makeMainDomainAction,
  removeDomainAction,
  setAddressShowsAction,
  type ActionResult,
  type DomainResult,
} from "./actions";
import { DomainRecords } from "./DomainRecords";

/**
 * More domains: every address the site answers on, which one is the main
 * one, what each one shows, and a place to add a second and third. Built
 * from the parts of the Domain card and of the dashboards' address list:
 * the design has no drawing of it.
 */
export function MoreDomainsCard({ slug, view, cloudflare }: { slug: string; view: MoreDomainsView; cloudflare: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<(ActionResult & Pick<DomainResult, "conflicts">) | null>(null);
  const [showing, setShowing] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const domains = view.addresses.filter((address) => !address.starter);
  const shown = domains.find((address) => address.id === showing);

  function run(work: () => Promise<ActionResult & Pick<DomainResult, "conflicts">>, then?: () => void) {
    setSaid(null);
    startTransition(async () => {
      const result = await work();
      setSaid(result);
      if (result.ok) then?.();
      router.refresh();
    });
  }

  const add = () => run(() => addDomainAction(slug, typed), () => setTyped(""));

  return (
    <section className="card" id="more-domains" aria-labelledby="md-h">
      <h2 className="h2" id="md-h">
        More domains
      </h2>
      <p className="help">
        Your site can answer on up to three domains of your own. One is the main one: every page names it, and search engines list your site under it. The others keep
        working and show the same site.
        {view.chairs ? " A domain that is not the main one can show one chair's own page instead." : ""}
      </p>

      {domains.length === 0 ? (
        <div className="note">Connect your first domain above. Then you can add a second and a third here.</div>
      ) : (
        <div className="t-scroll" role="region" aria-label="Your addresses" tabIndex={0} style={{ marginTop: 12 }}>
          <table className="t" style={{ minWidth: view.chairs ? 580 : 420 }}>
            <thead>
              <tr>
                <th scope="col">Address</th>
                {view.chairs ? (
                  <th scope="col" style={{ width: 190 }}>
                    What it shows
                  </th>
                ) : null}
                <th scope="col" style={{ width: 136 }}>
                  <span className="sr-only">Changes</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {view.addresses.map((address) => (
                <tr key={address.id} data-address={address.name}>
                  <th scope="row">
                    <div className="row-title md-address">{address.name}</div>
                    {address.starter ? <div className="row-note">The address we gave you</div> : null}
                    <div className="md-marks">
                      {address.isMain ? <span className="pill pill-ok">Main address</span> : null}
                      {address.connected ? <span className="pill pill-ok">Connected</span> : <span className="pill pill-warn">Not connected</span>}
                    </div>
                  </th>
                  {view.chairs ? (
                    <td>
                      <Shows address={address} chairs={view.chairs} pending={pending} onChange={(memberId) => run(() => setAddressShowsAction(slug, address.id, memberId))} />
                    </td>
                  ) : null}
                  <td>
                    <div className="md-stack">
                      {view.mayChooseMain && !address.starter && !address.isMain && address.connected && !address.showsMemberId ? (
                        <button type="button" className="btn" disabled={pending} aria-label={`Make main: ${address.name}`} onClick={() => run(() => makeMainDomainAction(slug, address.id))}>
                          Make main
                        </button>
                      ) : null}
                      {address.starter ? null : address.first ? (
                        <a className="md-link" href="#domain">
                          Records above
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          aria-expanded={showing === address.id}
                          aria-controls={showing === address.id ? "md-records" : undefined}
                          aria-label={`${showing === address.id ? "Hide" : "Show"} records for ${address.name}`}
                          onClick={() => setShowing(showing === address.id ? null : address.id)}
                        >
                          {showing === address.id ? "Hide records" : "Show records"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {shown ? (
        <div id="md-records" className="md-records" role="group" aria-labelledby="md-records-h">
          <h3 className="lbl" id="md-records-h">
            Records for {shown.name}
          </h3>
          <p className="help">Add these where the domain is managed, then check again.</p>
          <DomainRecords records={shown.records} />
          {shown.records
            .filter((record) => record.status === "problem" && record.detail)
            .map((record) => (
              <p className="form-error" key={record.hostname}>
                {record.name}: {record.detail}
              </p>
            ))}
          <div className="md-actions">
            <button type="button" className="btn" disabled={pending} onClick={() => run(() => checkDomainAction(slug, shown.name, shown.id))}>
              Check again
            </button>
            {cloudflare && !shown.connected ? (
              <button type="button" className="btn" disabled={pending} onClick={() => run(() => addDomainRecordsAction(slug, shown.name, false, shown.id))}>
                Add the records for me
              </button>
            ) : null}
            {said?.conflicts?.length ? (
              <button type="button" className="btn" disabled={pending} onClick={() => run(() => addDomainRecordsAction(slug, shown.name, true, shown.id))}>
                Replace them with the new records
              </button>
            ) : null}
            <button
              type="button"
              className="btn"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Remove ${shown.name}? It stops showing your site.`)) run(() => removeDomainAction(slug, shown.id), () => setShowing(null));
              }}
            >
              Remove this domain
            </button>
          </div>
        </div>
      ) : null}

      {view.mayAdd && domains.length > 0 ? (
        <div className="md-add">
          <div>
            <label className="lbl" htmlFor="md-name">
              Another domain
            </label>
            <input
              id="md-name"
              className="field"
              type="text"
              placeholder="yourdomain.com"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                // Enter adds the domain. It does not save the whole page.
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (!pending) add();
              }}
              aria-invalid={said && !said.ok ? true : undefined}
              aria-describedby="md-status"
            />
          </div>
          <button type="button" className="btn" disabled={pending} onClick={add}>
            Add domain
          </button>
        </div>
      ) : null}
      <p role="status" id="md-status" className={said ? (said.ok ? "help" : "form-error") : "sr-only"}>
        {said?.message ?? ""}
      </p>
    </section>
  );
}

/** The whole site, or one chair's own page. The main address always shows the whole site. */
function Shows(props: { address: SiteAddressView; chairs: { memberId: string; name: string }[]; pending: boolean; onChange: (memberId: string) => void }) {
  const { address, chairs } = props;
  const chosen = address.showsMemberId;
  if (address.isMain) return <span className="cell-text">The whole site</span>;
  const missing = chosen && !chairs.some((chair) => chair.memberId === chosen);
  return (
    <>
      <select className="field" aria-label={`What ${address.name} shows`} value={chosen ?? ""} disabled={props.pending} onChange={(event) => props.onChange(event.target.value)}>
        <option value="">The whole site</option>
        {chairs.map((chair) => (
          <option key={chair.memberId} value={chair.memberId}>
            {chair.name}&apos;s page
          </option>
        ))}
        {missing ? <option value={chosen}>A chair without a page</option> : null}
      </select>
      {missing ? <div className="row-note">This chair has no page of their own now, so it shows the front page.</div> : null}
    </>
  );
}
