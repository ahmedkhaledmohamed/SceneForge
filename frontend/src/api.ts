import type { VisualMemory, Asset, AudioTypeInfo, CaptionResult, ConsistencyResult, DashboardData, HistoryRow, Job, ModelInfo, PlatformSpec, ProfileAnalytics, ProfileDoc, PublishedWork, ProfileSummary, Project, ProjectClip, ProjectAnalytics, ProjectCost, ProjectFees, ProjectSummary, QuickClip, QuickImage, SavedPrompt, Scene, ShotListItem, ShotTypeInfo } from "./types";

type ProjectTemplate = {
  name: string; slug: string; scenes: number; shots: number; builtin: boolean;
  aspect: string | null; concept: string;
  category?: "advertising" | "creative" | "saved";
};

export interface LibraryItem {
  id: string; project: string; project_name: string; title: string; file: string; source: string; shot: string;
  kind: "image" | "clip" | "reference"; model: string; scene: string; character: string; style: string;
  favorite: boolean; created: string; prompt: string; status: string; available: boolean;
}

const API_BASE = import.meta.env.VITE_API_BASE ?? "/api";

let _authToken: string | null = localStorage.getItem("sf_token");

export function setAuthToken(token: string | null) {
  _authToken = token;
  if (token) localStorage.setItem("sf_token", token);
  else localStorage.removeItem("sf_token");
}

export function getAuthToken() { return _authToken; }

// A delayed response must never remove a newer sign-in in this browser.
export function endSession(token: string) {
  if (_authToken !== token) return;
  _authToken = null;
  if (localStorage.getItem("sf_token") === token) localStorage.removeItem("sf_token");
  window.dispatchEvent(new Event("sf-session-ended"));
}

function checkSession(token: string | null) {
  if (token !== _authToken || token !== localStorage.getItem("sf_token")) {
    throw new Error("Session changed. Reopen Studio.");
  }
}

// Only a structured client error confirms that Studio rejected a submission.
export class RequestRejected extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  checkSession(token);
  const headers = new Headers(init?.headers);
  if (_authToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${_authToken}`);
  }
  const url = `${API_BASE}${path}`;
  const send = async () => {
    const form = init?.body;
    const limit = 3 * 1024 * 1024;
    if (form instanceof FormData && init?.method === "POST") {
      let size = 0;
      form.forEach(value => { size += typeof value === "string" ? value.length : value.size; });
      if (size > limit && (await fetch(`${API_BASE}/auth/providers`).then(r => r.json())).chunk_uploads) {
        const encoded = new Response(form);
        const payload = await encoded.blob();
        const id = crypto.randomUUID();
        headers.set("Content-Type", encoded.headers.get("Content-Type")!);
        for (let offset = 0; offset < payload.size; offset += limit) {
          checkSession(token);
          const last = offset + limit >= payload.size;
          headers.set("X-Studio-Part", `${id}/${offset / limit}/${last ? 1 : 0}`);
          const body = payload.slice(offset, offset + limit);
          let response: Response;
          try {
            response = await fetch(url, { ...init, headers, body });
          } catch (error) {
            if (init.signal?.aborted) throw error;
            // The last request can create media. Its outcome is unknown after a disconnect.
            if (last) throw new Error("Upload confirmation was lost. Refresh and check for your file before uploading again.");
            checkSession(token);
            const retryHeaders = new Headers(headers);
            retryHeaders.set("X-Studio-Retry", "1");
            response = await fetch(url, { ...init, headers: retryHeaders, body });
          }
          if (!response.ok || last) return response;
        }
      }
    }
    checkSession(token);
    return fetch(url, { ...init, headers });
  };
  const response = await send();
  checkSession(token);
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.error;
    if (response.status === 401 && token) endSession(token);
    if (response.status >= 400 && response.status < 500 && response.status !== 408 &&
        response.status !== 499 && detail?.code && detail.message) {
      throw new RequestRejected(detail.message);
    }
    throw new Error(detail?.message ?? response.statusText);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("json")) return response.json() as Promise<T>;
  if (contentType.includes("text/plain")) return response.text() as Promise<T>;
  throw new Error("API returned non-JSON response — is the backend running?");
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const patch = (body: unknown): RequestInit => ({
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

type GenerationStart = { started: string | null; note?: string; queue_id?: string; next_confirmation?: string };

async function startGeneration<T extends GenerationStart = GenerationStart>(path: string, body: unknown) {
  const receipt = await request<T>(path, json(body));
  if (typeof receipt?.started !== "string" && !(receipt?.started === null && receipt.note)) {
    throw new Error("Generation confirmation is missing. Check job history before trying again.");
  }
  return receipt;
}

export type SavedImageBatch = {
  model: string; options: number;
  regenerate: { scene: string; shot: string | null; file: string }[];
} | {
  model: string; options: number; queue: true; scene_id: string; active_shot: string | null;
  additional: true; refine?: { file: string; instruction: string; mask?: string };
};

export type ReviewBalances = { profile_remaining?: number; media_priced_at?: number; cost_usd: number };

type ImageEstimate = ReviewBalances & {
  serial?: boolean; planned_usd?: number; text_usd: number; unit_usd: number; models: string[]; images: number; cost_usd: number;
  spent_usd: number; budget_usd: number; enhancement: { provider: string; model: string } | null;
  rows: { predicted_usd?: number; max_usd?: number; scene: string; unresolved: number; shot: string | null; images: number; prompt: string;
    references: string[]; omitted_references: string[] }[];
};

export type SuggestedItem = { position: number; trim: [number, number] | null; volume: number };

type VideoRoute = { cid: string; action: "generate" | "upgrade" } | { pending: boolean };

function videoPath(route: VideoRoute) {
  if ("cid" in route) return `clips/${encodeURIComponent(route.cid)}/${route.action}`;
  return route.pending ? "clips/generate-all" : "generate-all-clips-batch";
}

function p(prof: string, slug: string) {
  return `/profiles/${prof}/projects/${slug}`;
}

export interface AssistantReply {
  priced_at?: number; project_remaining?: number; profile_remaining?: number; beta_remaining?: number;
  shot_revision?: string; scene_revision?: string;
  reservation: number; confirmation?: string; context?: string; cost?: number | null; suggestions?: string[];
}

function mediaAction(path: string, body: object) {
  return {
    estimate: () => request<{
      confirmation: string; cost_usd: number; text_usd: number; models: string[]; priced_at?: number;
      budget_usd: number; spent_usd: number; profile_remaining?: number;
      beta?: { remaining: number; unavailable?: boolean };
      rows: { scene: string; prompt: string; count: number; seconds?: number; saved_aspect?: string;
        references: string[]; omitted_references: string[] }[];
    }>(path, json({ ...body, review_only: true })),
    submit: (confirmation: string) => request(path, json({ ...body, confirmation })),
  };
}
export type MediaAction = ReturnType<typeof mediaAction>;

export interface OperatorAccount {
  email: string; user_id: string | null; name: string | null; expires_at: string | null;
  status: "active" | "pending" | "expired" | "revoked"; operator: boolean; wan_enabled: boolean;
  wan: { cap_cents: number; confirmed_usd: number; reserved_usd: number } | null;
}
export interface OperatorAccounts {
  accounts: OperatorAccount[]; managed_wan: boolean; wan_route_enabled: boolean;
  shared_budget: { limit: number; remaining: number; pending?: number; monthly?: boolean; unavailable?: boolean } | null;
}
export const api = {
  operatorStatus: () => request<{ user_id: string; allowed: boolean }>("/operator/status", { cache: "no-store" }),
  operatorAccounts: () => request<OperatorAccounts>("/operator/accounts", { cache: "no-store" }),
  operatorInvite: (email: string, replace: boolean) => request<{email:string; invite_url:string}>("/operator/invite", json({email,replace})),
  operatorRevoke: (email:string) => request<{ok:boolean}>("/operator/revoke", json({email,confirm:email})),
  operatorWan: (user_id:string, cap_cents:number) => request<{ok:boolean}>("/operator/wan", json({user_id,cap_cents,confirm:user_id})),
  assistant: (prof: string, slug: string, body: object) =>
    request<AssistantReply>(p(prof, slug) + "/assistant", json(body)),
  betaBudget: () => request<{ limit: number; remaining: number; pending: number; monthly?: boolean; unavailable?: boolean }>("/beta-budget"),
  directory: (prof: string) => request<{
    checked_at: number; configured: Record<string, boolean>; allowed: boolean;
    retired: { id: string; key: string; backend: string; kind: "image" | "video" }[];
    catalog: Record<"image" | "video", Record<string, {
      name: string; revision: string; created?: number; inputs: string[];
      roles: string[]; durations: number[]; resolutions: string[];
    }> | null>;
  }>(`/profiles/${prof}/model-directory`),
  models: () => request<Record<string, ModelInfo>>("/models?refresh=true"),
  shotTypes: () => request<Record<string, ShotTypeInfo>>("/shot-types"),
  platforms: () => request<Record<string, PlatformSpec>>("/platforms"),
  audioTypes: () => request<Record<string, AudioTypeInfo>>("/audio-types"),

  // dashboard
  dashboard: () => request<DashboardData>("/dashboard"),

  // quick generate
  quickDraft: async <T,>(prof: string) => {
    const path = `/profiles/${prof}/quick-draft`;
    const token = getAuthToken();
    const data = await request<{revision: string; state: T | null; files: Record<string, string>}>(path);
    const files: Record<string, File> = {};
    for (const [kind, name] of Object.entries(data.files)) {
      checkSession(token);
      const res = await fetch(`${API_BASE}${path}/${kind}?revision=${data.revision}`, {
        headers: { Authorization: "Bearer " + token }, cache: "no-store",
      });
      if (!res.ok) throw new Error("Couldn’t restore the draft reference. Reload to try again.");
      const blob = await res.blob();
      checkSession(token);
      files[kind] = new File([blob], name, { type: blob.type });
    }
    return { revision: data.revision, state: data.state, files };
  },
  saveQuickDraft: (prof: string, form: FormData) =>
    request<{revision: string}>(`/profiles/${prof}/quick-draft`, { method: "POST", body: form }),
  quickEstimate: (prof: string, form: FormData) =>
    request<{
      comparison?: { model: string; cost_usd: number; planned_usd: number; resolution?: string }[];
      aspect: string; images?: number; frame_role?: string; priced_at?: number;
      frame_preview?: { src: string; width: number; height: number };
      confirmation: string; cost_usd: number; planned_usd?: number; models?: string[];
      spent_usd: number; budget_usd: number; profile_remaining?: number;
      beta?: { remaining: number; unavailable?: boolean };
      rows: { prompt: string; models?: string[]; seconds?: number; source?: string; settings?: { preview_move?: string; resolution?: string };
        references?: string[]; omitted_references?: string[] }[];
    }>(`/profiles/${prof}/quick-generate/estimate`, { method: "POST", body: form }),
  quickGenerate: (prof: string, form: FormData) =>
    request<{ started: string; next_clip?: string; next_confirmation?: string; note?: string }>(
      `/profiles/${prof}/quick-generate`, { method: "POST", body: form }),
  quickResults: (prof: string, history?: string) =>
    request<{ images: QuickImage[]; clips: QuickClip[]; total_usd?: number; job?: Job | null; project_remaining?: number; profile_remaining?: number }>(
      `/profiles/${prof}/quick-generate/results` + (history ? "?history=" + encodeURIComponent(history) : "")),
  saveQuickToProject: (prof: string, file: string, targetSlug: string, scene?: string, shot?: string) =>
    request<{scene: string; saved: string}>(`/profiles/${prof}/quick-generate/save-to-project`,
      json({ file, target_slug: targetSlug, scene_id: scene || null, shot_id: shot || null })),

  createStandalone: (body: { name: string; concept: string; aspect: string; first_scene?: boolean; shared_direction?: string; details?: {goal: string; delivery: string} } | { name: string; template: string }) =>
    request<Project>("/projects", json(body)),

  // profiles
  profiles: () => request<ProfileSummary[]>("/profiles"),
  createProfile: (body: {name: string; anchor: string; sources?: PublishedWork; direction: {text: string; details: {audience: string; tone: string}}}) => request<{ slug: string; name: string }>("/profiles", json(body)),
  profile: (prof: string) => request<ProfileDoc>(`/profiles/${prof}`),
  sources: (prof: string) => request<PublishedWork>(`/profiles/${prof}/sources`),
  patchProfile: (prof: string, body: unknown) => request<ProfileDoc>(`/profiles/${prof}`, patch(body)),
  deleteProfile: (prof: string) => request(`/profiles/${prof}`, { method: "DELETE" }),
  editors: (prof: string) =>
    request<{ id: string; email: string; can_generate: boolean }[]>(`/profiles/${prof}/share`),
  changeAccess: (prof: string, uid: string, access: "edit" | "generate" | "remove", previous: boolean) =>
    request(`/profiles/${prof}/share/${uid}`, patch({ access, previous })),
  getBalance: (prof: string) =>
    request<{
      together: { status: string; dashboard?: string };
      runpod: { status: string; credit_balance?: number; spend_per_hr?: number };
    }>(`/profiles/${prof}/balance`),
  confirmTextCharge: (prof: string, slug: string, attempt: string, usd?: number) =>
    request(`${p(prof, slug)}/text-charges/${attempt}`, json({ usd })),
  textRates: (prof: string, provider: string, model: string) =>
    request<{ input: number; output: number; low_input: number; low_output: number; priced_at: number }>(
      `/profiles/${prof}/text-rates?${new URLSearchParams({ provider, model })}`),
  getSettings: (prof: string) =>
    request<{
      revision: string; text_provider: string; text_model: string; default_text_model: string; ollama_model: string;
      budget_usd: number; shared_spent_usd: number;
      openrouter_text_models?: Record<string, string>;
      keys: { together: string; openrouter: string; runpod_api: string; runpod_endpoint: string }; has_together: boolean; has_openrouter: boolean; has_runpod: boolean }>(`/profiles/${prof}/settings`),
  patchSettings: (prof: string, revision: string, keys: Record<string, string>, text?: { text_provider: string; text_model: string }, budget_usd?: number) =>
    request(`/profiles/${prof}/settings`, patch({ revision, keys, ...text, budget_usd })),
  addProfileCharacter: (prof: string, form: FormData) =>
    request<{id:string}>(`/profiles/${prof}/characters`, { method: "POST", body: form }),
  addProfileCharacterRef: (prof: string, cid: string, form: FormData) =>
    request(`/profiles/${prof}/characters/${cid}/refs`, { method: "POST", body: form }),
  deleteProfileCharacter: (prof: string, cid: string) =>
    request(`/profiles/${prof}/characters/${cid}`, { method: "DELETE" }),
  profileStats: (prof: string) =>
    request<{
      projects: number; scenes: number; images: number;
      clips_completed: number; clips_kept: number; spent_usd: number;
      models_used: Record<string, number>;
    }>(`/profiles/${prof}/stats`),
  addSeed: (prof: string, form: FormData) =>
    request(`/profiles/${prof}/seeds`, { method: "POST", body: form }),

  // assets
  assets: (prof: string, tag?: string, role?: string) => {
    const params = new URLSearchParams();
    if (tag) params.set("tag", tag);
    if (role) params.set("role", role);
    const qs = params.toString();
    return request<Asset[]>(`/profiles/${prof}/assets${qs ? `?${qs}` : ""}`);
  },
  addAsset: (prof: string, form: FormData) =>
    request<Asset>(`/profiles/${prof}/assets`, { method: "POST", body: form }),
  deleteAsset: (prof: string, aid: string) =>
    request(`/profiles/${prof}/assets/${aid}`, { method: "DELETE" }),
  projectRefFromAsset: (prof: string, slug: string, aid: string) =>
    request(`${p(prof, slug)}/refs/from-asset/${aid}`, { method: "POST" }),
  refFromAsset: (prof: string, slug: string, sid: string, aid: string) =>
    request(`${p(prof, slug)}/scenes/${sid}/refs/from-asset/${aid}`, { method: "POST" }),

  applyCollection: (prof: string, slug: string, scene: string | null, assets: string[]) =>
    request(`${p(prof, slug)}/refs/from-library`, json({ scene, assets })),

  // prompts
  prompts: (prof: string, tag?: string) =>
    request<SavedPrompt[]>(`/profiles/${prof}/prompts${tag ? `?tag=${tag}` : ""}`),
  savePrompt: (prof: string, body: { text: string; tags: string[]; model: string }) =>
    request<SavedPrompt>(`/profiles/${prof}/prompts`, json(body)),
  deletePrompt: (prof: string, pid: string) =>
    request(`/profiles/${prof}/prompts/${pid}`, { method: "DELETE" }),
  usePrompt: (prof: string, pid: string) =>
    request<{ text: string; times_used: number }>(
      `/profiles/${prof}/prompts/${pid}/use`, { method: "POST" }),

  // analytics
  profileAnalytics: (prof: string, fees = false) =>
    request<ProfileAnalytics>(`/profiles/${prof}/analytics${fees ? "?include_fees=true" : ""}`),
  updateFees: (prof: string, project: ProjectCost, terms: ProjectFees | null) =>
    request(`${p(prof, project.slug)}/fees`, {
      ...json({ created_at: project.created_at, previous: project.terms, terms }), method: "PUT",
    }),
  projectAnalytics: (prof: string, slug: string) =>
    request<ProjectAnalytics>(`${p(prof, slug)}/analytics`),

  // templates
  personalTemplates: () => request<ProjectTemplate[]>("/templates"),
  templates: (prof: string) =>
    request<ProjectTemplate[]>(
      `/profiles/${prof}/templates`),
  saveAsTemplate: (prof: string, slug: string, name: string) =>
    request<{ slug: string; name: string; scenes: number }>(
      `${p(prof, slug)}/save-as-template`, json({ name })),
  createFromTemplate: (prof: string, template: string, name: string, concept?: string) =>
    request<Project>(`/profiles/${prof}/projects/from-template`,
      json({ template, name, concept })),
  deleteTemplate: (prof: string, name: string) =>
    request(`/profiles/${prof}/templates/${name}`, { method: "DELETE" }),

  // projects
  projects: (prof: string) => request<ProjectSummary[]>(`/profiles/${prof}/projects`),
  project: (prof: string, slug: string) => request<Project>(p(prof, slug)),
  createProject: (prof: string, body: unknown) =>
    request<Project>(`/profiles/${prof}/projects`, json(body)),
  costHistory: (prof: string, slug?: string) =>
    request<{
      rows: { project: string; model: string; date: string; status: string; usd: number;
        original_usd: number | null; adjustment_usd: number | null }[];
      deleted_usd: number; totals: Record<"confirmed" | "estimated" | "reserved", number>; total_usd: number;
    }>(`/profiles/${prof}/cost-history${slug ? "?slug=" + encodeURIComponent(slug) : ""}`),
  jobHistory: (prof: string, slug: string, offset: number) =>
    request<{ items: (Job & { archived_at: number })[]; more: boolean }>(
      `${p(prof, slug)}/job-history?offset=${offset}`),
  stopJob: (prof: string, slug: string, job: string) =>
    request<{ stop_requested: boolean }>(`${p(prof, slug)}/job/${job}/stop`, json({})),
  confirmCharge: (prof: string, slug: string, job: string, index: number, usd: number) =>
    request<{ recorded_usd: number }>(`${p(prof, slug)}/job/${job}/submissions/${index}/charge`, json({ usd })),
  restoreSubmission: (prof: string, slug: string, job: string, index: number) =>
    request<{ clip_id: string } | { scene_id: string; image_index: number } | { scene_id: string; take: number }>(`${p(prof, slug)}/job/${job}/submissions/${index}/restore`, json({})),
  downloadSubmission: (prof: string, slug: string, job: string, index: number) =>
    downloadFile(`${p(prof, slug)}/job/${job}/submissions/${index}/result`, "GET"),
  submissionStatus: (prof: string, slug: string, job: string, index: number) =>
    request<{ status: "completed" | "failed" | "pending" | "unknown" }>(
      `${p(prof, slug)}/job/${job}/submissions/${index}`),
  job: (prof: string, slug: string) => request<Job>(`${p(prof, slug)}/job`),

  deleteProject: (prof: string, slug: string) =>
    request(`${p(prof, slug)}`, { method: "DELETE" }),
  duplicateProject: (prof: string, slug: string, body: unknown) =>
    request<Project>(`${p(prof, slug)}/duplicate`, json(body)),
  patchProject: (prof: string, slug: string, body: unknown) =>
    request<Project>(`${p(prof, slug)}`, patch(body)),

  addProjectRef: (prof: string, slug: string, form: FormData) =>
    request(`${p(prof, slug)}/refs`, { method: "POST", body: form }),
  deleteProjectRef: (prof: string, slug: string, index: number, expected?: string) =>
    request(`${p(prof, slug)}/refs/${index}${expected ? "?expected=" + encodeURIComponent(expected) : ""}`, { method: "DELETE" }),

  enhancePrompt: (prof: string, slug: string, sid: string) =>
    request<{ enhanced_prompt: string; original: string }>(
      `${p(prof, slug)}/scenes/${sid}/enhance-prompt`, { method: "POST" }),
  brainstorm: (prof: string, slug: string, body: unknown) =>
    request<{ descriptions: string[] }>(`${p(prof, slug)}/brainstorm`, json(body)),
  generateShotList: (prof: string, slug: string, body: unknown) =>
    request<{ shots: ShotListItem[]; revision: string }>(`${p(prof, slug)}/generate-shot-list`, json(body)),
  continuity: (prof: string, slug: string, scene: string) =>
    request<{changes: Record<string, string>; shot_revision:string; scene_revision:string}>(
      `${p(prof, slug)}/continuity?scene_id=${encodeURIComponent(scene)}`),
  castScenes: (prof: string, slug: string, previous: Record<string,string|null>, character_id: string | null) =>
    request(`${p(prof, slug)}/cast`, json({ previous, character_id })),
  applyShotList: (prof: string, slug: string, body: unknown) =>
    request<Scene[]>(`${p(prof, slug)}/apply-shot-list`, json(body)),
  addScenesBulk: (prof: string, slug: string, body: unknown) =>
    request(`${p(prof, slug)}/scenes/bulk`, json(body)),
  addScene: (prof: string, slug: string, body: unknown) =>
    request<Scene>(`${p(prof, slug)}/scenes`, json(body)),
  addSceneRef: (prof: string, slug: string, sid: string, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/refs`, { method: "POST", body: form }),
  addSceneRefsBulk: (prof: string, slug: string, sid: string, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/refs/bulk`, { method: "POST", body: form }),
  deleteSceneRef: (prof: string, slug: string, sid: string, index: number) =>
    request(`${p(prof, slug)}/scenes/${sid}/refs/${index}`, { method: "DELETE" }),
  sceneLinks: (prof: string, slug: string, sid: string) =>
    request<string>(`${p(prof, slug)}/scenes/${sid}/links`),
  generateTakesAll: (prof: string, slug: string, body: unknown) =>
    request(`${p(prof, slug)}/generate-takes-all`, json(body)),
  reorderScenes: (prof: string, slug: string, sceneIds: string[], previousSceneIds: string[]) =>
    request(`${p(prof, slug)}/scenes/reorder`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scene_ids: sceneIds, previous_scene_ids: previousSceneIds }),
    }),
  deleteScene: (prof: string, slug: string, sid: string) =>
    request(`${p(prof, slug)}/scenes/${sid}`, { method: "DELETE" }),
  patchScene: (prof: string, slug: string, sid: string, body: unknown) =>
    request<Scene>(`${p(prof, slug)}/scenes/${sid}`, patch(body)),
  favoriteImage: (prof: string, slug: string, sid: string, file: string, created_at: string, favorite: boolean) =>
    request(`${p(prof, slug)}/scenes/${sid}/favorite-image`, json({ file, created_at, favorite })),
  selectAll: (prof: string, slug: string) =>
    request<{ selected: number }>(`${p(prof, slug)}/select-all`, { method: "POST" }),
  select: (prof: string, slug: string, sid: string, imageIndex: number | null, shotId: string | null, previous: number | null) =>
    request(`${p(prof, slug)}/scenes/${sid}/select`, json({ image_index: imageIndex, shot_id: shotId, previous })),

  memory: (prof: string, slug: string) => request<VisualMemory[]>(`${p(prof, slug)}/memory`),
  memoryPins: (prof: string, slug: string, item: VisualMemory) =>
    request<{project: string; scene: string; shot: string | null; version: number}[]>(
      `${p(prof, slug)}/memory/${encodeURIComponent(item.id)}/pins?scope=${item.scope}&expected=${item.versions.length}`),
  saveMemory: (prof: string, slug: string, body: FormData) =>
    request<VisualMemory>(`${p(prof, slug)}/memory`, { method: "POST", body }),
  archiveMemory: (prof: string, slug: string, body: object) =>
    request(`${p(prof, slug)}/memory/archive`, json(body)),
  applyMemory: (prof: string, slug: string, sid: string, body: object) =>
    request<{frame?: string}>(`${p(prof, slug)}/scenes/${sid}/memory`, json(body)),
  importImage: (prof: string, slug: string, sid: string, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/import-image`, { method: "POST", body: form }),
  importFootage: (prof: string, slug: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request(`${p(prof, slug)}/clips/import`, { method: "POST", body: form });
  },
  importClip: (prof: string, slug: string, sid: string, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/import-clip`, { method: "POST", body: form }),

  upgradeImage: (prof: string, slug: string, sid: string, imgIdx: number, body: object) =>
    mediaAction(`${p(prof, slug)}/scenes/${sid}/images/${imgIdx}/upgrade`, body),
  inpaintImage: (prof: string, slug: string, sid: string, imgIdx: number, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/images/${imgIdx}/inpaint`, { method: "POST", body: form }),
  imageQueue: (prof: string, slug: string) =>
    request<{ id: string; remaining: SavedImageBatch | null; items: {
      id: string; state: string; estimated_usd?: number; cost_usd?: number; confirmed?: boolean;
    }[] } | null>(`${p(prof, slug)}/image-queue`),
  cancelImageQueue: (prof: string, slug: string, id: string) =>
    request(`${p(prof, slug)}/image-queue/cancel`, json({ id })),
  imageBatchEstimate: (prof: string, slug: string, body: unknown) =>
    request<ImageEstimate & { confirmation: string }>(`${p(prof, slug)}/generate-all-scenes/estimate`, json(body)),
  generateAllScenes: (prof: string, slug: string, body: unknown) =>
    startGeneration(`${p(prof, slug)}/generate-all-scenes`, body),
  regenerateImage: (prof: string, slug: string, sid: string, body: object) =>
    mediaAction(`${p(prof, slug)}/scenes/${sid}/regenerate-image`, body),
  takes: (prof: string, slug: string, sid: string, body: object) =>
    mediaAction(`${p(prof, slug)}/scenes/${sid}/takes`, body),
  appendTake: (prof: string, slug: string, sid: string, index: number, file: string, created_at: string) =>
    request<{ clip_id: string }>(`${p(prof, slug)}/scenes/${sid}/clips/${index}/sequence`, json({ file, created_at })),
  keep: (prof: string, slug: string, sid: string, index: number, kept: boolean) =>
    request(`${p(prof, slug)}/scenes/${sid}/clips/${index}/keep`, json({ kept })),

  createClip: (prof: string, slug: string, body: unknown) =>
    request<ProjectClip>(`${p(prof, slug)}/clips`, json(body)),
  videoBatchEstimate: (prof: string, slug: string, route: VideoRoute, body: unknown) =>
    request<{
      confirmation: string; serial?: boolean; priced_at?: number; profile_remaining?: number;
      cost_usd: number; budget_usd: number; spent_usd: number;
      rows: { clip_id: string; scene_id: string | null; shot: string | null; source: string | null;
        settings: import("./types").VideoSettings; basis?: string; layers: Record<string, string>;
        original: string | null; previous_attempt: boolean; extra_sources: boolean; seconds: number; models: string[]; unit_usd: number; planned_usd?: number; prompt: string }[];
    }>(`${p(prof, slug)}/${videoPath(route)}/estimate`, json(body)),
  startVideoBatch: (prof: string, slug: string, route: VideoRoute, body: unknown) =>
    startGeneration(`${p(prof, slug)}/${videoPath(route)}`, body),
  cancelClipQueue: (prof: string, slug: string, id: string) =>
    request<{ canceled: number }>(`${p(prof, slug)}/clip-queue/cancel`, json({ id })),
  patchClip: (prof: string, slug: string, cid: string, body: unknown) =>
    request(`${p(prof, slug)}/clips/${cid}`, patch(body)),
  refineClip: (prof: string, slug: string, cid: string) =>
    request<{ id: string }>(`${p(prof, slug)}/clips/${cid}/reset`, { method: "POST" }),
  deleteClip: (prof: string, slug: string, cid: string, uses: number) =>
    request(`${p(prof, slug)}/clips/${cid}?uses=${uses}`, { method: "DELETE" }),
  lastFrame: (prof: string, slug: string, cid: string, body: object) =>
    request<{ file: string }>(`${p(prof, slug)}/clips/${cid}/last-frame`, json(body)),
  keepClip: (prof: string, slug: string, cid: string, kept: boolean, expected?: {file: string; created_at: string}) =>
    request(`${p(prof, slug)}/clips/${cid}/keep`, json({ kept, file: expected?.file, created_at: expected?.created_at })),
  addClipAudio: (prof: string, slug: string, cid: string, form: FormData) =>
    request(`${p(prof, slug)}/clips/${cid}/add-audio`, { method: "POST", body: form }),
  mergeClipAudio: (prof: string, slug: string, cid: string) =>
    request(`${p(prof, slug)}/clips/${cid}/merge-audio`, { method: "POST" }),
  removeClipAudio: (prof: string, slug: string, cid: string) =>
    request(`${p(prof, slug)}/clips/${cid}/audio`, { method: "DELETE" }),
  productionEstimate: (prof: string, slug: string) =>
    request<ReviewBalances & {
      confirmation: string; images: number; clips: number; cost_usd: number; seconds: number;
      image: ImageEstimate; video: { models: string[]; unit_usd: number };
      rows: { scene_id: string; shot: string | null; source: string | null;
        auto_select: boolean; unresolved: number; generate: boolean; prompt: string }[];
    }>(`${p(prof, slug)}/produce/estimate`, json({})),
  produce: (prof: string, slug: string, body: unknown) =>
    startGeneration<{ started: string | null; note?: string; estimate?: { images: number; clips: number; cost_usd: number } }>(
      `${p(prof, slug)}/produce`, body),
  directorEstimate: (prof: string, slug: string, body: unknown) =>
    request<ReviewBalances & {
      references: string[]; omitted_references: string[];
      confirmation: string; images: number; clips: number; seconds: number;
      cost_usd: number; budget_usd: number; spent_usd: number;
      image: { models: string[]; unit_usd: number }; video: { models: string[]; unit_usd: number };
      text_usd: number; planner: string; text_provider: string; auto_enhance: boolean; brief: string; style: string; character: string;
    }>(`${p(prof, slug)}/direct/estimate`, json(body)),
  direct: (prof: string, slug: string, body: unknown) =>
    startGeneration<{ started: string; estimate: { num_scenes: number; images: number; clips: number; cost_usd: number } }>(
      `${p(prof, slug)}/direct`, body),
  // style consistency
  scoreConsistency: (prof: string, slug: string) =>
    request<ConsistencyResult>(`${p(prof, slug)}/score-consistency`, { method: "POST" }),

  // captions
  generateCaption: (prof: string, slug: string, body: { platform: string; tone: string }) =>
    request<CaptionResult>(`${p(prof, slug)}/generate-caption`, json({ ...body, preview: true })),
  saveCaption: (prof: string, slug: string, platform: string, value: CaptionResult, previous: CaptionResult | null) =>
    request<CaptionResult>(`${p(prof, slug)}/captions/${platform}`, { ...json({ ...value, previous }), method: "PUT" }),
  getCaptions: (prof: string, slug: string) =>
    request<Record<string, CaptionResult>>(`${p(prof, slug)}/captions`),
  deleteCaption: (prof: string, slug: string, platform: string, previous: CaptionResult) =>
    request(`${p(prof, slug)}/captions/${platform}`, { ...json({ previous }), method: "DELETE" }),

  // link cards
  generateLinkCard: (prof: string, slug: string) =>
    downloadFile(`/profiles/${prof}/projects/${slug}/link-card`, "POST", `${slug}-link-card.png`),
  getLinkCardPreview: (prof: string, slug: string) =>
    `${API_BASE}/profiles/${prof}/projects/${slug}/link-card/preview`,
  getLinksText: (prof: string, slug: string) =>
    request<string>(`${p(prof, slug)}/links-text`),
  generateLinksOverlay: (prof: string, slug: string) =>
    downloadFile(`/profiles/${prof}/projects/${slug}/links-overlay`, "POST", `${slug}-links.srt`),

  // backup
  backupProject: (prof: string, slug: string) =>
    downloadFile(`/profiles/${prof}/projects/${slug}/backup.zip`, "GET", `${slug}-backup.zip`),
  importZip: (prof: string | undefined, form: FormData) =>
    request<Project & { restored_count: number }>(prof ? `/profiles/${prof}/import-zip` : "/projects/import-zip",
      { method: "POST", body: form }),
  backupAll: (prof: string) =>
    downloadFile(`/profiles/${prof}/backup-all.zip`, "GET", `${prof}-full-backup.zip`),

  // sequence
  getSequence: (prof: string, slug: string) =>
    request<{ sequence: { id: string; file: string; model: string; duration_s: number | null; kept: boolean; status: string }[]; total_duration: number }>(
      `${p(prof, slug)}/sequence`),
  suggestEdit: (prof: string, slug: string, revision: string, instruction: string, draft?: SuggestedItem[]) =>
    request<{ revision: string; items: SuggestedItem[] }>(`${p(prof, slug)}/sequence/suggest`,
      json({ revision, instruction, draft })),
  stepSequenceHistory: (prof: string, slug: string, action: "undo" | "redo", history_revision: string) =>
    request(`${p(prof, slug)}/sequence/history`, json({ action, history_revision })),
  setSequence: (prof: string, slug: string, clipIds: string[], previous: string[],
                trims: Project["sequence_trims"], previousTrims: Project["sequence_trims"],
                volumes: number[], previousVolumes: number[], edit_revision?: string, history_revision?: string) =>
    request(`${p(prof, slug)}/sequence`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clip_ids: clipIds, previous, trims, previous_trims: previousTrims,
        volumes, previous_volumes: previousVolumes, edit_revision, history_revision,
      }),
    }),
  downloadClips: (prof: string, slug: string, revision: string) =>
    downloadFile(`${p(prof, slug)}/sequence/originals.zip?revision=${encodeURIComponent(revision)}`, "GET", `${slug}-clips.zip`),
  renderSequence: (prof: string, slug: string) =>
    request(`${p(prof, slug)}/sequence/render`, { method: "POST" }),

  stitch: (prof: string, slug: string) =>
    request(`${p(prof, slug)}/stitch`, { method: "POST" }),
  export: (prof: string, slug: string) =>
    request<{ dir: string; files: string[] }>(`${p(prof, slug)}/export`, {
      method: "POST",
    }),
  library: (prof: string) => request<LibraryItem[]>(`/profiles/${prof}/library`),
  original: (prof: string, row: LibraryItem, validate: () => Promise<void>) =>
    downloadFile(mediaPath(prof, row.project, row.file), "GET", row.file.split("/").at(-1), { validate }),
  originals: (prof: string, ids: string[]) =>
    downloadFile(`/profiles/${prof}/library/originals.zip`, "POST", "originals.zip", { payload: { ids } }),
  history: (prof: string, slug: string, params = "") =>
    request<HistoryRow[]>(`${p(prof, slug)}/history${params}`),
};

class DurationLimit extends Error {
  constructor(message: string, readonly revision: string, readonly limit: number) {
    super(message);
  }
}

async function downloadFile(path: string, method: string, filename?: string, {
  payload, validate,
}: { payload?: object; validate?: () => Promise<void> } = {}): Promise<void> {
  const token = getAuthToken();
  checkSession(token);
  const headers: Record<string, string> = {};
  if (_authToken) headers["Authorization"] = `Bearer ${_authToken}`;
  if (payload) headers["Content-Type"] = "application/json";
  const response = await fetch(`${API_BASE}${path}`, { method, headers, body: JSON.stringify(payload) });
  checkSession(token);
  if (!response.ok) {
    if (response.status === 401 && token) endSession(token);
    const body = await response.json().catch(() => null);
    const detail = body?.error ?? body?.detail;
    if (response.status === 409 && detail?.code === "duration_limit") {
      throw new DurationLimit(detail.message, detail.revision, detail.limit);
    }
    throw new Error(detail?.message ?? response.statusText);
  }
  if (!filename) {
    const disposition = response.headers.get("Content-Disposition") ?? "";
    filename = disposition.match(/filename="(recovered-[a-f0-9]+-\d+\.(?:mp4|png|jpg|webp))"/)?.[1];
    if (!filename) throw new Error("Missing result filename.");
  }
  const blob = await response.blob();
  checkSession(token);
  if (validate) {
    await validate();
    checkSession(token);
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportForPlatform(prof: string, slug: string, platform: string, revision: string, cropPosition?: number) {
  let path = `${p(prof, slug)}/export/${platform}?revision=${encodeURIComponent(revision)}`;
  if (cropPosition !== undefined) path += "&crop_position=" + cropPosition;
  const filename = `${slug}-${platform}.${platform === "pinterest" ? "zip" : "mp4"}`;
  try {
    await downloadFile(path, "POST", filename);
  } catch (error) {
    if (!(error instanceof DurationLimit) || error.revision !== revision) throw error;
    if (!window.confirm(error.message)) return false;
    await downloadFile(path + "&limit=" + error.limit, "POST", filename);
  }
  return true;
}

function mediaPath(prof: string, slug: string, file: string) {
  const root = slug ? p(prof, slug) : "/profiles/" + prof;
  return root + "/media/" + file;
}

export const media = (prof: string, slug: string, file: string) =>
  API_BASE + mediaPath(prof, slug, file);

export const profileMedia = (prof: string, file: string) => media(prof, "", file);
