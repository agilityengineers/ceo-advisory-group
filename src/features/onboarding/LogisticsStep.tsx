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
  // Only the lines that ask for a date are sent: a page made elsewhere is left to its own screen.
  const asked = props.rows.filter((row) => !row.elsewhere);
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
        <p className="help">Each new meeting page starts with these times and this place. Leave anything empty that changes from month to month.</p>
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
          const sentAt = asked.indexOf(row);
          const dateError = sentAt >= 0 ? errors[`meetings.${sentAt}.date`] : undefined;
          const typeError = sentAt >= 0 ? errors[`meetings.${sentAt}.programId`] : undefined;
          const id = `gs-m-${index}`;
          return (
            <div key={row.ref} className="gs-item">
              {row.elsewhere ? (
                <>
                  <p className="gs-meeting-name">
                    {row.group || "Your next meeting"}
                    {row.type ? <span className="gs-meeting-type">{row.type}</span> : null}
                  </p>
                  <p className="prose">
                    A meeting page for {formatDay(row.elsewhere.date)} is already {row.elsewhere.status === "published" ? "published" : "drafted"}.{" "}
                    <Link href={`${base}/${row.elsewhere.id}`}>Open that meeting page</Link>
                  </p>
                </>
              ) : (
                <div className="gs-meeting">
                  {row.ref === FIRST_MEETING ? (
                    <SelectField
                      id={`${id}-type`}
                      label="Meeting type"
                      value={firstType}
                      onChange={setFirstType}
                      options={props.meetingTypes.map((type) => ({ value: type.id, label: type.short }))}
                      error={typeError}
                    />
                  ) : (
                    <p className="gs-meeting-name">
                      {row.group}
                      <span className="gs-meeting-type">{row.type}</span>
                    </p>
                  )}
                  <TextField
                    id={`${id}-date`}
                    label={row.group ? `Next meeting date for ${row.group}` : "Next meeting date"}
                    type="date"
                    value={dates[row.ref] ?? ""}
                    onChange={(date) => setDates((current) => ({ ...current, [row.ref]: date }))}
                    help={row.page ? (row.page.status === "published" ? "This meeting page is published." : "A meeting page is drafted for this date.") : undefined}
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
