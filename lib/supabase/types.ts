export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type AppRole = "admin" | "referee" | "captain" | "viewer";
export type MembershipStatus = "invited" | "active" | "suspended";
export type TournamentStatus = "draft" | "active" | "completed";
export type MatchStatus = "scheduled" | "live" | "halftime" | "completed" | "cancelled";
export type MatchEventType = "goal" | "yellow_card" | "red_card" | "substitution" | "note";
export type PlayerPosition = "goalkeeper" | "defender" | "midfielder" | "forward";
export type ProtocolEventType = Extract<MatchEventType, "goal" | "yellow_card" | "red_card">;
export type BracketStage = "round_of_16" | "quarterfinal" | "semifinal" | "final";
export type BracketSlot = "home" | "away";
export type TeamEntryMode = "organizer" | "captain";
// "group": draw → group tables → optional playoff; "playoff": a knockout cup drawn from the teams.
export type TournamentStartStage = "group" | "playoff";
export type InviteKind = "captain" | "staff" | "viewer";
export type TournamentCodeKind = "captain" | "viewer";
export type StaffRole = Extract<AppRole, "admin" | "referee">;
export type OrganizationAccess = "full" | "read_only" | "none";

export type Profile = {
  id: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  email: string | null;
  created_at: string;
};

export type Organization = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
};

export type OrganizationMember = {
  organization_id: string;
  user_id: string;
  role: AppRole;
  status: MembershipStatus;
  created_at: string;
};

export type OrganizationMemberSummary = {
  user_id: string;
  full_name: string | null;
  role: AppRole;
  status: MembershipStatus;
};

export type PricingPlan = {
  code: string;
  category: "amateur" | "stadium";
  name: string;
  duration_days: number | null;
  tournament_limit: number;
  price_uzs: number;
  is_active: boolean;
  created_at: string;
};

export type PromoCode = {
  id: string;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  applicable_plan_code: string | null;
  is_active: boolean;
  starts_at: string | null;
  expires_at: string | null;
  max_redemptions: number | null;
  created_at: string;
};

// A promo code row as admin_list_promo_codes returns it.
export type AdminPromoCode = {
  id: string;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  applicable_plan_code: string | null;
  is_active: boolean;
  starts_at: string | null;
  expires_at: string | null;
  max_redemptions: number | null;
  created_at: string;
  // Confirmed orders that used the code, and open orders that hold a use.
  redeemed: number;
  reserved: number;
};

export type PromoRedemption = {
  id: string;
  promo_code_id: string;
  user_id: string | null;
  organization_id: string | null;
  plan_code: string;
  discount_uzs: number;
  redeemed_at: string;
};

export type PricingQuoteRow = {
  plan_code: string;
  plan_name: string;
  base_price_uzs: number;
  final_price_uzs: number;
  discount_uzs: number;
  promo_valid: boolean;
  applied_promo_code: string | null;
  promo_message: string | null;
};

export type Tournament = {
  id: string;
  organization_id: string;
  name: string;
  season: string;
  status: TournamentStatus;
  start_date: string | null;
  end_date: string | null;
  roster_limit: number;
  team_entry_mode: TeamEntryMode;
  start_stage: TournamentStartStage;
  archived_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type TeamRow = {
  id: string;
  organization_id: string;
  tournament_id: string;
  name: string;
  short_name: string;
  group_name: string;
  crest_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type Team = Omit<TeamRow, "is_active" | "updated_at"> &
  Partial<Pick<TeamRow, "is_active" | "updated_at">>;

export type MatchRow = {
  id: string;
  organization_id: string;
  tournament_id: string;
  home_team_id: string;
  away_team_id: string;
  kickoff_at: string;
  status: MatchStatus;
  home_score: number;
  away_score: number;
  venue: string | null;
  referee_id: string | null;
  minute: number | null;
  round_number: number;
  bracket_node_id: string | null;
  winner_team_id: string | null;
  created_at: string;
  updated_at: string;
};

export type Match = Omit<MatchRow, "round_number" | "bracket_node_id" | "winner_team_id" | "updated_at"> &
  Partial<Pick<MatchRow, "round_number" | "bracket_node_id" | "winner_team_id" | "updated_at">>;

export type BracketNodeRow = {
  id: string;
  organization_id: string;
  tournament_id: string;
  stage: BracketStage;
  slot_number: number;
  home_team_id: string | null;
  away_team_id: string | null;
  next_node_id: string | null;
  next_slot: BracketSlot | null;
  created_at: string;
  updated_at: string;
};

export type MatchEvent = {
  id: string;
  organization_id: string;
  tournament_id: string;
  match_id: string;
  team_id: string;
  player_name: string;
  event_type: MatchEventType;
  minute: number | null;
  note: string | null;
  created_at: string;
};

export type Player = {
  id: string;
  organization_id: string;
  tournament_id: string;
  team_id: string;
  full_name: string;
  shirt_number: number | null;
  position: PlayerPosition | null;
  created_at: string;
  updated_at: string;
};

export type Invite = {
  id: string;
  organization_id: string;
  tournament_id: string | null;
  team_id: string | null;
  kind: InviteKind;
  role: StaffRole | "viewer" | null;
  code: string;
  holder_user_id: string | null;
  claimed_at: string | null;
  created_at: string;
};

// Shared per-tournament codes (admins only).
export type TournamentCode = {
  id: string;
  organization_id: string;
  tournament_id: string;
  kind: TournamentCodeKind;
  code: string;
  created_at: string;
};

export type CaptainSeat = {
  invite_id: string;
  organization_id: string;
  organization_name: string;
  tournament_id: string;
  tournament_name: string;
  tournament_status: TournamentStatus;
  team_entry_mode: TeamEntryMode;
  roster_limit: number;
  team_id: string | null;
  team_name: string | null;
  short_name: string | null;
  crest_url: string | null;
  access: OrganizationAccess;
};

export type Subscription = {
  id: string;
  organization_id: string;
  plan_code: string;
  starts_at: string;
  expires_at: string;
  team_limit: number;
  staff_invite_limit: number;
  tournament_limit: number;
  provider: "manual" | "card" | "click" | "payme";
  payment_reference: string | null;
  amount_uzs: number | null;
  created_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  revoke_reason: string | null;
  // The one-time 2-day extension of an amateur plan was used.
  extended_at: string | null;
};

export type SubscriptionStatus = {
  access: OrganizationAccess;
  plan_code: string | null;
  plan_name: string | null;
  // amateur: sold by days, tournament_limit caps open tournaments at once;
  // stadium: a package of tournaments.
  plan_category: PricingPlanSummary["category"] | null;
  starts_at: string | null;
  expires_at: string | null;
  read_only_until: string | null;
  team_limit: number | null;
  staff_invite_limit: number | null;
  tournament_limit: number | null;
  // Slots in use (private.subscription_tournaments_used): open tournaments on
  // an amateur plan, every tournament created (minus unplayed deleted ones) in a package.
  tournaments_used: number | null;
  // The organizer may extend the plan by 2 days now (private.extendable_subscription).
  extension_available: boolean;
};

export type PricingPlanSummary = {
  code: string;
  category: "amateur" | "stadium";
  name: string;
  duration_days: number | null;
  tournament_limit: number;
  team_limit: number;
  staff_invite_limit: number;
  price_uzs: number;
};

export type PaymentProvider = "card" | "click" | "payme";
export type PaymentOrderStatus = "submitted" | "confirmed" | "rejected" | "cancelled" | "expired";

export type PaymentOrder = {
  id: string;
  order_number: number;
  organization_id: string;
  plan_code: string;
  promo_code_id: string | null;
  base_amount_uzs: number;
  discount_uzs: number;
  amount_uzs: number;
  provider: PaymentProvider;
  payer_note: string | null;
  payer_paid_at: string | null;
  status: PaymentOrderStatus;
  created_by: string | null;
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  payment_reference: string | null;
  review_note: string | null;
  subscription_id: string | null;
};

export type AdminPaymentOrder = {
  id: string;
  order_number: number;
  organization_id: string;
  organization_name: string;
  organizer_email: string | null;
  plan_code: string;
  plan_name: string;
  promo_code: string | null;
  base_amount_uzs: number;
  discount_uzs: number;
  amount_uzs: number;
  provider: PaymentProvider;
  payer_note: string | null;
  payer_paid_at: string | null;
  status: PaymentOrderStatus;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by_email: string | null;
  payment_reference: string | null;
  review_note: string | null;
};

// One row of the monthly payments report (admin_payments_report): a payment
// order confirmed in the month, or a subscription activated by hand (no amount).
export type AdminPaymentsReportRow = {
  kind: "order" | "manual";
  occurred_at: string;
  order_number: number | null;
  organization_name: string;
  organizer_email: string | null;
  plan_code: string;
  plan_name: string;
  provider: PaymentProvider | "manual";
  base_amount_uzs: number | null;
  discount_uzs: number | null;
  amount_uzs: number | null;
  promo_code: string | null;
  payment_reference: string | null;
  payer_note: string | null;
  reviewed_by_email: string | null;
  subscription_revoked_at: string | null;
};

export type AdminOrganization = {
  organization_id: string;
  organization_name: string;
  organizer_email: string | null;
  created_at: string;
  access: OrganizationAccess;
  plan_name: string | null;
  expires_at: string | null;
};

export type RedeemInviteResult =
  | { status: "ok"; kind: InviteKind; organization_id: string; tournament_id: string | null; team_id: string | null; role: StaffRole | "viewer" | null }
  | { status: "not_found" | "rate_limited" | "subscription_inactive" | "member_cannot_be_captain" | "captain_cannot_be_member" | "already_member" | "registration_closed" | "team_limit_reached" | "viewer_limit_reached" };

export type TournamentInsert = Omit<Tournament, "id" | "created_at" | "updated_at" | "roster_limit" | "archived_at" | "team_entry_mode" | "start_stage"> &
  Partial<Pick<Tournament, "id" | "created_at" | "updated_at" | "roster_limit" | "team_entry_mode" | "start_stage">>;

export type TournamentUpdate = Partial<
  Pick<Tournament, "name" | "season" | "status" | "start_date" | "end_date" | "roster_limit" | "team_entry_mode" | "start_stage">
>;

export type TeamInsert = Omit<TeamRow, "id" | "created_at" | "updated_at"> &
  Partial<Pick<TeamRow, "id" | "created_at" | "updated_at" | "is_active">>;

export type TeamUpdate = Partial<
  Pick<TeamRow, "name" | "short_name" | "group_name" | "crest_url" | "is_active">
>;

export type MatchInsert = Omit<MatchRow, "id" | "created_at" | "updated_at" | "round_number" | "bracket_node_id" | "winner_team_id"> &
  Partial<Pick<MatchRow, "id" | "created_at" | "updated_at" | "round_number" | "bracket_node_id" | "winner_team_id">>;

export type MatchUpdate = Partial<
  Pick<
    MatchRow,
    "kickoff_at" | "status" | "home_score" | "away_score" | "venue" | "referee_id" | "minute" | "round_number" | "bracket_node_id" | "winner_team_id"
  >
>;

type Table<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile, Omit<Profile, "created_at"> & Partial<Pick<Profile, "created_at">>>;
      organizations: Table<Organization, Omit<Organization, "id" | "created_at"> & Partial<Pick<Organization, "id" | "created_at">>>;
      organization_members: Table<OrganizationMember, Omit<OrganizationMember, "created_at"> & Partial<Pick<OrganizationMember, "created_at">>>;
      tournaments: Table<Tournament, TournamentInsert, TournamentUpdate>;
      teams: Table<TeamRow, TeamInsert, TeamUpdate>;
      matches: Table<MatchRow, MatchInsert, MatchUpdate>;
      bracket_nodes: Table<BracketNodeRow>;
      match_events: Table<MatchEvent, Omit<MatchEvent, "id" | "created_at"> & Partial<Pick<MatchEvent, "id" | "created_at">>>;
      players: Table<
        Player,
        Pick<Player, "organization_id" | "tournament_id" | "team_id" | "full_name"> & Partial<Pick<Player, "shirt_number" | "position">>,
        Partial<Pick<Player, "full_name" | "shirt_number" | "position">>
      >;
      invites: Table<Invite>;
      tournament_codes: Table<TournamentCode>;
      subscriptions: Table<Subscription>;
      pricing_plans: Table<PricingPlan>;
      promo_codes: Table<PromoCode>;
      promo_redemptions: Table<PromoRedemption>;
      payment_orders: Table<PaymentOrder>;
    };
    Views: Record<string, never>;
    Functions: {
      create_tournament_bracket: {
        // Entrants in bracket order: slot 1 home, slot 1 away, slot 2 home, …; null is a bye.
        Args: { target_tournament_id: string; entrant_ids: Array<string | null> };
        Returns: BracketNodeRow[];
      };
      // Removes the bracket and its scheduled playoff matches while no playoff match is in play.
      reset_tournament_bracket: {
        Args: { target_tournament_id: string };
        Returns: undefined;
      };
      record_match_event: {
        Args: {
          target_match_id: string;
          target_team_id: string;
          target_event_type: ProtocolEventType;
          target_player_name: string;
          target_minute?: number | null;
          target_note?: string | null;
        };
        Returns: MatchEvent;
      };
      delete_match_event: {
        Args: { target_event_id: string };
        Returns: MatchEvent;
      };
      release_my_invite_seats: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      redeem_invite: {
        Args: { invite_code: string; display_name?: string | null };
        Returns: RedeemInviteResult;
      };
      create_staff_invite: {
        Args: { target_organization_id: string; staff_role: StaffRole };
        Returns: Invite;
      };
      create_captain_invites: {
        Args: { target_tournament_id: string; slot_count: number };
        Returns: Invite[];
      };
      regenerate_invite_code: {
        Args: { target_invite_id: string };
        Returns: Invite;
      };
      delete_invite: {
        Args: { target_invite_id: string };
        Returns: undefined;
      };
      update_staff_invite_role: {
        Args: { target_invite_id: string; staff_role: StaffRole };
        Returns: Invite;
      };
      regenerate_tournament_code: {
        Args: { target_tournament_id: string; code_kind: TournamentCodeKind };
        Returns: TournamentCode;
      };
      get_captain_seats: {
        Args: Record<string, never>;
        Returns: CaptainSeat[];
      };
      save_captain_team: {
        Args: { target_invite_id: string; team_name: string; team_short_name: string; team_crest_url?: string | null };
        Returns: string;
      };
      get_subscription_status: {
        Args: { target_organization_id: string };
        Returns: SubscriptionStatus[];
      };
      list_pricing_plans: {
        Args: Record<string, never>;
        Returns: PricingPlanSummary[];
      };
      archive_tournament: {
        Args: { target_tournament_id: string };
        Returns: string;
      };
      restore_tournament: {
        Args: { target_tournament_id: string };
        Returns: boolean;
      };
      delete_tournament: {
        Args: { target_tournament_id: string };
        Returns: boolean;
      };
      extend_subscription: {
        Args: { target_organization_id: string };
        Returns: Subscription;
      };
      create_organization: {
        Args: { organization_name: string; organization_slug: string };
        Returns: string;
      };
      is_platform_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      submit_payment_order: {
        Args: { target_organization_id: string; target_plan_code: string; promo_code: string | null; payment_provider: PaymentProvider; note: string | null };
        Returns: PaymentOrder;
      };
      mark_payment_order_paid: {
        Args: { target_order_id: string; note: string | null };
        Returns: PaymentOrder;
      };
      cancel_payment_order: {
        Args: { target_order_id: string };
        Returns: PaymentOrder;
      };
      admin_list_payment_orders: {
        Args: Record<string, never>;
        Returns: AdminPaymentOrder[];
      };
      admin_payments_report: {
        Args: { report_month: string };
        Returns: AdminPaymentsReportRow[];
      };
      admin_confirm_payment_order: {
        Args: { target_order_id: string; reference: string | null };
        Returns: PaymentOrder;
      };
      admin_reject_payment_order: {
        Args: { target_order_id: string; reason: string | null };
        Returns: PaymentOrder;
      };
      admin_list_organizations: {
        Args: Record<string, never>;
        Returns: AdminOrganization[];
      };
      admin_activate_subscription: {
        Args: { target_organization_id: string; target_plan_code: string; period_days: number | null };
        Returns: Subscription;
      };
      admin_deactivate_subscription: {
        Args: { target_organization_id: string; reason: string | null };
        Returns: number;
      };
      admin_list_promo_codes: {
        Args: Record<string, never>;
        Returns: AdminPromoCode[];
      };
      admin_create_promo_code: {
        Args: {
          promo_code: string;
          promo_discount_type: "percent" | "fixed";
          promo_discount_value: number;
          promo_plan_code?: string | null;
          promo_max_redemptions?: number | null;
          promo_starts_at?: string | null;
          promo_expires_at?: string | null;
        };
        Returns: PromoCode;
      };
      admin_set_promo_code_active: {
        Args: { target_promo_id: string; active: boolean };
        Returns: PromoCode;
      };
      get_pricing_quote: {
        Args: { p_plan_code: string; p_promo_code?: string | null };
        Returns: PricingQuoteRow[];
      };
      // Google accounts only; 10 failed promo checks per 15 minutes (promo_check_rate_limited).
      check_promo_code: {
        Args: { p_plan_code: string; p_promo_code?: string | null };
        Returns: PricingQuoteRow[];
      };
    };
    Enums: {
      app_role: AppRole;
      membership_status: MembershipStatus;
      tournament_status: TournamentStatus;
      match_status: MatchStatus;
      match_event_type: MatchEventType;
      player_position: PlayerPosition;
    };
    CompositeTypes: Record<string, never>;
  };
};
