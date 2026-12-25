"use client";

import { LayoutGrid, Rows3 } from "lucide-react";
import clsx from "clsx";

export type EventView = "grid" | "list";

export function parseEventView(value: string | null): EventView {
  return value === "list" ? "list" : "grid";
}

const VIEW_OPTIONS: { value: EventView, label: string, icon: React.ReactNode }[] = [
  { value: "grid", label: "Grid view", icon: <LayoutGrid size={18} aria-hidden="true" /> },
  { value: "list", label: "List view", icon: <Rows3 size={18} aria-hidden="true" /> },
];

export function EventViewToggle({ value, onChange }: { value: EventView, onChange: (view: EventView) => void }) {
  return (
    <div role="group" aria-label="Event layout" className="flex items-center gap-1">
      {VIEW_OPTIONS.map(option => (
        <button
          key={option.value}
          onClick={() => onChange(option.value)}
          aria-label={option.label}
          aria-pressed={value === option.value}
          title={option.label}
          className={clsx(
            "p-1.5 rounded-md hover:cursor-pointer hover:bg-bg-tertiary transition-colors duration-200",
            value === option.value ? "bg-bg-tertiary text-text-primary" : "text-text-secondary"
          )}
        >
          {option.icon}
        </button>
      ))}
    </div>
  )
}
