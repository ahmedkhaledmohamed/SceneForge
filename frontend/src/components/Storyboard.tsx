import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, media, profileMedia, type AssistantReply } from "../api";
import type { ModelInfo, Project, Scene } from "../types";
import CreativeAssistant from "./CreativeAssistant";
import { plannedPrice } from "./ModelPills";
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
  const sceneName = "Scene " + (p.scenes.indexOf(scene) + 1);
  const modelName = (id: string) => id.replace("fake-image", "Demo Image").replace("fake-video", "Demo Video");
  const dialog = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [selected, select] = useState([scene.id]);
  const [cast, choose] = useState(scene.character_id ?? "");
  const [planning, plan] = useState(false);
  const [reply, review] = useState<Pick<AssistantReply, "shot_revision" | "scene_revision">>();
  const [newScenes, split] = useState(false);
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
  const dismiss = () => {
    if (!busy && (!rows.length || window.confirm("Discard this storyboard draft?"))) close();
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
    return main ? [{ id: "", name: "Main shot" }, ...named] : named;
  };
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
        e.preventDefault();
        dismiss();
      }}
    >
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
          {counts.length} {rows.length ? "draft" : "planned"} {counts.length === 1 ? "shot" : "shots"} ·{" "}
          {estimate == null ? "Check model prices" : estimate === 0 ? "Free" : "~" + dollars(estimate)}
        </b>
        <span>
          One new image and one {duration}s clip per shot with {modelName(choices.image)} and{" "}
          {modelName(choices.video)}. Text requests and retries are separate.
        </span>
        {hold != null && hold > 0 && (
          <span>
            Combined reservations {dollars(hold)}
            {remaining != null && hold > remaining && " · Over remaining budget"}
          </span>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {rows.length ? (
        <>
          <p>Use the prompts as shots in {sceneName} or as separate scenes. Existing takes stay in place.</p>
          <select
            aria-label="Add plan as"
            disabled={busy}
            value={newScenes ? "scenes" : "shots"}
            onChange={(e) => split(e.target.value === "scenes")}
          >
            <option value="shots">Shots in {sceneName}</option>
            <option value="scenes">New scenes with the same character</option>
          </select>
          {rows.map((row, i) => (
            <fieldset key={i} disabled={busy}>
              <legend>Shot {i + 1}</legend>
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
                placeholder="Camera movement and composition"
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
              if (window.confirm("Discard the draft?")) edit([]);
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
            {newScenes ? "Add scenes" : "Add shots"}
          </button>
        </>
      ) : (
        <>
          <div className="section-line">
            <strong>
              {p.scenes.length} {p.scenes.length === 1 ? "scene" : "scenes"}
            </strong>
            <button
              disabled={blocked || !changes.data || changes.isFetching || changes.isError}
              onClick={() => {
                review(changes.data);
                split(false);
                edit([{ description: "", composition: "", shot_type: "wide" }]);
              }}
            >
              Add manually
            </button>
            <button className="action" disabled={blocked || !canPlan} onClick={() => plan(true)}>
              Plan with AI
            </button>
          </div>
          <p>Plan from {sceneName}. Select scenes below to share a character. Open a frame to work on its shot.</p>
          {changes.isFetching && <p role="status">Checking references…</p>}
          {changes.isError && <p role="alert">Could not verify reference changes.</p>}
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
                    Scene {i + 1} · {character?.name ?? "No character"}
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
                      <button
                        className="board-frame"
                        key={shot.id}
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
                    );
                  })}
                </article>
              );
            })}
          </div>
          <div className="section-line">
            <strong>Character · {targets.length} selected</strong>
            <button disabled={blocked} onClick={() => select(p.scenes.map((s) => s.id))}>
              Select all scenes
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
              Apply to selected scenes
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
                  if (
                    !window.confirm(
                      "Add these views for future generations in every project using this character?",
                    )
                  )
                    return;
                  save(async () => {
                    await api.addProfileCharacterRef(profile, current.id, data);
                    form.reset();
                    await cache.invalidateQueries({ queryKey: ["profile", profile] });
                    toastOk("Views added. Check the storyboard for changed references.");
                  });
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
                  toastOk("Character saved. Apply it to the selected scenes.");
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
      {planning && (
        <CreativeAssistant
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
