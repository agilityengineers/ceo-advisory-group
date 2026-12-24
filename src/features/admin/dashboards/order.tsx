"use client";

import { useLayoutEffect, useRef, useState } from "react";

type Item<T extends string> = { id: T; name: string };

/**
 * Moving the rows of a list up and down with arrows: the new order goes to
 * `onOrder`, the move is spoken, and the keyboard stays on the row that moved.
 */
export function useOrder<T extends string>(items: Item<T>[], onOrder: (ids: T[]) => void) {
  const [spoken, setSpoken] = useState("");
  const list = useRef<HTMLElement | null>(null);
  /** The arrow that gets the keyboard back once its row has moved. */
  const refocus = useRef<{ id: T; to: "up" | "down" } | null>(null);

  // In the same step as the move, so the keyboard is back before anything else can be pressed.
  useLayoutEffect(() => {
    const last = refocus.current;
    if (!last) return;
    refocus.current = null;
    const arrows = [...(list.current?.querySelectorAll<HTMLButtonElement>(`[data-arrow^="${last.id} "]`) ?? [])];
    // At the end of the list that arrow has nowhere to go, so the other one takes over.
    (arrows.find((arrow) => arrow.dataset.arrow === `${last.id} ${last.to}` && !arrow.disabled) ?? arrows.find((arrow) => !arrow.disabled))?.focus();
  });

  function move(index: number, to: "up" | "down") {
    const target = index + (to === "up" ? -1 : 1);
    const ids = items.map((item) => item.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    refocus.current = { id: items[index].id, to };
    setSpoken(`${items[index].name} moved to position ${target + 1} of ${items.length}.`);
    onOrder(ids);
  }

  const attach = (element: HTMLElement | null) => {
    list.current = element;
  };
  return { attach, move, spoken };
}

export function Arrows<T extends string>({ item, index, count, move }: { item: Item<T>; index: number; count: number; move: (index: number, to: "up" | "down") => void }) {
  return (
    <span className="db-arrows">
      {(["up", "down"] as const).map((to) => (
        <button
          key={to}
          type="button"
          className="iconbtn"
          data-arrow={`${item.id} ${to}`}
          aria-label={`Move ${item.name} ${to}`}
          disabled={index === (to === "up" ? 0 : count - 1)}
          onClick={() => move(index, to)}
        >
          <Chevron up={to === "up"} />
        </button>
      ))}
    </span>
  );
}

const Chevron = ({ up }: { up: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
  </svg>
);
