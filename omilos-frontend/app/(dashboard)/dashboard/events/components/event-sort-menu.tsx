"use client";

import { Listbox, ListboxButton, ListboxOption, ListboxOptions } from "@headlessui/react";
import { ArrowUpDown, CheckIcon } from "lucide-react";
import clsx from "clsx";
import { EventSort, SORT_OPTIONS } from "./event-filters";

type EventSortMenuProps = {
  value: EventSort;
  onChange: (value: EventSort) => void;
};

export function EventSortMenu({ value, onChange }: EventSortMenuProps) {
  return (
    <Listbox value={value} onChange={onChange}>
      <ListboxButton
        aria-label="Sort events"
        className={clsx(
          "flex items-center gap-2 rounded-md bg-bg-secondary px-4 py-2 text-sm font-medium text-text-secondary hover:cursor-pointer hover:bg-bg-tertiary data-open:bg-bg-tertiary",
          "focus:not-data-focus:outline-none data-focus:outline-2 data-focus:outline-bg-info"
        )}
      >
        Sort
      </ListboxButton>
      <ListboxOptions
        anchor="bottom start"
        transition
        className={clsx(
          "w-48 text-sm rounded-lg bg-bg-secondary border-1 border-border-primary [--anchor-gap:--spacing(1)] focus:outline-none z-20",
          "transition duration-100 ease-in data-leave:data-closed:opacity-0"
        )}
      >
        {SORT_OPTIONS.map((option) => (
          <ListboxOption
            key={option.value}
            value={option.value}
            className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary"
          >
            <CheckIcon className="invisible size-4 group-data-selected:visible" />
            {option.label}
          </ListboxOption>
        ))}
      </ListboxOptions>
    </Listbox>
  );
}
