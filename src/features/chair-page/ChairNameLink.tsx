import { Fragment, type ReactNode } from "react";
import type { ChairLink } from "./links";
import "./chair-link.css";

/**
 * A chair's name as a site prints it. When the chair has somewhere for
 * "About the chair" to go (see `chairLink`), the name is that link: their
 * own chair page, or their page on vistage.com in a new tab. Otherwise it
 * is plain text.
 */
export function ChairNameLink(props: { name: string; about: ChairLink | null | undefined }) {
  const { name, about } = props;
  if (!about) return <>{name}</>;
  if (!about.external) {
    return (
      <a className="chair-link" href={about.href}>
        {name}
      </a>
    );
  }
  return (
    <a className="chair-link" href={about.href} target="_blank" rel="noopener">
      {name}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * Something beside the name that leads to the same place: the chair's
 * round photo, or an "About Ann" link. It follows `chairLink` exactly as
 * the name does, and with nowhere to go it is left out.
 *
 * `quiet` is for a photo that sits next to the linked name: it can be
 * pressed, but a keyboard or a screen reader meets the link once, on the
 * name.
 */
export function ChairAboutLink(props: { about: ChairLink | null | undefined; className?: string; quiet?: boolean; children: ReactNode }) {
  const { about } = props;
  if (!about) return null;
  const hush = props.quiet ? { tabIndex: -1, "aria-hidden": true as const } : {};
  if (!about.external) {
    return (
      <a className={props.className} href={about.href} {...hush}>
        {props.children}
      </a>
    );
  }
  return (
    <a className={props.className} href={about.href} target="_blank" rel="noopener" {...hush}>
      {props.children}
      {props.quiet ? null : <span className="sr-only"> (opens in a new tab)</span>}
    </a>
  );
}

/** One chair's name, or two joined as "Ann Lee & Ben Ray", each with its own link. */
export function ChairNames(props: { chairs: { name: string; about?: ChairLink | null }[] }) {
  return (
    <>
      {props.chairs.map((chair, index) => (
        <Fragment key={chair.name}>
          {index > 0 ? " & " : null}
          <ChairNameLink name={chair.name} about={chair.about} />
        </Fragment>
      ))}
    </>
  );
}
