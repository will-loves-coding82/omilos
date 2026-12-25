"use client";

import { Show } from "@clerk/nextjs";
import { SubscriptionDetailsButton, usePlans, useSubscription } from "@clerk/nextjs/experimental";
import { Check } from "lucide-react";

// Billing is a Clerk public beta, so these components come from the experimental entry point
export function SubscriptionPlan() {
  const { data: subscription, isLoading: isSubscriptionLoading, error } = useSubscription();
  // The plan on a subscription item comes back without its features, so they're read from the plans list instead
  const { data: plans, isLoading: isPlansLoading } = usePlans({ for: "user", pageSize: 50 });

  // A subscription can hold ended or upcoming items alongside the one in effect
  const items = subscription?.subscriptionItems ?? [];
  const currentItem = items.find(i => i.status === "active" || i.status === "past_due") ?? items[0];

  const planFeatures = plans.find(p => p.id === currentItem?.plan.id)?.features;
  const features = planFeatures?.length ? planFeatures : currentItem?.plan.features ?? [];
  const isLoading = isSubscriptionLoading || (isPlansLoading && features.length === 0);

  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-4">
        <h2 className="text-md font-medium text-text-secondary">Subscription plan</h2>
        {currentItem && (
          <Show when="signed-in">
            <SubscriptionDetailsButton>
              <button className="bg-button-primary hover:bg-button-primary/85 hover:cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium text-text-inverse dark:border dark:border-border-primary">
                View plan
              </button>
            </SubscriptionDetailsButton>
          </Show>
        )}
      </header>

      {isLoading ? (
        <PlanSkeleton />
      ) : error ? (
        <PlanMessage>We couldn&apos;t load your subscription. Refresh the page to try again.</PlanMessage>
      ) : !currentItem ? (
        <PlanMessage>You don&apos;t have a plan yet.</PlanMessage>
      ) : (
        <div className="flex flex-col rounded-xl border border-border-primary shadow-sm overflow-hidden">
          <div className="flex items-center justify-between gap-4 bg-bg-secondary px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <p className="text-md font-medium text-text-primary truncate">{currentItem.plan.name}</p>
              {currentItem.status === "past_due" && (
                <span className="shrink-0 rounded-md bg-bg-danger/15 px-2 py-0.5 text-xs font-medium text-text-danger">Past due</span>
              )}
            </div>
            <p className="shrink-0 text-md font-medium text-text-primary">
              {formatPlanPrice(currentItem.plan, currentItem.planPeriod)}
            </p>
          </div>

          {features.length > 0 ? (
            <ul className="flex flex-col gap-4 px-4 py-5">
              {features.map(feature => (
                <li key={feature.id} className="flex items-start gap-2">
                  <Check size={16} className="mt-0.5 shrink-0 text-text-success" aria-hidden="true" />
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <p className="text-sm text-text-primary">{feature.name}</p>
                    {feature.description && <p className="text-sm text-text-secondary">{feature.description}</p>}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-5 text-sm text-text-secondary">This plan doesn&apos;t list any features.</p>
          )}
        </div>
      )}
    </section>
  )
}

type PlanPricing = {
  fee: { amountFormatted: string, currencySymbol: string } | null,
  annualFee: { amountFormatted: string, currencySymbol: string } | null,
}

function formatPlanPrice(plan: PlanPricing, period: "month" | "annual") {
  const fee = period === "annual" ? plan.annualFee : plan.fee;
  if (!fee) return "Free";
  return `${fee.currencySymbol}${fee.amountFormatted} / ${period === "annual" ? "yr" : "mo"}`;
}

function PlanMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border-primary px-4 py-5 text-sm text-text-secondary">
      {children}
    </div>
  )
}

function PlanSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading subscription" className="flex flex-col rounded-xl border border-border-primary overflow-hidden">
      <div className="flex items-center justify-between bg-bg-secondary px-4 py-3">
        <div className="h-5 w-24 animate-pulse rounded-md bg-bg-skeleton" />
        <div className="h-5 w-16 animate-pulse rounded-md bg-bg-skeleton" />
      </div>
      <div className="flex flex-col gap-4 px-4 py-5">
        <div className="h-4 w-48 animate-pulse rounded-md bg-bg-skeleton" />
        <div className="h-4 w-56 animate-pulse rounded-md bg-bg-skeleton" />
        <div className="h-4 w-44 animate-pulse rounded-md bg-bg-skeleton" />
      </div>
    </div>
  )
}
