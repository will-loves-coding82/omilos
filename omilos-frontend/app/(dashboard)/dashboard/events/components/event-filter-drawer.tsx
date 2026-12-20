"use client";

import type { ReactNode } from "react";
import {
  Checkbox,
  Dialog,
  DialogBackdrop,
  DialogPanel,
  Disclosure,
  DisclosureButton,
  DisclosurePanel,
  Field,
  Label,
} from "@headlessui/react";
import { CheckIcon, ChevronDownIcon, X } from "lucide-react";
import clsx from "clsx";
import { useIsDesktop } from "@/app/hooks/use-is-desktop";
import {
  countActiveFilters,
  EMPTY_FILTERS,
  EventFilters,
  MEMBER_RANGE_OPTIONS,
  OWNERSHIP_OPTIONS,
} from "./event-filters";

type EventFilterDrawerProps = {
  id: string;
  isOpen: boolean;
  onClose: () => void;
  filters: EventFilters;
  onChange: (filters: EventFilters) => void;
};

/**
 * Desktop: sits beside the events and animates its width, so the events resize to make room.
 * Mobile: a full-screen sheet that slides in from the left, on top of the page.
 */
export function EventFilterDrawer({ id, isOpen, onClose, filters, onChange }: EventFilterDrawerProps) {
  const isDesktop = useIsDesktop();
  const content = <FilterContent filters={filters} onChange={onChange} onClose={onClose} />;

  return (
    <>
      {/* inert keeps the closed drawer's controls out of the tab order and hidden from screen readers */}
      <aside
        id={id}
        aria-label="Event filters"
        inert={!isOpen}
        className={clsx(
          "hidden md:block h-full shrink-0 overflow-hidden transition-[width] duration-300",
          isOpen ? "w-[280px]" : "w-0"
        )}
      >
        {/* Fixed width, so the content is revealed instead of reflowing as the drawer opens */}
        <div className="h-full w-[280px] border-r border-border-primary bg-bg-primary">{content}</div>
      </aside>

      <Dialog open={isOpen && !isDesktop} onClose={onClose} aria-label="Event filters" className="relative z-50">
        <DialogBackdrop transition className="fixed inset-0 bg-black/60 transition-opacity duration-300 data-closed:opacity-0" />
        <DialogPanel
          transition
          className="fixed inset-0 bg-bg-primary transition-transform duration-300 data-closed:-translate-x-full"
        >
          {content}
        </DialogPanel>
      </Dialog>
    </>
  );
}

type FilterContentProps = {
  filters: EventFilters;
  onChange: (filters: EventFilters) => void;
  onClose: () => void;
};

function FilterContent({ filters, onChange, onClose }: FilterContentProps) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center justify-between p-4">
        <h2 className="text-xl font-medium">Filters</h2>
        <button onClick={onClose} aria-label="Close filters" className="hover:cursor-pointer hover:bg-bg-tertiary bg-bg-secondary rounded-md p-2 w-fit h-fit"><X strokeWidth={3} size={16} /></button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        <FilterSection title="Member count">
          <CheckboxGroup
            options={MEMBER_RANGE_OPTIONS}
            selected={filters.memberCount}
            onChange={(memberCount) => onChange({ ...filters, memberCount })}
          />
        </FilterSection>

        <FilterSection title="Ownership">
          <CheckboxGroup
            options={OWNERSHIP_OPTIONS}
            selected={filters.ownership}
            onChange={(ownership) => onChange({ ...filters, ownership })}
          />
        </FilterSection>
      </div>

      <footer className="shrink-0 p-4">
        <button
          onClick={() => onChange(EMPTY_FILTERS)}
          disabled={countActiveFilters(filters) === 0}
          className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer w-full py-2 text-sm px-4 rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Clear all
        </button>
      </footer>
    </div>
  );
}

function FilterSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Disclosure as="section" defaultOpen className="border-t border-border-primary py-4">
      <DisclosureButton
        className={clsx(
          "group flex w-full items-center justify-between rounded-md font-medium text-text-primary hover:cursor-pointer",
          "focus:not-data-focus:outline-none data-focus:outline-2 data-focus:outline-bg-info"
        )}
      >
        {title}
        <ChevronDownIcon className="size-4 text-text-secondary transition-transform duration-200 group-data-open:rotate-180" aria-hidden="true" />
      </DisclosureButton>
      <DisclosurePanel role="group" aria-label={title} className="flex flex-col gap-3 pt-4">
        {children}
      </DisclosurePanel>
    </Disclosure>
  );
}

type CheckboxGroupProps<T extends string> = {
  options: { value: T; label: string }[];
  selected: T[];
  onChange: (selected: T[]) => void;
};

function CheckboxGroup<T extends string>({ options, selected, onChange }: CheckboxGroupProps<T>) {
  return options.map((option) => (
    <Field key={option.value} className="flex items-center gap-3">
      <Checkbox
        checked={selected.includes(option.value)}
        onChange={(checked) =>
          onChange(checked ? [...selected, option.value] : selected.filter(v => v !== option.value))
        }
        className={clsx(
          "group flex size-5 shrink-0 items-center justify-center rounded border-1 border-text-secondary/60 hover:cursor-pointer",
          "data-checked:border-bg-info data-checked:bg-bg-info",
          "focus:not-data-focus:outline-none data-focus:outline-2 data-focus:outline-offset-2 data-focus:outline-bg-info"
        )}
      >
        <CheckIcon strokeWidth={3} className="invisible size-3.5 text-white group-data-checked:visible" />
      </Checkbox>
      <Label className="flex-1 select-none text-sm text-text-primary hover:cursor-pointer">{option.label}</Label>
    </Field>
  ));
}
