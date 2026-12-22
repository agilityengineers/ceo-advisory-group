"use client";

import { useState, useTransition } from "react";
import { PlusIcon } from "@/features/add-ons/icons";
import { CopyButton } from "@/ui/CopyButton";
import { Switch } from "@/ui/Switch";
import { addAddressAction, checkAddressAction, makeMainAddressAction, removeAddressAction, saveDashboardAction, switchDashboardAction, type DashboardResult } from "./actions";
import type { AddressView, DashboardView } from "./rules";

function AddressStatus({ address }: { address: AddressView }) {
  if (address.status === "connected") return <span className="pill pill-ok">Connected</span>;
  if (address.stage === "failed") return <span className="pill pill-warn">Needs attention</span>;
  return <span className="pill pill-warn">Not connected yet</span>;
}

/** What the switch does for visitors, as things stand. */
function shownNote(dashboard: DashboardView): string {
  if (!dashboard.published) return "Off until you publish the landing page.";
  if (!dashboard.on) return "Off. None of its addresses answers, whether it is connected or not.";
  const main = dashboard.addresses.find((address) => address.isMain);
  if (!main) return "On. Add an address for visitors to use.";
  return main.status === "connected" ? `On. Visitors see the landing page at ${main.hostname}.` : `On. Visitors see the landing page once ${main.hostname} is connected.`;
}

/** The records of one address, to add where its domain is kept. */
function Records(props: { address: AddressView; canRemove: boolean; pending: boolean; onCheck: () => void; onRemove: () => void }) {
  const { address } = props;
  return (
    <div className="db-records" id="db-records" role="group" aria-labelledby="db-records-h">
      <h3 id="db-records-h">Records for {address.hostname}</h3>
      {address.records.length === 0 ? (
        <p className="help">No records to show yet. Choose Check again to ask for them.</p>
      ) : (
        <>
          <p className="help">Add these where the domain&apos;s DNS is kept, then check again. In Cloudflare, set the CNAME to DNS only.</p>
          <div className="t-scroll" role="region" aria-label={`Records for ${address.hostname}`} tabIndex={0}>
            <table className="t db-table" style={{ minWidth: 560 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "14%" }}>
                    Type
                  </th>
                  <th scope="col" style={{ width: "36%" }}>
                    Name
                  </th>
                  <th scope="col">Value</th>
                </tr>
              </thead>
              <tbody>
                {address.records.map((record) => (
                  <tr key={`${record.type} ${record.name}`}>
                    <th scope="row">
                      <span className="row-title">{record.type}</span>
                    </th>
                    <td>
                      <div className="db-value">
                        <span>{record.name}</span>
                        <CopyButton value={record.name} label={`the name of the ${record.type} record`} />
                      </div>
                    </td>
                    <td>
                      <div className="db-value">
                        <span>{record.value}</span>
                        <CopyButton value={record.value} label={`the value of the ${record.type} record`} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {address.detail ? <p className="form-error">{address.detail}</p> : null}
      <div className="db-actions">
        <button type="button" className="btn" disabled={props.pending} onClick={props.onCheck}>
          Check again
        </button>
        {props.canRemove ? (
          <button type="button" className="btn" disabled={props.pending} onClick={props.onRemove}>
            Remove this address
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** "Name and addresses" of the open dashboard. */
export function NameAndAddresses({ dashboard }: { dashboard: DashboardView }) {
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<DashboardResult | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [showing, setShowing] = useState<string | null>(null);
  const main = dashboard.addresses.find((address) => address.isMain);
  const shown = dashboard.addresses.find((address) => address.id === showing);

  function run(work: () => Promise<DashboardResult>, then?: () => void) {
    setSaid(null);
    setErrors({});
    startTransition(async () => {
      const result = await work();
      // A message about one field shows beside it.
      if (result.errors) setErrors(result.errors);
      else setSaid(result);
      if (result.ok) then?.();
    });
  }

  function toggleRecords(address: AddressView) {
    if (showing === address.id) return setShowing(null);
    setShowing(address.id);
    setSaid(null);
    // The first time, the address is set up and its records are made.
    if (address.records.length === 0) run(() => checkAddressAction(dashboard.id, address.id));
  }

  const fieldError = (name: string) =>
    errors[name] ? (
      <p className="form-error" id={`db-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const invalid = (name: string) => ({ "aria-invalid": errors[name] ? true : undefined, "aria-describedby": errors[name] ? `db-${name}-error` : undefined });

  return (
    <section className="card db-card" aria-labelledby="db-addresses">
      <h2 className="h2" id="db-addresses">
        Name and addresses
      </h2>
      <p className="help db-help">
        The name is printed beside the logo everywhere on the page. Add each address in Cloudflare first, then here. One address is the main one. Every other address sends
        visitors on to it for good, so search engines see one site, not copies.
      </p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          run(() => saveDashboardAction(dashboard.id, { name: String(data.get("name") ?? ""), madeFor: String(data.get("madeFor") ?? "") }));
        }}
      >
        <div className="db-fields">
          <div>
            <label className="lbl" htmlFor="db-name">
              Dashboard name
            </label>
            <input id="db-name" name="name" className="field" type="text" maxLength={60} required defaultValue={dashboard.name} {...invalid("name")} />
            {fieldError("name")}
          </div>
          <div>
            <label className="lbl" htmlFor="db-madeFor">
              Made for
            </label>
            <input id="db-madeFor" name="madeFor" className="field" type="text" maxLength={120} defaultValue={dashboard.madeFor} {...invalid("madeFor")} />
            {fieldError("madeFor")}
          </div>
        </div>
        <div className="db-actions">
          <button type="submit" className="btn" disabled={pending}>
            Save name
          </button>
        </div>
      </form>

      {dashboard.addresses.length > 0 ? (
        <div className="t-scroll">
          <table className="t db-table" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "34%" }}>
                  Address
                </th>
                <th scope="col" style={{ width: "26%" }}>
                  Status
                </th>
                <th scope="col" style={{ width: "20%" }}>
                  Main address
                </th>
                <th scope="col" style={{ width: "20%" }}>
                  <span className="sr-only">Records</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {dashboard.addresses.map((address) => (
                <tr key={address.id} data-address={address.hostname}>
                  <th scope="row">
                    <div className="row-title">{address.hostname}</div>
                    {!address.isMain && main ? <div className="row-note">Will send visitors on to {main.hostname}</div> : null}
                  </th>
                  <td>
                    <AddressStatus address={address} />
                  </td>
                  <td>
                    {address.isMain ? (
                      <span className="pill pill-ok">Main</span>
                    ) : (
                      <button type="button" className="btn" disabled={pending} aria-label={`Make main: ${address.hostname}`} onClick={() => run(() => makeMainAddressAction(dashboard.id, address.id))}>
                        Make main
                      </button>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn"
                      disabled={pending}
                      aria-expanded={showing === address.id}
                      aria-controls={showing === address.id ? "db-records" : undefined}
                      aria-label={`${showing === address.id ? "Hide" : "Show"} records for ${address.hostname}`}
                      onClick={() => toggleRecords(address)}
                    >
                      {showing === address.id ? "Hide records" : "Show records"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="help">No address yet. The first one you add is the main one.</p>
      )}

      {shown ? (
        <Records
          address={shown}
          canRemove={!shown.isMain || dashboard.addresses.length === 1}
          pending={pending}
          onCheck={() => run(() => checkAddressAction(dashboard.id, shown.id))}
          onRemove={() => {
            if (!window.confirm(`Remove ${shown.hostname}? Visitors who use it will find nothing there.`)) return;
            run(
              () => removeAddressAction(dashboard.id, shown.id),
              () => setShowing(null),
            );
          }}
        />
      ) : null}

      {adding ? (
        <form
          noValidate
          style={{ marginTop: 14 }}
          onSubmit={(event) => {
            event.preventDefault();
            const typed = String(new FormData(event.currentTarget).get("address") ?? "");
            run(
              () => addAddressAction(dashboard.id, typed),
              () => setAdding(false),
            );
          }}
        >
          <label className="lbl" htmlFor="db-address">
            New address
          </label>
          <input
            id="db-address"
            name="address"
            className="field"
            style={{ maxWidth: 420 }}
            type="text"
            maxLength={300}
            placeholder="chair-dashboard.com"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            required
            {...invalid("address")}
          />
          {fieldError("address")}
          <div className="db-actions">
            <button type="submit" className="btn btn-primary" disabled={pending}>
              Add address
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAdding(false);
                setErrors({});
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="db-actions">
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <PlusIcon /> Add an address
          </button>
        </div>
      )}
      {dashboard.later ? null : (
        <div className="db-row db-shown">
          <div className="db-row-text">
            <div className="row-title">Show this dashboard to visitors</div>
            <div className="row-note">{shownNote(dashboard)}</div>
          </div>
          <Switch label="Show this dashboard to visitors" checked={dashboard.on} disabled={!dashboard.published} onChange={(on) => switchDashboardAction(dashboard.id, on)} />
        </div>
      )}
      <div role="status">{said ? <div className={said.ok ? "notice" : "notice notice-error"}>{said.message}</div> : null}</div>
    </section>
  );
}
