// Analytics stub: the app has no analytics provider yet.
// Every product event goes through `track` so a provider (PostHog, Amplitude, a Supabase table…)
// can be plugged in here later without touching call sites.
export type AnalyticsEvent =
  | 'first_jello_guide_started'
  | 'first_jello_guide_step_1'
  | 'first_jello_guide_step_2'
  | 'first_jello_guide_step_3'
  | 'first_jello_guide_step_4'
  | 'first_jello_guide_completed'
  | 'first_jello_guide_skipped'
  | 'invite_tapped'
  | 'invite_shared'
  | 'onboarding_completed'
  | 'first_friend_added'
  | 'group_created'
  | 'clip_recorded'
  | 'clip_imported'
  | 'clip_shared'
  | 'clip_reply_sent'
  | 'together_started'
  | 'together_contribution_completed'
  | 'same_moment_started'
  | 'rewind_generated'
  | 'rewind_viewed'
  | 'rewind_shared'
  | 'chain_created'
  | 'chain_invitation_sent'
  | 'chain_invitation_opened'
  | 'chain_invitation_accepted'
  | 'chain_first_contribution_recorded'
  | 'chain_passed'
  | 'chain_completed'
  | 'chain_previewed'
  | 'chain_exported'
  | 'chain_share_sheet_opened'
  | 'chain_user_acquired'
  | 'camera_mode_selected'
  | 'loop_recording_started'
  | 'loop_recording_completed'
  | 'loop_processing_failed'
  | 'loop_processing_duration'
  | 'clip_retaken'
  | 'contribution_submitted'
  | 'thread_tile_played'
  | 'thread_full_playback_started'
  | 'thread_full_playback_completed'
  | 'thread_passed'
  | 'thread_completed'
  | 'thread_export_started'
  | 'thread_export_completed'
  | 'thread_share_sheet_opened'
  | 'thread_started_after_completion'
  | 'thread_reaction_added'
  | 'premium_screen_viewed'
  | 'subscription_started';

// Never pass photos, message text, invite tokens, or other personal data as props.
export type AnalyticsProps = Record<string, string | number | boolean | null | undefined>;

export function track(event: AnalyticsEvent, props?: AnalyticsProps) {
  if (__DEV__) console.log(`[analytics] ${event}`, props ?? {});
}
