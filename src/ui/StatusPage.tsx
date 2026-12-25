import Link from "next/link";
import { PLATFORM } from "@/features/platform/identity";

/**
 * "Page not found" and "Something went wrong", in the platform's look:
 * the same card of words and one clear button as the app's front door.
 * Plain words only; never an error's own text, and never a stack trace.
 */
export function StatusPage(props: {
  title: string;
  text: string;
  /** The platform's logo, on the app's own address. A chair's site shows none. */
  logo?: boolean;
  /** Where the button leads. */
  home: { href: string; label: string };
  /** For an error: a button that asks for the page again. */
  retry?: () => void;
  /** Inside the dashboard, whose frame already holds the page's main part. */
  inside?: boolean;
}) {
  const Frame = props.inside ? "div" : "main";
  return (
    <Frame id={props.inside ? undefined : "main"} className={props.inside ? "status-page status-inside" : "status-page"}>
      {props.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="status-logo" src={PLATFORM.logo} alt="" />
      ) : null}
      <h1 className="status-title">{props.title}</h1>
      <p className="status-text">{props.text}</p>
      <p className="status-actions">
        {props.retry ? (
          <button type="button" className="status-button" onClick={props.retry}>
            Try again
          </button>
        ) : null}
        <Link href={props.home.href} className={props.retry ? "status-link" : "status-button"}>
          {props.home.label}
        </Link>
      </p>
    </Frame>
  );
}
