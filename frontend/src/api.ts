import type { Asset, AudioTypeInfo, CaptionResult, ConsistencyResult, DashboardData, HistoryRow, Job, ModelInfo, PlatformSpec, ProfileAnalytics, ProfileDoc, ProfileSummary, Project, ProjectAnalytics, ProjectSummary, QuickClip, QuickImage, SavedPrompt, ShotListItem, ShotTypeInfo } from "./types";

const API_BASE = import.meta.env.VITE_API_BASE ?? "/api";

let _authToken: string | null = localStorage.getItem("sf_token");

export function setAuthToken(token: string | null) {
  _authToken = token;
  if (token) localStorage.setItem("sf_token", token);
  else localStorage.removeItem("sf_token");
}

export function getAuthToken() { return _authToken; }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (_authToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${_authToken}`);
  }
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = await response.json();
      message = body?.error?.message ?? message;
    } catch {
      /* not json */
    }
    if (response.status === 401) {
      setAuthToken(null);
    }
    throw new Error(message);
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

function p(prof: string, slug: string) {
  return `/profiles/${prof}/projects/${slug}`;
}

export const api = {
  models: () => request<Record<string, ModelInfo>>("/models"),
  shotTypes: () => request<Record<string, ShotTypeInfo>>("/shot-types"),
  platforms: () => request<Record<string, PlatformSpec>>("/platforms"),
  audioTypes: () => request<Record<string, AudioTypeInfo>>("/audio-types"),

  // dashboard
  dashboard: () => request<DashboardData>("/dashboard"),

  // quick generate
  quickGenerate: (prof: string, form: FormData) =>
    request(`/profiles/${prof}/quick-generate`, { method: "POST", body: form }),
  quickResults: (prof: string) =>
    request<{ images: QuickImage[]; clips: QuickClip[]; job?: Job | null }>(`/profiles/${prof}/quick-generate/results`),
  saveQuickToProject: (prof: string, file: string, targetSlug: string) =>
    request(`/profiles/${prof}/quick-generate/save-to-project`,
      json({ file, target_slug: targetSlug })),

  // profiles
  profiles: () => request<ProfileSummary[]>("/profiles"),
  createProfile: (name: string) => request<{ slug: string; name: string }>("/profiles", json({ name })),
  profile: (prof: string) => request<ProfileDoc>(`/profiles/${prof}`),
  patchProfile: (prof: string, body: unknown) => request<ProfileDoc>(`/profiles/${prof}`, patch(body)),
  deleteProfile: (prof: string) => request(`/profiles/${prof}`, { method: "DELETE" }),
  getBalance: (prof: string) =>
    request<{
      together: { status: string; dashboard?: string };
      runpod: { status: string; credit_balance?: number; spend_per_hr?: number };
    }>(`/profiles/${prof}/balance`),
  getSettings: (prof: string) =>
    request<{ keys: { together: string; runpod_api: string; runpod_endpoint: string }; has_together: boolean; has_runpod: boolean }>(`/profiles/${prof}/settings`),
  patchSettings: (prof: string, keys: Record<string, string>) =>
    request(`/profiles/${prof}/settings`, patch({ keys })),
  addProfileCharacter: (prof: string, form: FormData) =>
    request(`/profiles/${prof}/characters`, { method: "POST", body: form }),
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
  refFromAsset: (prof: string, slug: string, sid: string, aid: string) =>
    request(`${p(prof, slug)}/scenes/${sid}/refs/from-asset/${aid}`, { method: "POST" }),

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
  profileAnalytics: (prof: string) =>
    request<ProfileAnalytics>(`/profiles/${prof}/analytics`),
  projectAnalytics: (prof: string, slug: string) =>
    request<ProjectAnalytics>(`${p(prof, slug)}/analytics`),

  // templates
  templates: (prof: string) =>
    request<{ name: string; slug: string; scenes: number; builtin: boolean }[]>(
      `/profiles/${prof}/templates`),
  saveAsTemplate: (prof: string, slug: string, name: string) =>
    request<{ slug: string; name: string; scenes: number }>(
      `${p(prof, slug)}/save-as-template`, json({ name })),
  createFromTemplate: (prof: string, template: string, name: string) =>
    request<Project>(`/profiles/${prof}/projects/from-template`,
      json({ template, name })),
  deleteTemplate: (prof: string, name: string) =>
    request(`/profiles/${prof}/templates/${name}`, { method: "DELETE" }),

  // projects
  projects: (prof: string) => request<ProjectSummary[]>(`/profiles/${prof}/projects`),
  project: (prof: string, slug: string) => request<Project>(p(prof, slug)),
  createProject: (prof: string, body: unknown) =>
    request<Project>(`/profiles/${prof}/projects`, json(body)),
  jobHistory: (prof: string, slug: string, offset: number) =>
    request<{ items: (Job & { archived_at: number })[]; more: boolean }>(
      `${p(prof, slug)}/job-history?offset=${offset}`),
  restoreSubmission: (prof: string, slug: string, job: string, index: number) =>
    request<{ clip_id: string }>(`${p(prof, slug)}/job/${job}/submissions/${index}/restore`, json({})),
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
  deleteProjectRef: (prof: string, slug: string, index: number) =>
    request(`${p(prof, slug)}/refs/${index}`, { method: "DELETE" }),

  enhancePrompt: (prof: string, slug: string, sid: string) =>
    request<{ enhanced_prompt: string; original: string }>(
      `${p(prof, slug)}/scenes/${sid}/enhance-prompt`, { method: "POST" }),
  brainstorm: (prof: string, slug: string, body: unknown) =>
    request<{ descriptions: string[] }>(`${p(prof, slug)}/brainstorm`, json(body)),
  generateShotList: (prof: string, slug: string, body: unknown) =>
    request<{ shots: ShotListItem[] }>(`${p(prof, slug)}/generate-shot-list`, json(body)),
  applyShotList: (prof: string, slug: string, body: unknown) =>
    request(`${p(prof, slug)}/apply-shot-list`, json(body)),
  addScenesBulk: (prof: string, slug: string, body: unknown) =>
    request(`${p(prof, slug)}/scenes/bulk`, json(body)),
  addScene: (prof: string, slug: string, body: unknown) =>
    request(`${p(prof, slug)}/scenes`, json(body)),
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
  reorderScenes: (prof: string, slug: string, sceneIds: string[]) =>
    request(`${p(prof, slug)}/scenes/reorder`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scene_ids: sceneIds }),
    }),
  deleteScene: (prof: string, slug: string, sid: string) =>
    request(`${p(prof, slug)}/scenes/${sid}`, { method: "DELETE" }),
  patchScene: (prof: string, slug: string, sid: string, body: unknown) =>
    request(`${p(prof, slug)}/scenes/${sid}`, patch(body)),
  selectAll: (prof: string, slug: string) =>
    request<{ selected: number }>(`${p(prof, slug)}/select-all`, { method: "POST" }),
  select: (prof: string, slug: string, sid: string, imageIndex: number | null, shotId?: string) =>
    request(`${p(prof, slug)}/scenes/${sid}/select`, json({ image_index: imageIndex, shot_id: shotId })),

  importImage: (prof: string, slug: string, sid: string, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/import-image`, { method: "POST", body: form }),
  importClip: (prof: string, slug: string, sid: string, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/import-clip`, { method: "POST", body: form }),

  upgradeImage: (prof: string, slug: string, sid: string, imgIdx: number, body: unknown) =>
    request(`${p(prof, slug)}/scenes/${sid}/images/${imgIdx}/upgrade`, json(body)),
  inpaintImage: (prof: string, slug: string, sid: string, imgIdx: number, form: FormData) =>
    request(`${p(prof, slug)}/scenes/${sid}/images/${imgIdx}/inpaint`, { method: "POST", body: form }),
  upgradeClip: (prof: string, slug: string, cid: string, body: unknown) =>
    request(`${p(prof, slug)}/clips/${cid}/upgrade`, json(body)),
  generateImages: (prof: string, slug: string, body: unknown) =>
    request(`${p(prof, slug)}/generate-images`, json(body)),
  generateAllScenes: (prof: string, slug: string, body: unknown) =>
    request<{ started: string | null; note?: string }>(`${p(prof, slug)}/generate-all-scenes`, json(body)),
  regenerateImage: (prof: string, slug: string, sid: string, body: unknown) =>
    request(`${p(prof, slug)}/scenes/${sid}/regenerate-image`, json(body)),
  takes: (prof: string, slug: string, sid: string, body: unknown) =>
    request(`${p(prof, slug)}/scenes/${sid}/takes`, json(body)),
  keep: (prof: string, slug: string, sid: string, index: number, kept: boolean) =>
    request(`${p(prof, slug)}/scenes/${sid}/clips/${index}/keep`, json({ kept })),

  createClip: (prof: string, slug: string, body: unknown) =>
    request(`${p(prof, slug)}/clips`, json(body)),
  generateClip: (prof: string, slug: string, cid: string) =>
    request(`${p(prof, slug)}/clips/${cid}/generate`, { method: "POST" }),
  generateAllClips: (prof: string, slug: string) =>
    request(`${p(prof, slug)}/clips/generate-all`, { method: "POST" }),
  generateAllClipsBatch: (prof: string, slug: string, body: unknown) =>
    request<{ started: string | null; note?: string }>(`${p(prof, slug)}/generate-all-clips-batch`, json(body)),
  patchClip: (prof: string, slug: string, cid: string, body: unknown) =>
    request(`${p(prof, slug)}/clips/${cid}`, patch(body)),
  resetClip: (prof: string, slug: string, cid: string) =>
    request(`${p(prof, slug)}/clips/${cid}/reset`, { method: "POST" }),
  deleteClip: (prof: string, slug: string, cid: string) =>
    request(`${p(prof, slug)}/clips/${cid}`, { method: "DELETE" }),
  keepClip: (prof: string, slug: string, cid: string, kept: boolean) =>
    request(`${p(prof, slug)}/clips/${cid}/keep`, json({ kept })),
  addClipAudio: (prof: string, slug: string, cid: string, form: FormData) =>
    request(`${p(prof, slug)}/clips/${cid}/add-audio`, { method: "POST", body: form }),
  mergeClipAudio: (prof: string, slug: string, cid: string) =>
    request(`${p(prof, slug)}/clips/${cid}/merge-audio`, { method: "POST" }),
  removeClipAudio: (prof: string, slug: string, cid: string) =>
    request(`${p(prof, slug)}/clips/${cid}/audio`, { method: "DELETE" }),
  produce: (prof: string, slug: string, body: unknown) =>
    request<{ started: string; estimate: { images: number; clips: number; cost_usd: number } }>(
      `${p(prof, slug)}/produce`, json(body)),
  direct: (prof: string, slug: string, body: unknown) =>
    request<{ started: string; estimate: { num_scenes: number; images: number; clips: number; cost_usd: number } }>(
      `${p(prof, slug)}/direct`, json(body)),
  // style consistency
  scoreConsistency: (prof: string, slug: string) =>
    request<ConsistencyResult>(`${p(prof, slug)}/score-consistency`, { method: "POST" }),

  // captions
  generateCaption: (prof: string, slug: string, body: { platform: string; tone: string }) =>
    request<CaptionResult>(`${p(prof, slug)}/generate-caption`, json(body)),
  getCaptions: (prof: string, slug: string) =>
    request<Record<string, CaptionResult>>(`${p(prof, slug)}/captions`),
  deleteCaption: (prof: string, slug: string, platform: string) =>
    request(`${p(prof, slug)}/captions/${platform}`, { method: "DELETE" }),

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
  importZip: (prof: string, form: FormData) =>
    request<Project>(`/profiles/${prof}/import-zip`, { method: "POST", body: form }),
  backupAll: (prof: string) =>
    downloadFile(`/profiles/${prof}/backup-all.zip`, "GET", `${prof}-full-backup.zip`),

  // sequence
  getSequence: (prof: string, slug: string) =>
    request<{ sequence: { id: string; file: string; model: string; duration_s: number | null; kept: boolean; status: string }[]; total_duration: number }>(
      `${p(prof, slug)}/sequence`),
  setSequence: (prof: string, slug: string, clipIds: string[], previous?: string[]) =>
    request(`${p(prof, slug)}/sequence`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clip_ids: clipIds, previous }),
    }),
  renderSequence: (prof: string, slug: string) =>
    request(`${p(prof, slug)}/sequence/render`, { method: "POST" }),

  stitch: (prof: string, slug: string) =>
    request(`${p(prof, slug)}/stitch`, { method: "POST" }),
  export: (prof: string, slug: string) =>
    request<{ dir: string; files: string[] }>(`${p(prof, slug)}/export`, {
      method: "POST",
    }),
  history: (prof: string, slug: string, params = "") =>
    request<HistoryRow[]>(`${p(prof, slug)}/history${params}`),
};

async function downloadFile(path: string, method: string, filename?: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (_authToken) headers["Authorization"] = `Bearer ${_authToken}`;
  const response = await fetch(`${API_BASE}${path}`, { method, headers });
  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = await response.json();
      message = body?.error?.message ?? body?.detail?.message ?? message;
    } catch { /* not json */ }
    throw new Error(message);
  }
  if (!filename) {
    const disposition = response.headers.get("Content-Disposition") ?? "";
    filename = disposition.match(/filename="(recovered-[a-f0-9]+-\d+\.(?:mp4|png|jpg|webp))"/)?.[1];
    if (!filename) throw new Error("Missing result filename.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportForPlatform(prof: string, slug: string, platform: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (_authToken) headers["Authorization"] = `Bearer ${_authToken}`;
  const response = await fetch(
    `${API_BASE}/profiles/${prof}/projects/${slug}/export/${platform}`,
    { method: "POST", headers },
  );
  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = await response.json();
      message = body?.error?.message ?? body?.detail?.message ?? message;
    } catch { /* not json */ }
    throw new Error(message);
  }
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename=(.+)/);
  const filename = match ? match[1] : `${slug}-${platform}.mp4`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const media = (prof: string, slug: string, file: string) =>
  `${API_BASE}/profiles/${prof}/projects/${slug}/media/${file}`;

export const profileMedia = (prof: string, file: string) =>
  `${API_BASE}/profiles/${prof}/media/${file}`;
