import { BetaMediaNotice, useBatchBalance } from "./GenerationReview";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, media, profileMedia, type AssistantReply } from "../api";
import { useDecision } from "./Controls";
import type { ModelInfo, Project, Scene } from "../types";
import CreativeAssistant from "./CreativeAssistant";
import { plannedPrice, reviewName as modelName } from "./ModelPills";
import { toastOk } from "./toast";

const formats = ["wide", "hero", "detail", "overhead", "transition", "broll"];
const dollars = (n: number) => "$" + n.toFixed(6).replace(/0{1,4}$/, "");

export default function Storyboard({
  project: p,
  scene,
  locked,
  canPlan,
  choices,
  models,
  seconds,
  remaining,
  refresh,
  close,
  open,
}: {
  project: Project;
  scene: Scene;
  locked: boolean;
  canPlan: boolean;
  choices: { image: string; video: string };
  models?: Record<string, ModelInfo>;
  seconds?: number;
  remaining?: number;
  refresh: () => Promise<void>;
  close: () => void;
  open: (id: string) => void;
}) {
  const { profile, slug } = p;
  const canAssist = Object.keys(p.assistant_models ?? {}).length > 0;
  const sceneName = "Shot " + (p.scenes.indexOf(scene) + 1);
  const dialog = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [selected, select] = useState([scene.id]);
  const [cast, choose] = useState(scene.character_id ?? "");
  const [planning, plan] = useState(false);
  const [reply, review] = useState<Pick<AssistantReply, "shot_revision" | "scene_revision">>();
  const [newScenes, split] = useState(true);
  const [rows, edit] = useState<{ description: string; composition: string; shot_type: string }[]>([]);
  const characters = [...p.characters, ...p.profile_characters];
  const current = characters.find((c) => c.id === cast);
  const blocked = busy || locked;
  const targets = p.scenes.filter((s) => selected.includes(s.id));
  const changes = useQuery({
    queryKey: ["continuity", profile, slug, scene.id],
    queryFn: () => api.continuity(profile, slug, scene.id),
    staleTime: 0,
  });
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
  }, [!!rows.length]);
  const decision = useDecision();
  function discard(apply: () => void) {
    decision.ask({title: "Discard storyboard draft?", detail: "Unsaved prompts will be lost. Existing images and clips stay in the project.",
      accept: "Discard draft", destructive: true, apply});
  }
  const dismiss = () => {
    if (!busy) rows.length ? discard(close) : close();
  };
  async function save(action: () => Promise<void>, openAfter?: string) {
    if (blocked) return;
    fail("");
    wait(true);
    try {
      await action();
      await refresh();
      if (openAfter) open(openAfter);
      else await changes.refetch();
    } catch (e) {
      fail(String(e));
      dialog.current?.scrollTo(0, 0);
    } finally {
      wait(false);
    }
  }
  const image = models?.[choices.image],
    video = models?.[choices.video];
  const duration = seconds && video?.estimates[seconds] != null ? seconds : (video?.default_seconds ?? 5);
  const references = (s: Scene) =>
    (characters.find((c) => c.id === s.character_id)?.reference_images.length ?? 0) +
    p.refs.length +
    s.refs.length +
    Number(!!p.style.reference_image);
  const shotsFor = (s: Scene) => {
    const named = s.shots ?? [];
    const main = !named.length || !s.active_shot || s.images.some((t) => !t.meta.context?.shot_id);
    return main ? [{ id: "", name: "Original angle" }, ...named] : named;
  };
  const library = useQuery({
    queryKey: ["visual-memory", profile, slug],
    queryFn: () => api.memory(profile, slug),
  });
  const [memoryId, chooseMemory] = useState("");
  const memory = library.data?.find(item => item.id === memoryId);
  const [exceptions, exclude] = useState<string[]>([]);
  const [skipped, skip] = useState<string[]>([]);
  const [reviewing, showReview] = useState(false);
  const stop = useRef(false);
  const cancelRemaining = useRef(false);
  const [position, progress] = useState(0);
  useEffect(() => () => { stop.current = true; }, []);
  const frames = p.scenes.flatMap((s, i) => shotsFor(s).map(shot => {
    const key = JSON.stringify([s.id, shot.id]);
    const index = shot.id === (s.active_shot ?? "") ? s.selected_image : s.shot_selections?.[shot.id];
    const take = index != null ? s.images[index] : undefined;
    const pins = s.memory_pins?.filter(pin => (pin.shot_id ?? "") === shot.id) ?? [];
    const issue = take && changes.data?.changes[take.file];
    return { key, scene: s.id, shot: shot.id || null, label: 'Shot ' + (i+1) + ' · ' + shot.name,
      take, pins, reason: [issue, ...(take?.direction_changes ?? [])].filter(Boolean).join(", ") };
  }));
  const affected = frames.filter(frame => frame.take && frame.reason);
  const included = affected.filter(frame => !skipped.includes(frame.key));
  const regenerate = included.map(frame => ({ scene: frame.scene, shot: frame.shot, file: frame.take!.file }));
  const batch = { model: choices.image, options: 1, regenerate };
  const quote = useQuery({
    queryKey: ["replacement-review", profile, slug, batch],
    queryFn: () => api.imageBatchEstimate(profile, slug, batch),
    enabled: reviewing && !!included.length && !busy,
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false,
  });
  const estimateRows = quote.data;
  const balance = useBatchBalance(p, reviewing ? estimateRows : undefined);
  const assign = frames.filter(f => selected.includes(f.scene) && !exceptions.includes(f.key))
    .map(f => ({ scene: f.scene, shot: f.shot, previous: f.pins.find(pin => pin.id === memoryId)?.version ?? null }));
  async function regenerateShots() {
    if (!estimateRows || !included.length || quote.isFetching || quote.error) return;
    stop.current = false;
    cancelRemaining.current = false;
    let confirmation = estimateRows.confirmation;
    try {
      for (let i = 0; i < included.length && !stop.current; i++) {
        progress(i + 1);
        const result = await api.generateAllScenes(profile, slug, { ...batch, regenerate: regenerate.slice(i), confirmation });
        if (cancelRemaining.current && result.queue_id) {
          await api.cancelImageQueue(profile, slug, result.queue_id);
          toastOk("Unsent shots canceled. Completed images are saved.");
          break;
        }
        if (!result.next_confirmation) {
          toastOk(result.note ?? "Generation started. Previous selections are kept.");
          break;
        }
        confirmation = result.next_confirmation;
      }
    } finally {
      progress(0);
      showReview(false);
      await refresh();
      await changes.refetch();
    }
  }
  const counts = rows.length
    ? rows.map(() => (newScenes ? references(scene) - scene.refs.length : references(scene)))
    : p.scenes.flatMap((s) => shotsFor(s).map(() => references(s)));
  const priced =
    image &&
    video &&
    !image.preview_reason &&
    !video.preview_reason &&
    !image.price_unavailable &&
    !video.price_unavailable &&
    image.estimates[5] != null &&
    video.estimates[duration] != null;
  const estimate = priced
    ? counts.reduce((sum, n) => sum + plannedPrice(image, 5, n) + plannedPrice(video, duration, 0), 0)
    : null;
  const hold = priced ? counts.length * (image.estimates[5] + video.estimates[duration]) : null;
  return (
    <dialog
      ref={dialog}
      className="storyboard"
      aria-label="Storyboard"
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        dismiss();
      }}
    >
      {decision.dialog}
      <div className="section-line board-tools">
        <strong>
          {rows.length ? "Review storyboard" : "Storyboard"} · {p.name}
        </strong>
        <button disabled={busy} onClick={dismiss}>
          Close
        </button>
      </div>
      <div className="board-cost">
        <b>
          {rows.length ? "Draft" : "New generation"} · {counts.length} {counts.length === 1 ? "shot" : "shots"} ·{" "}
          {estimate == null ? "Check model prices" : estimate === 0 ? "Free" : "~" + dollars(estimate)}
        </b>
        <span>
          One new image and one {duration}s clip per shot with {modelName(choices.image)} and{" "}
          {modelName(choices.video)}.
          {canAssist ? " Text requests and retries are separate." : !!estimate && " Retries are separate."}
        </span>
        {hold != null && hold > 0 && (estimate !== hold || (remaining != null && hold > remaining)) && (
          <span>
            Combined reservations {dollars(hold)}
            {remaining != null && hold > remaining && " · Over remaining budget"}
          </span>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {rows.length ? (
        <>
          <p>Start separate shots or try more angles of {sceneName}. Your existing images and clips stay in place.</p>
          <select
            aria-label="Add plan as"
            disabled={busy}
            value={newScenes ? "scenes" : "shots"}
            onChange={(e) => split(e.target.value === "scenes")}
          >
            <option value="shots">Angles of {sceneName}</option>
            <option value="scenes">{scene.character_id ? "New shots · Keep character" : "New shots"}</option>
          </select>
          {rows.map((row, i) => (
            <fieldset key={i} disabled={busy}>
              <legend>{newScenes ? "Shot" : "Angle"} {i + 1}</legend>
              <select
                aria-label={"Framing " + (i + 1)}
                value={row.shot_type}
                onChange={(e) => edit(rows.map((v, j) => (i === j ? { ...v, shot_type: e.target.value } : v)))}
              >
                {formats.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
              <textarea
                aria-label={"Prompt " + (i + 1)}
                value={row.description}
                maxLength={3500}
                onChange={(e) => edit(rows.map((v, j) => (i === j ? { ...v, description: e.target.value } : v)))}
              />
              <input
                aria-label={"Camera direction " + (i + 1)}
                placeholder="Camera and framing"
                maxLength={400}
                value={row.composition}
                onChange={(e) => edit(rows.map((v, j) => (i === j ? { ...v, composition: e.target.value } : v)))}
              />
              <button
                disabled={!i}
                onClick={() => {
                  const next = [...rows];
                  next.splice(i - 1, 0, ...next.splice(i, 1));
                  edit(next);
                }}
              >
                Move up
              </button>
              <button disabled={rows.length === 1} onClick={() => edit(rows.filter((_, j) => i !== j))}>
                Remove
              </button>
            </fieldset>
          ))}
          <button
            disabled={busy || rows.length >= 20}
            onClick={() => edit([...rows, { description: "", composition: "", shot_type: "detail" }])}
          >
            Add another shot
          </button>
          <button
            disabled={busy}
            onClick={() => {
              discard(() => edit([]));
            }}
          >
            Discard draft
          </button>
          <button
            className="action"
            disabled={blocked || rows.some((r) => !r.description.trim() || r.description.length > 3500)}
            onClick={() =>
              save(async () => {
                await api.applyShotList(profile, slug, {
                  shots: rows,
                  scene_id: newScenes ? undefined : scene.id,
                  character_id: newScenes ? scene.character_id : undefined,
                  revision: newScenes ? reply?.scene_revision : reply?.shot_revision,
                });
                edit([]);
                toastOk("Storyboard saved. No media generated.");
              })
            }
          >
            {newScenes ? "Add shots" : "Add angles"}
          </button>
        </>
      ) : (
        <>
          <div className="section-line">
            <strong>
              {p.scenes.length} {p.scenes.length === 1 ? "shot" : "shots"}
            </strong>
            <button
              className={canAssist ? undefined : "action"}
              disabled={blocked || !changes.data || changes.isFetching || changes.isError}
              onClick={() => {
                review(changes.data);
                split(true);
                edit([{ description: "", composition: "", shot_type: "wide" }]);
              }}
            >
              Add manually
            </button>
            {canAssist && <button className="action" disabled={blocked || !canPlan} onClick={() => plan(true)}>
              Plan with AI
            </button>}
          </div>
          <p>Plan from {sceneName}. Select shots to share a character, or open a frame to work on it.</p>
          {changes.isFetching && <p role="status">Checking references…</p>}
          {changes.isError && <p role="alert">Could not verify reference changes.</p>}
          <details className="board-memory">
            <summary>Share visual memory · {assign.length} {assign.length === 1 ? "shot" : "shots"}</summary>
            <p>Select shots below, then exclude individual angles here. Other pinned memories stay in place.</p>
            <select aria-label="Shared memory" disabled={blocked} value={memoryId} onChange={e => chooseMemory(e.target.value)}>
              <option value="">Choose a saved memory</option>
              {library.data?.map(item => <option key={item.id} value={item.id}>
                {item.versions.at(-1)?.name} · v{item.versions.length} · {item.scope}
              </option>)}
            </select>
            {library.isError && <p role="alert">Could not load saved memories.</p>}
            {frames.filter(f => selected.includes(f.scene)).map(f =>
              <label key={f.key}><input type="checkbox" checked={!exceptions.includes(f.key)} disabled={blocked}
                onChange={e => exclude(e.target.checked ? exceptions.filter(k => k !== f.key) : [...exceptions, f.key])}/>
                {f.label} {f.pins.map(pin => pin.name + " v" + pin.version).join(", ")}</label>)}
            <button disabled={blocked || !assign.length || !memory} onClick={() => memory && save(async () => {
              await api.applyMemory(profile, slug, scene.id, { action: "pin", targets: assign,
                id: memory.id, scope: memory.scope, version: memory.versions.length, expected: memory.versions.length });
              toastOk("Memory pinned to " + assign.length + " shots");
            })}>Pin to {assign.length} shots</button>
          </details>
          <button disabled={blocked || changes.isFetching || changes.isError || (!affected.length && !reviewing)}
            onClick={() => showReview(!reviewing)}>{reviewing ? "Close review" : "Review changed shots · " + affected.length}</button>
          {reviewing && <section className="board-memory">
            <p>One new image per checked shot using {modelName(choices.image)}. Current selections stay in place.</p>
            {affected.map(f => {
              const row = estimateRows?.rows[included.indexOf(f)];
              return <article key={f.key}>
                <label><input type="checkbox" disabled={blocked} checked={!skipped.includes(f.key)}
                  onChange={e => skip(e.target.checked ? skipped.filter(k => k !== f.key) : [...skipped, f.key])}/>
                  <img width="68" src={media(profile, slug, f.take!.file)} alt="Previous selection"/>
                  {f.label} · {f.reason}</label>
                {row && !quote.isFetching && !quote.error && <>
                  <strong>Estimate {dollars(row.predicted_usd!)} · maximum {dollars(row.max_usd!)}</strong>
                  <p>References · {row.references.join(", ") || "None"}</p>
                  {!!row.omitted_references.length && <p>Excluded by model · {row.omitted_references.join(", ")}</p>}
                  <details><summary>Prompt</summary>{row.prompt}</details>
                </>}
              </article>;
            })}
            {quote.isFetching && <p role="status">Checking prices…</p>}
            {quote.error && <p role="alert">{String(quote.error)}</p>}
            {!!position ? <button disabled={position >= included.length} onClick={e => {
              cancelRemaining.current = true;
              stop.current = true; e.currentTarget.disabled = true;
            }}>Stop after shot {position} of {included.length}</button> :
              !!included.length && estimateRows && !quote.isFetching && !quote.error && <>
                {balance.details}
                {p.beta_media && estimateRows.cost_usd > 0 && <BetaMediaNotice models={estimateRows.models} />}
                <p>{estimateRows.enhancement && "Includes prompt enhancement. "}{estimateRows.budget_usd > 0 && "Project remaining " + dollars(estimateRows.budget_usd - estimateRows.spent_usd)}</p>
                <button className="action" disabled={blocked || balance.blocked || changes.isFetching || changes.isError}
                  onClick={() => save(regenerateShots)}>Generate {included.length} · up to {dollars(estimateRows.cost_usd)}</button>
              </>}
          </section>}
          <div className="board-scenes">
            {p.scenes.map((s, i) => {
              const character = characters.find((c) => c.id === s.character_id);
              const shots = shotsFor(s);
              return (
                <article key={s.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(s.id)}
                      disabled={blocked}
                      onChange={(e) =>
                        select(e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id))
                      }
                    />
                    Shot {i + 1} · {character?.name ?? "No character"}
                  </label>
                  <p>{s.description}</p>
                  {image && references(s) > (image.max_refs ?? 0) && (
                    <small>
                      Only {image.max_refs ?? 0} of {references(s)} references fit.
                    </small>
                  )}
                  {shots.map((shot) => {
                    const takes = s.images.filter((t) => (t.meta.context?.shot_id ?? "") === shot.id);
                    const index =
                      shot.id === (s.active_shot ?? "") ? s.selected_image : s.shot_selections?.[shot.id];
                    const take = (index != null ? s.images[index] : null) ?? takes.at(-1);
                    const issue = take && changes.data?.changes[take.file];
                    const old = takes.filter((t) => t !== take && changes.data?.changes[t.file]).length;
                    return (
                      <div key={shot.id}>
                      <button
                        className="board-frame"
                        disabled={blocked}
                        onClick={() =>
                          save(async () => {
                            if ((s.active_shot ?? "") !== shot.id)
                              await api.patchScene(profile, slug, s.id, {
                                previous_scene: {
                                  description: s.description,
                                  pose: s.pose,
                                  style_override: s.style_override,
                                  direction: s.direction,
                                  active_shot: s.active_shot ?? null,
                                },
                                previous_shots: s.shots ?? [],
                                active_shot: shot.id || null,
                              });
                          }, s.id)
                        }
                      >
                        {take ? (
                          <img src={media(profile, slug, take.file)} alt="" />
                        ) : (
                          <span className="blank-frame">+</span>
                        )}
                        <span>
                          {shot.name}
                          <small>
                            {takes.length} {takes.length === 1 ? "take" : "takes"}
                          </small>
                          {issue && <em>{issue}</em>}
                          {old > 0 && (
                            <em>
                              {old} other {old === 1 ? "take" : "takes"} with changed references
                            </em>
                          )}
                          {take && !take.meta.reference_hashes && <small>Reference history unavailable</small>}
                          {!!take?.direction_changes?.length && (
                            <em>Changed · {take.direction_changes.join(", ")}</em>
                          )}
                        </span>
                      </button>
                      {take && index != null && <button disabled={blocked} onClick={() => save(async () => {
                        const res = await fetch(media(profile, slug, take.file));
                        if (!res.ok) throw new Error("Could not load this frame.");
                        const body = new FormData();
                        body.set("scope", "project");
                        body.set("name", ("Shot " + (i+1) + " · " + shot.name).slice(0,80));
                        body.set("kind", "Anchor");
                        body.set("files", await res.blob(), take.file.split("/").at(-1)!);
                        const saved = await api.saveMemory(profile, slug, body);
                        await library.refetch();
                        chooseMemory(saved.id);
                        select(p.scenes.slice(i+1).map(scene => scene.id));
                        exclude([]);
                        const panel = dialog.current?.querySelector<HTMLDetailsElement>("details.board-memory");
                        if (panel) { panel.open = true; panel.scrollIntoView({block:"center"}); }
                      })}>Save as anchor</button>}
                      </div>
                    );
                  })}
                </article>
              );
            })}
          </div>
          <div className="section-line">
            <strong>Character · {targets.length} selected</strong>
            <button disabled={blocked} onClick={() => select(p.scenes.map((s) => s.id))}>
              Select all shots
            </button>
          </div>
          <div className="board-cast">
            <select
              disabled={blocked}
              aria-label="Storyboard character"
              value={cast}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">No character</option>
              {characters.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name} · {c.reference_images.length} views
                </option>
              ))}
            </select>
            <button
              disabled={
                blocked ||
                !targets.length ||
                (cast !== "" && !current) ||
                targets.every((s) => (s.character_id ?? "") === cast)
              }
              onClick={() =>
                save(async () => {
                  await api.castScenes(
                    profile,
                    slug,
                    Object.fromEntries(targets.map((s) => [s.id, s.character_id])),
                    cast || null,
                  );
                  toastOk("Character updated. Existing takes preserved.");
                })
              }
            >
              Apply to selected shots
            </button>
          </div>
          {current && (
            <>
              <p>{current.description}</p>
              <div className="board-portraits">
                {current.reference_images.map((ref, i) => (
                  <img
                    key={ref}
                    alt={current.name + " view " + (i + 1)}
                    src={current.id.startsWith("pchar-") ? profileMedia(profile, ref) : media(profile, slug, ref)}
                  />
                ))}
                {!current.reference_images.length && (
                  <small>Add a reference before generating with this identity.</small>
                )}
              </div>
            </>
          )}
          {current?.id.startsWith("pchar-") && (
            <details>
              <summary>Add views to {current.name}</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget,
                    data = new FormData(form);
                  decision.ask({
                    title: "Add character views?",
                    detail: "Future images in every project using this character can use these views.",
                    accept: "Add views", apply: () => save(async () => {
                    await api.addProfileCharacterRef(profile, current.id, data);
                    form.reset();
                    await cache.invalidateQueries({ queryKey: ["profile", profile] });
                    toastOk("Views added. Check the storyboard for changed references.");
                  }) });
                }}
              >
                <input type="file" name="files" aria-label="Additional views" accept="image/*" multiple required />
                <button disabled={blocked}>Add views</button>
              </form>
            </details>
          )}
          <details>
            <summary>Save a new character or version</summary>
            <p>
              Use a new name for each version. Upload several angles together. Characters are available across this
              profile’s projects.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const data = new FormData(form);
                save(async () => {
                  const saved = await api.addProfileCharacter(profile, data);
                  choose(saved.id);
                  form.reset();
                  await cache.invalidateQueries({ queryKey: ["profile", profile] });
                  toastOk("Character saved. Apply it to the selected shots.");
                });
              }}
            >
              <input
                name="name"
                required
                maxLength={100}
                pattern=".*\S.*"
                placeholder="Character name"
                aria-label="Character name"
              />
              <textarea
                name="description"
                maxLength={800}
                placeholder="Identity details to preserve"
                aria-label="Character description"
              />
              <input type="file" name="files" aria-label="Character views" accept="image/*" multiple required />
              <button disabled={blocked}>Save character</button>
            </form>
          </details>
        </>
      )}
      {canAssist && planning && (
        <CreativeAssistant
          models={p.assistant_models}
          prof={profile}
          slug={slug}
          scene={scene.id}
          shot={scene.active_shot ?? null}
          mode="image"
          draft={scene.description.slice(0, 4000)}
          close={() => plan(false)}
          plan={(result) => {
            review(result);
            plan(false);
            split(false);
            edit(
              (result.suggestions ?? []).map((description, i) => ({
                description,
                composition: "",
                shot_type: ["wide", "hero", "detail"][i],
              })),
            );
          }}
        />
      )}
    </dialog>
  );
}
