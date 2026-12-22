export interface Direction {
  details?: Partial<Record<"audience" | "tone" | "goal" | "delivery", string>>;
  text: string;
  mode: "extend" | "replace" | "exclude";
}
export interface Shot {
  id: string;
  name: string;
  direction: Direction;
  locked_layers?: Record<string, string> | null;
}

export interface SceneRef {
  file: string;
  role: string;
  label: string;
  url: string | null;
}

export interface ImageArtifact {
  direction_changes?: string[];
  file: string;
  prompt: string;
  model: string;
  created_at: string;
  meta: Record<string, unknown> & { context?: { shot_id?: string; shot_name?: string; layers: Record<string,string> } };
  generation_id?: string;
  enhanced_prompt?: string;
  upgraded_from?: string;
  inpainted_from?: string;
}

export interface ClipArtifact {
  file: string;
  prompt: string;
  source_image: string | null;
  model: string;
  status: "pending" | "completed" | "failed";
  duration_s: number | null;
  error: string | null;
  created_at: string;
  meta: Record<string, unknown> & { context?: { shot_name?: string } };
  take: number | null;
  source_image_index: number | null;
  kept: boolean;
}

export interface MemoryVersion {
  name: string; kind: string; instructions: string; files: string[];
}
export interface VisualMemory {
  id: string; scope: "project" | "profile"; versions: MemoryVersion[]; creation_id?: string;
}
export interface Scene {
  memory_pins?: (MemoryVersion & {all_views?: string[]; id: string; version: number; scope: string; shot_id: string | null})[];
  shots?: Shot[];
  active_shot?: string | null;
  unresolved_images?: Record<string, number>;
  shot_selections?: Record<string, number>;
  direction?: Direction;
  id: string;
  description: string;
  pose: string | null;
  character_id: string | null;
  style_override: string | null;
  refs: SceneRef[];
  images: ImageArtifact[];
  selected_image: number | null;
  clips: ClipArtifact[];
  applied_direction?: Record<string, string>;
  prompt_preview?: string | null;
}

export interface Character {
  id: string;
  name: string;
  description: string;
  reference_images: string[];
  main?: boolean;
}

export interface ReferenceImage {
  file: string;
  role: string;
  label: string;
}

export interface ClipTarget {
  scene_id: string;
  shot_id: string | null;
  file: string;
}

export interface VideoSettings {
  preview_move?: string;
  end_frame?: string;
  generate_audio?: boolean;
  frame_role: "none" | "start" | "reference" | "skipped";
  aspect: string;
  resolution: string;
  quality?: string | null;
}

export interface ProjectClip {
  direction_changes?: string[];
  context?: { scene_id?: string; shot_id?: string; controls?: {subject?: string; camera?: string; end_frame?: boolean; generate_audio?: boolean}; continued_from?: {id: string}; shot_name?: string; layers?: Record<string, string>; basis?: string; parent_clip?: string };
  id: string;
  source_images: string[];
  prompt: string;
  model: string;
  seconds: number;
  file: string;
  status: "pending" | "completed" | "failed";
  error: string | null;
  duration_s: number | null;
  created_at: string;
  meta: Record<string, unknown> & { video_input?: VideoSettings & { prompt: string; seconds: number; model: string }; take_source?: { scene_id: string; file: string; created_at: string } };
  kept: boolean;
  shot_type?: string;
  upgraded_from?: string;
  audio_file?: string;
  original_video?: string;
  audio_type?: string;
}

export interface AudioTypeInfo {
  label: string;
  description: string;
}

export interface ShotTypeInfo {
  label: string;
  description: string;
  color: string;
  recommended_video: string;
}

export interface ShotListItem {
  description: string;
  composition: string;
  shot_type: string;
  prompt: string;
}

export interface ConsistencyResult {
  score: number;
  outliers: { scene_id: string; similarity: number }[];
  images_scored: number;
}

export interface Asset {
  id: string;
  file: string;
  tags: string[];
  label: string;
  role: string;
  url: string;
  created_at: string;
  projects_used: string[];
}

export interface SavedPrompt {
  id: string;
  text: string;
  tags: string[];
  model: string;
  created_at: string;
  times_used: number;
}

export interface CaptionResult {
  caption: string;
  hashtags: string[];
  cta: string;
}

export interface Project {
  guide?: { chapters: { start: number; title: string }[] };
  profile_direction?: Direction;
  saved_profile_direction?: Direction | null;
  direction?: Direction;
  slug: string;
  profile: string;
  name: string;
  concept: string;
  style: { anchor: string; suffix: string; reference_image?: string | null };
  settings: {
    image_model: string;
    video_model: string;
    image_options: number;
    aspect: string;
    width: number;
    height: number;
    auto_enhance?: boolean;
    clip_speed?: number;
    crossfade?: number;
  };
  characters: Character[];
  refs: ReferenceImage[];
  scenes: Scene[];
  clips: ProjectClip[];
  clip_targets?: ClipTarget[];
  shot_clip_targets?: ClipTarget[];
  selected_shots?: ClipTarget[];
  kept_revision?: string | null;
  sequence_history?: { revision: string; undo: number; redo: number };
  sequence_editor?: { provider: string; model: string; revision: string } | null;
  sequence_render?: { revision: string; duration: number } | null;
  sequence: string[];
  sequence_volumes?: number[];
  sequence_trims?: ([number, number] | null)[];
  captions: Record<string, CaptionResult>;
  job: Job | null;
  spent_usd: number;
  prior_cost_usd?: number;
  unresolved_usd?: number;
  pending_text?: { model: string; attempt: string; usd: number; created_at: string }[];
  confirmed_usd?: number;
  private_beta?: boolean;
  beta_media?: boolean;
  assistant_models: Record<string, string>;
  profile_budget_usd?: number;
  profile_spent_usd?: number;
  notes: string;
  budget_usd: number;
  profile_characters: Character[];
}

export interface ProjectSummary {
  slug: string;
  name: string;
  concept: string;
  scenes: number;
  refs: number;
  clips: number;
  kept: number;
  thumbnail?: string | null;
  covers?: string[];
  spent_usd?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ProfileSummary {
  slug: string;
  name: string;
  characters: number;
  seeds: number;
  projects: number;
  spent_usd?: number;
  updated_at?: string | null;
}

export interface PublishedWork {
  note?: string;
  channels: { name: string; url: string }[];
  entries: {
    channel: string; title: string; url: string; date?: string; summary?: string; cover?: string;
    items?: { name: string; url: string; image?: string }[];
  }[];
}

export interface ProfileDoc {
  has_sources?: boolean;
  visual_memory?: { id: string; versions: MemoryVersion[]; archived?: boolean }[];
  owned?: boolean;
  can_generate?: boolean;
  direction?: Direction;
  slug: string;
  name: string;
  style: { anchor: string; suffix: string; mood: string; palette: string; lighting: string };
  defaults: {
    image_model: string;
    final_image_model: string;
    video_model: string;
    aspect: string;
    image_options: number;
  };
  characters: Character[];
  seeds: Seed[];
  has_keys: boolean;
  text_provider?: string;
}

export interface Seed {
  id: string;
  kind: "image" | "clip" | "note";
  file: string | null;
  text: string | null;
  tags: string[];
  created_at: string;
}

export interface Job {
  has_history?: boolean;
  stoppable?: boolean;
  stop_requested?: boolean;
  id?: string;
  submissions?: {
    provider: string;
    kind?: "image" | "take";
    take?: number;
    scene_id?: string;
    job_id: string | null;
    step: string;
    clip_id?: string;
    shot_name?: string;
    restorable?: boolean;
    restored?: boolean;
    recorded_usd?: number;
    shared_hold?: boolean;
    confirmed?: boolean;
  }[];
  results?: { status: string; scene_id?: string; clip_id?: string }[];
  name: string | null;
  status: "running" | "done" | "failed" | "idle" | "interrupted" | "stopped";
  log: string[];
  total: number;
  completed: number;
  current: string;
}

export interface ModelInfo {
  id?: string;
  preview_reason?: string;
  expires_at?: number;
  route_revision?: [string, number | null];
  studio_trial?: {
    revision: [string, number];
    verified_at: string;
    input: "text" | "first_frame";
    samples?: number;
    with_one_reference?: number;
    with_two_references?: number;
    observation?: string;
    aspect: string;
    resolution: string;
    seconds?: number;
    audio?: boolean;
  };
  priced_at?: number;
  price_unavailable?: boolean;
  variable?: boolean;
  planned_price?: number;
  reference_prices?: number[];
  planned_per_s?: number;
  input_fee?: number;
  audio_estimates?: Record<"on" | "off", Record<number, number>>;
  resolutions?: string[];
  image_options?: { resolution?: string; quality?: string };
  default_seconds?: number;
  backend?: string;
  estimates: Record<number, number>;
  fallback?: string;
  kind: "image" | "video";
  price: number;
  max_refs?: number;
  supports_mask?: boolean;
  supports_text_video?: boolean;
  supports_last_frame?: boolean;
  supports_audio?: boolean;
  aspect_ratios?: string[];
  supports_i2v?: boolean | null;
  reference_only?: boolean;
  notes?: string;
}

export interface PlatformSpec {
  label: string;
  aspect: string;
  max_duration: number;
  width: number;
  height: number;
  codec: string;
}

export interface ModelStats {
  kind: string;
  confirmed: number;
  estimated: number;
  reserved: number;
  images: number;
  favorites: number;
  clips: number;
  clips_kept: number;
  clips_failed: number;
  keep_rate: number;
  success_rate: number;
  spend_usd: number;
  cost_per_kept: number | null;
  cost_per_favorite: number | null;
}

export interface ProjectFees {
  fee_cents: number;
  expenses_cents: number;
}

export interface ProjectCost {
  slug: string;
  name: string;
  created_at: string;
  spend_usd: number;
  reserved: number;
  terms?: ProjectFees | null;
}

export interface Comparison {
  name: string;
  slug: string;
  kind: "image" | "video";
  aspect: string;
  references?: number;
  mask?: boolean;
  frame_role?: "start" | "reference" | "none";
  seconds?: number;
  resolution?: string;
  audio?: boolean | null;
  end_frame?: boolean;
  results: {
    scene_id?: string;
    clip_id?: string;
    file: string;
    model: string;
    accepted: boolean;
    created_at: string;
    usd: number;
    state: "confirmed" | "reserved" | "estimated";
  }[];
}

export interface ProfileAnalytics extends ProjectAnalytics {
  projects: number;
  deleted_usd: number;
  project_costs: ProjectCost[];
  best_value_model: string | null;
}

export interface ProjectAnalytics {
  spend_trend: { week: string; spend_usd: number }[];
  comparisons: Comparison[];
  total_images: number;
  total_favorites: number;
  total_clips: number;
  total_kept: number;
  total_spend_usd: number;
  avg_cost_per_kept: number | null;
  models: Record<string, ModelStats>;
}

interface ResultCost {
  cost_usd: number | null;
  reserved_usd?: number;
}

export interface QuickImage extends ResultCost {
  parent?: string | null;
  favorite?: boolean;
  aspect?: string;
  scene_id: string;
  index: number;
  file: string;
  prompt: string;
  model: string;
  created_at: string;
}

export interface QuickClip extends ResultCost {
  frame?: string | null;
  output_size?: string | null;
  seconds?: number;
  parent?: string | null;
  kept?: boolean;
  camera?: string | null;
  id: string;
  file: string;
  prompt: string;
  model: string;
  duration_s: number | null;
  created_at: string;
}

export interface DashboardData {
  profiles: number;
  projects: number;
  total_spend_usd: number;
  personal_projects?: DashboardData["recent_projects"];
  recent_projects: {
    profile: string;
    slug: string;
    name: string;
    concept: string;
    thumbnail: string | null;
    updated_at: string;
    spent_usd: number;
  }[];
}

export interface HistoryRow extends ResultCost {
  type: "image" | "clip";
  scene_id: string | null;
  clip_id?: string;
  source_image?: string;
  file: string;
  prompt: string;
  model: string;
  status?: string;
  take?: number | null;
  kept?: boolean;
  references?: string[];
  reference_changes?: { position: number; current: string | null }[] | null;
  shot_name?: string;
  created_at: string;
}
