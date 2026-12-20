"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { formatDay } from "@/features/time/zones";
import { saveLogisticsAction } from "./actions";
import { IDLE, SelectField, StepActions, StepMessage, TextField } from "./parts";
import { CADENCE_LABEL, CADENCES, FIRST_MEETING, ORDINAL_LABEL, ORDINALS, WEEKDAY_LABEL, WEEKDAYS, type UsualMeeting } from "./rules";
import type { MeetingRow } from "./store";

/**
 * "When and where you meet": the site's time zone, how the group usually
 * meets, and a date for each group's next meeting. Each date gets a
 * meeting page, drafted with the usual times and place.
 */
export function LogisticsStep(props: {
  slug: string;
  timeZone: string;
  timeZones: { value: string; label: string }[];
  usual: UsualMeeting;
  rows: MeetingRow[];
  meetingTypes: { id: string; short: string }[];
  back: string | null;
  skip: string | null;
}) {
  const [state, formAction, pending] = useActionState(saveLogisticsAction.bind(null, props.slug), IDLE);
  const errors = state.errors ?? {};
  const [timeZone, setTimeZone] = useState(props.timeZone);
  const [usual, setUsual] = useState(props.usual);
  const set = <K extends keyof UsualMeeting>(name: K) => (value: string) => setUsual((current) => ({ ...current, [name]: value }));
  // Only the lines that ask for a date are sent: a page made elsewhere, and one visitors can already see, are left to their own screen.
  const asked = props.rows.filter((row) => !row.elsewhere && row.page?.status !== "published");
  const [dates, setDates] = useState<Record<string, string>>(() => Object.fromEntries(asked.map((row) => [row.ref, row.date])));
  const [firstType, setFirstType] = useState(props.rows.find((row) => row.ref === FIRST_MEETING)?.programId ?? "");

  const data = JSON.stringify({
    timeZone,
    cadence: usual.cadence,
    ordinal: usual.ordinal,
    weekday: usual.weekday,
    note: usual.note,
    startTime: usual.startTime,
    endTime: usual.endTime,
    venueName: usual.venueName,
    venueAddress: usual.venueAddress,
    meetings: asked.map((row) => ({ ref: row.ref, programId: row.ref === FIRST_MEETING ? firstType : "", date: dates[row.ref] ?? "" })),
  });
  const base = `/dashboard/${props.slug}/meetings`;

  return (
    <form action={formAction} className="gs-form" noValidate>
      <StepMessage state={state} />
      <input type="hidden" name="data" value={data} />

      <div className="fields" style={{ marginTop: 14 }}>
        <SelectField
          id="gs-zone"
          label="Your time zone"
          value={timeZone}
          onChange={setTimeZone}
          options={props.timeZones}
          wide
          help="Meeting times are written in this time zone, and the dates on your dashboard are shown in it."
          error={errors.timeZone}
        />
      </div>

      <section className="gs-part" aria-labelledby="gs-usual-h">
        <h3 className="gs-h3" id="gs-usual-h">
          Your usual meeting
        </h3>
        <p className="help">
          The meeting pages drafted from this step start with these times and this place. Leave anything empty that changes from month to month.
        </p>
        <div className="fields">
          <SelectField
            id="gs-cadence"
            label="How often you meet"
            value={usual.cadence}
            onChange={set("cadence")}
            empty="Choose"
            options={CADENCES.map((value) => ({ value, label: CADENCE_LABEL[value] }))}
            wide={usual.cadence !== "monthly"}
            error={errors.cadence}
          />
          {usual.cadence === "monthly" ? (
            <>
              <SelectField
                id="gs-ordinal"
                label="Which week"
                value={usual.ordinal}
                onChange={set("ordinal")}
                empty="Choose"
                options={ORDINALS.map((value) => ({ value, label: ORDINAL_LABEL[value] }))}
                error={errors.ordinal}
              />
              <SelectField
                id="gs-weekday"
                label="Which day"
                value={usual.weekday}
                onChange={set("weekday")}
                empty="Choose"
                options={WEEKDAYS.map((value) => ({ value, label: WEEKDAY_LABEL[value] }))}
                error={errors.weekday}
              />
            </>
          ) : null}
          {usual.cadence === "other" ? (
            <TextField
              id="gs-note"
              label="How the schedule works"
              value={usual.note}
              onChange={set("note")}
              maxLength={160}
              placeholder="For example: the Thursday after the first Monday"
              wide
              error={errors.note}
            />
          ) : null}
        </div>
        <div className="fields">
          <TextField id="gs-start" label="Usual start time" type="time" value={usual.startTime} onChange={set("startTime")} error={errors.startTime} />
          <TextField id="gs-end" label="Usual end time" type="time" value={usual.endTime} onChange={set("endTime")} error={errors.endTime} />
        </div>
        <div className="fields">
          <TextField id="gs-venue" label="Usual venue" value={usual.venueName} onChange={set("venueName")} maxLength={120} placeholder="For example: The Commerce Club" error={errors.venueName} />
          <TextField
            id="gs-venue-address"
            label="Venue address"
            value={usual.venueAddress}
            onChange={set("venueAddress")}
            maxLength={300}
            help="Kept on each meeting page. Guests see it only if you switch Location on for that page."
            error={errors.venueAddress}
          />
        </div>
      </section>

      <section className="gs-part" aria-labelledby="gs-next-h">
        <h3 className="gs-h3" id="gs-next-h">
          Your next meeting
        </h3>
        <p className="help">
          Give a date and a meeting page is drafted for it, with the form guests use to ask for a seat. Nobody sees the page until you publish it.
        </p>
        {props.rows.map((row, index) => {
          // A message is kept by the line's own name: the list may be different by the time it is shown.
          // One about what was typed (not a date at all) is named by its place among the lines sent.
          const sentAt = asked.indexOf(row);
          const dateError = errors[`meetings.${row.ref}.date`] ?? (sentAt >= 0 ? errors[`meetings.${sentAt}.date`] : undefined);
          const typeError = errors[`meetings.${row.ref}.programId`] ?? (sentAt >= 0 ? errors[`meetings.${sentAt}.programId`] : undefined);
          const id = `gs-m-${index}`;
          // A page that is already set up: one made elsewhere, or this line's own once visitors can see it.
          const standing = row.elsewhere ?? (row.page?.status === "published" ? { id: row.page.id, date: row.page.liveDate || row.date, status: "published" as const } : null);
          return (
            <div key={row.ref} className="gs-item">
              {standing ? (
                <>
                  <p className="gs-meeting-name">
                    {row.group || "Your next meeting"}
                    {row.type ? <span className="gs-meeting-type">{row.type}</span> : null}
                  </p>
                  <p className="prose">
                    {standing.date ? `A meeting page for ${formatDay(standing.date)}` : "A meeting page"} is already {standing.status === "published" ? "published" : "drafted"}.{" "}
                    <Link href={`${base}/${standing.id}`} aria-label={`Open that meeting page${row.group ? `, for ${row.group}` : ""}`}>
                      Open that meeting page
                    </Link>{" "}
                    to change it.
                  </p>
                </>
              ) : (
                <div className="gs-meeting">
                  {row.ref === FIRST_MEETING && !row.page ? (
                    <SelectField
                      id={`${id}-type`}
                      label="Meeting type"
                      value={firstType}
                      onChange={setFirstType}
                      options={props.meetingTypes.map((type) => ({ value: type.id, label: type.short }))}
                      error={typeError}
                    />
                  ) : (
                    // Once the page is drafted its type is settled: it is changed on the page itself.
                    <p className="gs-meeting-name">
                      {row.group || "Your next meeting"}
                      <span className="gs-meeting-type">{row.type}</span>
                    </p>
                  )}
                  <TextField
                    id={`${id}-date`}
                    label={row.group ? `Next meeting date for ${row.group}` : "Next meeting date"}
                    type="date"
                    value={dates[row.ref] ?? ""}
                    onChange={(date) => setDates((current) => ({ ...current, [row.ref]: date }))}
                    help={row.page ? "A meeting page is drafted for this date. Change the date and the page moves with it." : undefined}
                    error={dateError}
                  />
                </div>
              )}
            </div>
          );
        })}
      </section>

      <StepActions back={props.back} skip={props.skip} pending={pending} />
    </form>
  );
}
