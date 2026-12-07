import type { SubscriptionPlan } from '../types/domain.js';

export const TEST_MODE_NOTICE =
  'Test Mode: No real money will be deducted. This payment is only for testing the application.';

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlan[] = [
  {
    planId: 'starter_monthly',
    name: 'Placement Pro Monthly',
    durationDays: 30,
    amountPaise: 19900,
    currency: 'INR',
    description: 'Monthly premium toolkit for active placement season candidates.',
    features: [
      'Priority drive eligibility alerts via email & WebSocket',
      'Resume readiness checklist & verified document vault',
      'Instant interview schedule & offer status notifications'
    ]
  },
  {
    planId: 'pro_semester',
    name: 'Placement Pro Semester',
    durationDays: 180,
    amountPaise: 49900,
    currency: 'INR',
    description: 'Full 6-month placement cycle coverage from pre-placement talks to final offers.',
    features: [
      'Everything in Placement Pro Monthly',
      'Full 180-day placement cycle coverage across drives',
      'Verified offer letter history & priority TPO support'
    ]
  },
  {
    planId: 'campus_annual',
    name: 'Campus Placement Suite Annual',
    durationDays: 365,
    amountPaise: 99900,
    currency: 'INR',
    description: 'Year-round placement analytics, priority tracking, and verified portfolio.',
    features: [
      'Full 365-day unrestricted platform subscription',
      'Priority interview round reminders & offer archive',
      'Dedicated placement tracking across internship & FTE drives'
    ]
  }
];

export function getSubscriptionPlanById(planId: string): SubscriptionPlan | undefined {
  return SUBSCRIPTION_PLANS.find((p) => p.planId === planId);
}
