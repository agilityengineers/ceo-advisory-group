import { internalNameProblem, movingNote } from "./rules";

type Props = {
  /** The id the address field's aria-describedby names, for the warning about an internal group name. */
  id: string;
  /** The address as the chair has it now. */
  slug: string;
  /** The address visitors use today, or empty when the page is not published. */
  liveSlug: string;
  /** The site's address, shown before the page name. */
  address: string;
  /** "meetings", "events" or "for". */
  folder: string;
  /** The server already marked the address: its message is shown instead. */
  marked: boolean;
};

/** The id to add to the address field's aria-describedby, while the warning shows. */
export function addressWarningId(props: Pick<Props, "id" | "slug" | "marked">): string | undefined {
  return !props.marked && internalNameProblem(props.slug) ? props.id : undefined;
}

/**
 * What a chair is told under a page's address while they change it: that
 * it names a group internally, and, for a page visitors can see, that the
 * links already shared will change and the old address will lead to the
 * new one.
 */
export function AddressNotes(props: Props) {
  const internal = props.marked ? null : internalNameProblem(props.slug);
  const moving = props.liveSlug && props.slug && props.slug !== props.liveSlug;
  return (
    <>
      {internal ? (
        <p className="form-error" id={props.id}>
          {internal}
        </p>
      ) : null}
      {moving ? (
        <p className="note note-warn" role="status">
          {movingNote({ address: props.address, liveSlug: props.liveSlug, folder: props.folder })}
        </p>
      ) : null}
    </>
  );
}
