/** Mirrors supabase/schema.sql. */

export type ListKind =
  | "service_category"
  | "inquiry_source"
  | "zone"
  | "vehicle_type"
  | "partnership_status"
  | "partnership_tier"
  | "conversation_outcome"
  | "contact_role";

// The status list, labels and closed flags live in the job_statuses table
// (migration 062), and the app reads them from there (src/lib/job-statuses.ts).
// These codes are only the names the app compares a status against.
export type JobStatus = string;

/** Closed: the job is finished or ended and needs no scheduled next step. */
export const CLOSED_JOB_STATUSES = ["Completed", "Cancelled", "Lost", "Rejected"] as const;

export function isJobOpen(status: string): boolean {
  return !(CLOSED_JOB_STATUSES as readonly string[]).includes(status);
}

/**
 * Statuses where the customer has accepted the quote but no deposit is paid yet.
 * A price change here puts the job back to Quoted so the customer accepts again.
 * After the deposit is paid (Booked on), price changes flow into the balance instead.
 */
export const QUOTE_RESET_STATUSES = ["Quote accepted", "Assigned", "Pending deposit"] as const;

export function changeResetsQuote(status: string | null | undefined): boolean {
  return (QUOTE_RESET_STATUSES as readonly string[]).includes(status ?? "");
}

export const CUSTOMER_TYPES = ["Residential", "Commercial"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const ENTITY_STATUSES = ["Active", "Inactive"] as const;
export type EntityStatus = (typeof ENTITY_STATUSES)[number];

export const AUDIENCES = ["Customer", "Worker"] as const;
export type Audience = (typeof AUDIENCES)[number];

export type ListItem = {
  id: string;
  kind: ListKind;
  name: string;
  description: string | null;
  /** conversation_outcome only: cards handed over when this outcome is picked. */
  default_cards: number | null;
  /** conversation_outcome only: pre-fills a conversation's intent level when this outcome is picked. */
  default_intent_level: number | null;
  /** service_category only: pre-fills a job's Details when this category is picked and Details is empty. */
  details_template: string | null;
  sort_order: number;
  archived: boolean;
};

export type Settings = {
  id: boolean;
  default_pos_fee_percent: number;
  /** Dispatcher commission: a flat percent of worker payout. Fixed for every job. */
  default_commission_percent: number;
  /** Percent held back when transferring a worker's calculated pay to them — the real cost of moving the money. */
  transfer_fee_percent: number;
  /** Real-world deduction (e.g. card processing) taken before an invoice amount is actually deposited — feeds the real commission calculation. */
  deposit_fee_percent: number;
  monthly_jobs_goal: number;
  daily_inquiries_goal: number;
  daily_partnerships_goal: number;
  /** 0=Sunday..6=Saturday. The home screen's "Next payout" sums commission from this weekday through today. */
  pay_period_start_day: number;
  /** Work Face to Face: conversations-per-day target. Resets with the calendar day. */
  face_to_face_daily_goal: number;
  /** Day offsets behind the next-action quick-pick buttons, e.g. [1,3,7,30]. */
  next_action_presets: number[];
  /** Per-token color overrides from the Appearance settings screen. Empty object = shipped defaults. */
  theme_overrides: Record<string, string>;
};

export type MessageTemplate = {
  id: string;
  template_name: string;
  audience: Audience;
  body: string;
  sort_order: number;
};

export type Entity = {
  id: string;
  entity_name: string;
  roster_size: number;
  /** individual, crew or vendor (migration 038). Null: derive from roster_size. */
  entity_kind?: "individual" | "crew" | "vendor" | null;
  worker_names: string[];
  poc_name: string | null;
  poc_phone: string | null;
  poc_email: string | null;
  status: EntityStatus;
  zone_id: string | null;
  vehicle_type_ids: string[];
  ic_agreement_link: string | null;
  photo_id_link: string | null;
  equipment_photos_link: string | null;
  reliability_notes: string | null;
  notes: string | null;
  /** The worker login linked to this roster entry. Null until the Local Admin creates one. */
  profile_id: string | null;
  created_at: string;
};

export type EntityReference = {
  id: string;
  entity_id: string;
  reference_name: string | null;
  reference_phone: string | null;
  service_category_id: string | null;
  verified: boolean;
  sort_order: number;
};

export type EntityRate = {
  id: string;
  entity_id: string;
  service_category_id: string;
  regular_rate: number;
  travel_rate: number;
};

export type EntityFee = {
  id: string;
  entity_id: string;
  fee_name: string | null;
  description: string | null;
  amount: number;
  sort_order: number;
};

export type EntityEquipment = {
  id: string;
  entity_id: string;
  item_name: string | null;
  quantity: number;
  notes: string | null;
  sort_order: number;
};

/** Backs the autocomplete on the entity Equipment section. Editable in Settings. */
export type EquipmentPreset = {
  id: string;
  item_name: string;
  default_note: string | null;
  category: string;
  sort_order: number;
  archived: boolean;
};

export type EntityFull = Entity & {
  entity_references: EntityReference[];
  entity_rates: EntityRate[];
  entity_fees: EntityFee[];
  entity_equipment: EntityEquipment[];
};

export type Partnership = {
  id: string;
  business_name: string;
  address: string | null;
  zone_id: string | null;
  status_id: string | null;
  tier_id: string | null;
  last_contact: string | null;
  /**
   * The booked callback. Supersedes follow_up_days, which was an offset from
   * last_contact and so moved every time contact was logged.
   */
  follow_up_at: string | null;
  follow_up_note: string | null;
  follow_up_kind: FollowUpKind;
  /** Retained so 022 stays reversible; nothing reads it any more. */
  follow_up_days: number | null;
  /** Stamped once, the first time status ever entered that stage. Never overwritten afterward. */
  developing_at: string | null;
  mature_at: string | null;
  notes: string | null;
  /** Marked important by hand. Stage and tier say what a partnership is; this says whether it matters. */
  starred: boolean;
  created_at: string;
};

/** A person. Lives on its own so a stack of cards can be segmented by role. */
export type Contact = {
  id: string;
  partnership_id: string | null;
  name: string;
  role_id: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
  source: string | null;
  notes: string | null;
  email_opt_out: boolean;
  last_emailed_at: string | null;
  created_at: string;
};

export type Campaign = {
  id: string;
  name: string;
  short_name: string | null;
  description: string | null;
  target: number;
  active: boolean;
  sort_order: number;
};

/** One business carrying campaign material, with its own restock clock. */
export type CampaignPlacement = {
  id: string;
  campaign_id: string;
  partnership_id: string;
  location: string | null;
  placed_on: string;
  last_restock_on: string | null;
  restock_interval_days: number;
  cards_left: number | null;
  removed_on: string | null;
  notes: string | null;
};

/**
 * A restock is not a kind of its own: it is a visit to a business that
 * happens to have a stack. Two kinds for one event meant two queues and
 * two lists. Collapsed in 029.
 */
export const ACTIVITY_KINDS = ["call", "text", "email", "visit", "note"] as const;

/**
 * What can be booked as a next action. Narrower than ACTIVITY_KINDS: a note
 * is not something you schedule, and a restock is driven by its placement's
 * own cadence rather than booked by hand.
 */
export const FOLLOW_UP_KINDS = ["call", "visit", "text", "email"] as const;
export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];

/** Verb for the card heading, so it never reads "Call back on" for a visit. */
export const FOLLOW_UP_LABELS: Record<FollowUpKind, { noun: string; when: string }> = {
  call:  { noun: "Call",  when: "Call back on" },
  visit: { noun: "Visit", when: "Visit on" },
  text:  { noun: "Text",  when: "Text on" },
  email: { noun: "Email", when: "Email on" },
};
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Shared history for partnerships and jobs. Exactly one parent is ever set. */
export type Activity = {
  id: string;
  partnership_id: string | null;
  job_id: string | null;
  contact_id: string | null;
  kind: ActivityKind;
  outcome: string | null;
  note: string | null;
  occurred_at: string;
  /** Cards left at the business on this visit. */
  cards_dropped: number | null;
  /** Cards still sitting there on arrival — the restock observation. */
  cards_found: number | null;
  created_at: string;
};

/** A batch of cards collected from the printer. The ledger's income side. */
export type CardReceipt = {
  id: string;
  received_on: string;
  /** For a receipt, how many arrived. For a count, the signed correction. */
  quantity: number;
  /** 'receipt' is a batch collected; 'count' is a stock count that corrects the balance. */
  kind: "receipt" | "count";
  /** The figure counted, on a count row. Null on a receipt. */
  counted_total: number | null;
  source: string | null;
  note: string | null;
  created_at: string;
};

export type Job = {
  id: string;
  job_id: string;
  /** This job's commission %: its dispatcher's, or the company default (migration 076). */
  commission_percent_snapshot: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  /** Where the deposit and balance pay links are emailed. Kept on the job, like the phone. */
  customer_email: string | null;
  customer_type: CustomerType | null;
  service_category_id: string | null;
  inquiry_source_id: string | null;
  partnership_id: string | null;
  zone_id: string | null;
  status: JobStatus;
  date_of_invoice: string | null;
  /** Trigger-maintained mirror of confirmed_arrival_date/time (once Booked) or the earliest arrival window. */
  arrival_date: string | null;
  arrival_time: string | null;
  /** The dispatcher's specific, confirmed schedule once the job is Booked. */
  confirmed_arrival_date: string | null;
  confirmed_arrival_time: string | null;
  estimated_duration_minutes: number | null;
  addresses: string[];
  /** Real amount paid through Square. Set by the payment webhook from confirmed payments; not edited by hand. */
  total_invoice_paid: number;
  pos_fee_percent: number;
  total_worker_payout_override: number | null;
  invoice_ref: string | null;
  notes: string | null;
  /** Separate from notes — meant for message templates via {{details}}. */
  details: string | null;
  /** When the dispatcher needs to call this lead back. Null means it doesn't show up anywhere. */
  follow_up_at: string | null;
  /** Why — chasing a deposit and confirming arrival are different calls. */
  follow_up_note: string | null;
  follow_up_kind: FollowUpKind;
  /**
   * Handed straight to a worker: a real job that still needs following up,
   * but no money passes through the dispatcher. job_financials zeroes every
   * figure for these; the underlying columns are left alone so unticking it
   * restores them.
   */
  direct_to_worker: boolean;
  /** How many entities (seats) the job needs. */
  seats_needed: number;
  /** Quoted pay per entity: fixed = flat price, estimate = hourly. Null until set. */
  quote_type: "fixed" | "estimate" | null;
  quote_fixed_total: number | null;
  quote_hourly_rate: number | null;
  quote_min_hours: number | null;
  quote_est_hours: number | null;
  /** Set while the job is on the open board (Quote accepted, seats open). */
  queued_at: string | null;
  /** Trigger-maintained: stamped the moment status becomes Completed, cleared if it moves back out. */
  completed_at: string | null;
  created_at: string;
};

export type JobWorkerFee = {
  id: string;
  job_worker_id: string;
  description: string | null;
  amount: number;
  sort_order: number;
};

export type JobWorker = {
  id: string;
  job_id: string;
  entity_id: string | null;
  regular_hours: number;
  regular_rate: number;
  travel_hours: number;
  travel_rate: number;
  total_pay_override: number | null;
  /** hourly = hours × rate; flat = flat_pay. Fees are added either way. */
  pay_type: "hourly" | "flat";
  flat_pay: number | null;
  /** Set when the seat was given back or the worker taken off after the job started. Not on the crew. */
  released_at: string | null;
  /** How the seat was filled: offer, queue (open board), manual (hand pick) or vendor. */
  assigned_via: "offer" | "queue" | "manual" | "vendor" | null;
  /** Whose phone/name a template uses for {{poc_name}}/{{poc_phone}} when no specific recipient is targeted. */
  is_leader: boolean;
  /** The one who keeps in touch with the customer (migration 048). */
  is_point_of_contact: boolean;
  /** Minutes before arrival the seat must be online; null = the default (migration 084). */
  online_lead_minutes: number | null;
  sort_order: number;
  /** What the seat is for, e.g. Driver or Helper (migration 078). */
  role: string | null;
  /** Hourly seats are paid at least this many hours. */
  min_hours: number | null;
  /** The Square catalog item the seat is paid by, and its name when chosen. Null on seats priced by hand. */
  catalog_variation_id: string | null;
  catalog_item_name: string | null;
  /** When a crew fills the seat with one of its people: who. */
  crew_member_id: string | null;
  /** When the worker said they can do the job (migration 075). Null for a hand pick. */
  available_date: string | null;
  available_from: string | null;
  available_to: string | null;
  job_worker_fees: JobWorkerFee[];
};

/** Up to three per job. Only populated windows have a row — sort_order is the slot (0,1,2). */
export type JobArrivalWindow = {
  id: string;
  job_id: string;
  sort_order: number;
  date: string;
  start_time: string | null;
  end_time: string | null;
};

/** Ad-hoc job-level cost (parking, supplies, etc.) — folded into the base commission %/POS fee % compute from. */
export type JobCost = {
  id: string;
  job_id: string;
  description: string | null;
  amount: number;
  sort_order: number;
};

export type JobFull = Job & {
  job_workers: JobWorker[];
  job_arrival_windows: JobArrivalWindow[];
  job_costs: JobCost[];
};

/** Rows from the `job_financials` view. */
export type JobFinancials = {
  job_id: string;
  calculated_worker_payout: number;
  total_worker_payout: number;
  /** Sum of this job's job_costs rows. */
  other_costs_total: number;
  pos_fee_amount: number;
  /** Fixed % of (worker payout + other costs + CAG), from Settings — the un-adjusted target. */
  commission_target: number;
  /** Flat $5, hard-coded — the un-adjusted target. */
  cag_target: number;
  /** worker payout + other_costs_total + commission_target + pos_fee_amount + cag_target — what total_invoice_paid auto-fills to. */
  target_total_invoice: number;
  /** Real commission after the shortfall waterfall. Never exceeds commission_target; floors at 0. */
  commission_amount: number;
  /** Real CAG after the shortfall waterfall. Can go negative. */
  cag_amount: number;
  week_of: string | null;
  month: string | null;
  repeat_customer: boolean;
};

/**
 * Work Face to Face: standalone in-person outreach log. Not read by any
 * other screen yet — the dashboard/reports figures are untouched.
 *
 * A session is one outreach stretch (an afternoon of door-knocking, etc.).
 * `ended_at` null means it's the active session — there is only ever one at
 * a time.
 */
export type FaceToFaceSession = {
  id: string;
  started_at: string;
  ended_at: string | null;
  conversation_goal: number;
  committed_hours: number;
  zone_id: string | null;
  created_at: string;
};

/**
 * Time clock: one clock-in/clock-out entry. `clocked_out_at` null means it's
 * the active entry — there is only ever one at a time. `notes` is asked for
 * at clock-out ("what did you accomplish").
 */
export type TimeEntry = {
  id: string;
  clocked_in_at: string;
  clocked_out_at: string | null;
  notes: string | null;
  created_at: string;
};

/**
 * Just an outcome and an intent level at a moment in time — no contact
 * details. An interested prospect becomes a job directly; there's nothing
 * else worth capturing here.
 */
export type FaceToFaceConversation = {
  id: string;
  occurred_at: string;
  /** Null only for conversations logged before sessions existed. */
  session_id: string | null;
  outcome_id: string | null;
  /** 1-10 slider: how interested the dispatcher judged them to be. */
  intent_level: number;
  /** Cards handed over. Defaults from the outcome; editable per conversation. */
  cards_dropped: number;
  created_at: string;
};
