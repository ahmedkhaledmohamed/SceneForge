import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Picker } from "./Controls";
import Icon from "./Icon";
import { shotLabel } from "./GenerationReview";
import { api, media, profileMedia, RequestRejected } from "../api";
import type { Scene, VisualMemory } from "../types";
import { toastOk } from "./toast";

type Props = {
  prof: string; slug: string; scene: Scene; frame?: string; video: boolean;
  count: number; limit: number; disabled: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  pick: (file: string) => void;
};

type Pin = NonNullable<Scene["memory_pins"]>[number];

function PinnedViews({ pin, url, disabled, save, detach }: {
  pin: Pin; url: (path: string) => string; disabled: boolean;
  save: (selected: number[]) => void; detach: () => void;
}) {
  const views = pin.all_views ?? pin.files;
  const [selected, setSelected] = useState(pin.files);
  const indices = views.flatMap((path, i) => selected.includes(path) ? [i] : []);
  const changed = views.some(path => selected.includes(path) !== pin.files.includes(path));
  return <article>
    <div className="section-line"><b>{pin.name} · v{pin.version} · {pin.scope}</b>
      <button disabled={disabled} onClick={detach}>Unpin</button></div>
    {pin.instructions && <p>{pin.instructions}</p>}
    <div className="memory-views">{views.map((path, i) =>
      <label key={path}><img src={url(path)} alt="" />
        <input type="checkbox" disabled={disabled} checked={selected.includes(path)}
          aria-label={pin.name + " view " + (i + 1)}
          onChange={e => setSelected(e.target.checked ? [...selected, path] : selected.filter(p => p !== path))} />
        View {i + 1}</label>)}</div>
    <p>{indices.length} of {views.length} views selected. {pin.instructions && "Instructions stay pinned."}
      <button disabled={disabled || !changed} onClick={() => save(indices)}>Save views</button></p>
  </article>;
}

export default function MemoryPicker({ prof, slug, scene, frame, video, count, limit, disabled, run, pick }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, edit] = useState<VisualMemory | { creationId: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [source, setSource] = useState(false);
  const [versions, select] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const library = useQuery({
    queryKey: ["visual-memory", prof, slug],
    queryFn: () => api.memory(prof, slug), enabled: open,
  });
  const shot = scene.active_shot ?? null;
  const angle = scene.shots?.find(s => s.id === shot);
  const target = shotLabel(scene.id) + (angle ? " · " + angle.name : "");
  const pins = (scene.memory_pins ?? []).filter(p => p.shot_id === shot);
  const current = editing && "id" in editing ? editing : null;
  const last = current?.versions.at(-1);
  const usage = useQuery({
    queryKey: ["memory-pins", prof, slug, current?.scope, current?.id, current?.versions.length],
    queryFn: () => api.memoryPins(prof, slug, current!), enabled: open && !!current,
    retry: false,
  });
  const checking = !!current && (usage.isFetching || !usage.data || usage.isError);
  const url = (path: string) => media(prof, slug, path);
  function newEntry() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return { creationId: Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("") };
  }
  function show(save: boolean) {
    setOpen(true);
    setRemoving(false);
    setSource(save);
    edit(save ? newEntry() : null);
    setError("");
    modal.current?.showModal();
  }
  function submit(action: () => Promise<unknown>, close = false) {
    setError("");
    run(async () => {
      try {
        await action();
        if (close) modal.current?.close();
        else {
          edit(null);
          select({});
          await library.refetch();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        await library.refetch();
      }
    });
  }
  function apply(id: string, action: string, item?: VisualMemory, index?: number) {
    submit(async () => {
      const result = await api.applyMemory(prof, slug, scene.id, {
        id, action, scope: item?.scope, index, shot_id: shot, expected: item?.versions.length,
        version: versions[id] ?? item?.versions.length, previous: pins.find(pin => pin.id === id)?.version,
      });
      if (result.frame) pick(result.frame);
      toastOk(result.frame ? "Frame added to this shot." : "Updated memory for " + target);
    }, true);
  }
  return <div className="visual-memory">
    <div className="section-line">
      <button disabled={disabled} onClick={() => show(false)}>Visual memory{pins.length ? " · " + pins.length : ""}</button>
      {frame && <button disabled={disabled} onClick={() => show(true)}>Save to memory</button>}
    </div>
    {!video && pins.map(pin => <button key={pin.id} onClick={() => show(false)} disabled={disabled}>
      {pin.files.length ? <img alt="" src={url(pin.files[0])} /> : "No views · "} {pin.name} · v{pin.version}</button>)}
    <dialog className="take-history" ref={modal} aria-label="Visual memory" onClose={() => setOpen(false)}>
      <div className="section-line"><strong>Visual memory</strong>
        <button className="icon-close" aria-label="Close visual memory" onClick={() => modal.current?.close()}><Icon name="close" /></button></div>
      {error && <p role="alert">{error}</p>}
      {current && <section className="memory-usage" aria-label="Pinned versions">
        <strong>{removing ? "Remove " + last?.name + " from the " + current.scope + " library?" : "Pinned versions"}</strong>
        <p>{removing ? "This removes all versions from the picker. Saved media and pinned copies stay in place."
          : "Saving a new version leaves these pins unchanged. Choose the new version in each shot to update it."}</p>
        {usage.isFetching ? <span role="status">Checking pinned versions…</span> : usage.isError ?
          <p role="alert">Couldn’t check pins. Reopen the library or <button onClick={() => usage.refetch()}>Retry</button></p> :
          usage.data?.length ? <ul>{usage.data.map((pin, i) => <li key={i}>
            <b>v{pin.version}</b> · {pin.project} · {shotLabel(pin.scene)}{pin.shot && " · " + pin.shot}
          </li>)}</ul> : <span>No shots use this memory.</span>}
      </section>}
      {removing && current ? <div className="section-line">
        <button onClick={() => { setRemoving(false); edit(null); }}>Back</button>
        <button disabled={disabled || checking} onClick={() =>
          submit(() => api.archiveMemory(prof, slug, { scope: current.scope, id: current.id, expected: current.versions.length }))
        }>Remove from library</button>
      </div> : editing ? <form onSubmit={event => {
        event.preventDefault();
        if (checking || disabled) return;
        const data = new FormData(event.currentTarget);
        const files = data.getAll("files").filter(f => f instanceof File && f.size);
        data.delete("files");
        if (current) {
          data.set("scope", current.scope);
          data.set("key", current.id);
          data.set("expected", String(current.versions.length));
          data.set("retain", String(data.has("keep")));
        } else if ("creationId" in editing) {
          data.set("creation_id", editing.creationId);
        }
        submit(async () => {
          if (source && frame) {
            const response = await fetch(url(frame));
            if (!response.ok) throw Error("Choose an available image.");
            data.append("files", await response.blob(), frame.split("/").pop());
          }
          files.forEach(file => data.append("files", file));
          try {
            await api.saveMemory(prof, slug, data);
          } catch (e) {
            if (e instanceof RequestRejected || !("creationId" in editing)) throw e;
            const result = await library.refetch();
            if (!result.isSuccess || !result.data.some(item =>
              item.scope === data.get("scope") && item.creation_id === editing.creationId)) {
              throw Error("Couldn’t confirm the upload. Try saving again from this form.");
            }
            toastOk("Found your saved memory. Check the saved version in the library.");
            return;
          }
          toastOk("Saved to memory. Pinned versions stay unchanged.");
        });
      }}>
        <label>Name<input required name="name" maxLength={80} defaultValue={last?.name} /></label>
        <label>Category<input required name="kind" maxLength={40} list="memory-kinds" defaultValue={last?.kind ?? "Character"} /></label>
        <datalist id="memory-kinds">{["Character","Place","Object","Style","Reference"].map(k => <option key={k}>{k}</option>)}</datalist>
        <label>Instructions<textarea name="instructions" maxLength={1000} defaultValue={last?.instructions} /></label>
        {!current && <label>Available to<select name="scope"><option value="project">This project only</option>
            <option value="profile">All projects and members of this profile</option></select></label>}
        {last && <label><input name="keep" type="checkbox" defaultChecked /> Keep {last.files.length} existing views</label>}
        {frame && <label><input type="checkbox" checked={source} onChange={e => setSource(e.target.checked)} />
          <img alt="" src={url(frame)} /> Include this frame</label>}
        <label>Upload views · up to 8 in total<input name="files" type="file" multiple accept="image/*" /></label>
        <div className="section-line"><button type="button" onClick={() => { setError(""); edit(null); }}>Back</button>
          <button disabled={disabled || checking}>{current ? "Save new version" : "Save memory"}</button></div>
      </form> : <>
        <p>{video ? "Choose one view as a new frame for " : "Pin views and instructions to "} <b>{target}</b>.
          {video ? " The video model determines how it uses the frame." : " Other shots keep their own versions."}</p>
        <button disabled={disabled} onClick={() => { edit(newEntry()); setSource(false); }}>Add memory</button>
        {open && !video && pins.map(pin => <PinnedViews key={JSON.stringify([pin.id, pin.version, pin.files])}
          pin={pin} url={url} disabled={disabled} detach={() => apply(pin.id, "detach")}
          save={selected => submit(async () => {
            await api.applyMemory(prof, slug, scene.id, { action: "views", id: pin.id, shot_id: shot,
              previous: pin.version, previous_files: pin.files, views: pin.all_views ?? pin.files, selected });
            toastOk("Updated views for " + target);
          }, true)} />)}
        {library.isLoading && <p>Loading views…</p>}
        {library.isError && <button onClick={() => library.refetch()}>Retry library</button>}
        {library.data?.length === 0 && <p>Save a take or upload a character, place, object or style to reuse here.</p>}
        {library.data?.map(item => {
          const version = versions[item.id] ?? item.versions.length;
          const entry = item.versions[version - 1];
          const pin = pins.find(p => p.id === item.id);
          const total = pin?.version === version ? count : count - (pin?.files.length ?? 0) + entry.files.length;
          return <article key={item.id}>
            <div className="section-line"><b>{entry.name}</b>
              {item.versions.length === 1 ? <small>v1</small> :
                <Picker label={"Version of " + entry.name} value={String(version)}
                  onChange={value => select({ ...versions, [item.id]: Number(value) })}
                  options={item.versions.map((_, i) => ({
                    value: String(i + 1), label: "v" + (i + 1) + (i + 1 === item.versions.length ? " · latest" : ""),
                  }))} />}</div>
            <small>{entry.kind} · {item.scope} {pin && " · pinned v" + pin.version}</small>
            <p>{entry.instructions}</p>
            <div className="memory-views">{entry.files.map((path, i) => {
              const img = <img alt={entry.name + " view " + (i+1)} src={item.scope === "profile" ? profileMedia(prof, path) : url(path)} />;
              return video ? <button key={path} disabled={disabled} onClick={() => apply(item.id, "frame", item, i)}>
                {img}Use frame</button> : <span key={path}>{img}</span>;
            })}</div>
            {!video && pin?.all_views && pin.version !== version && <small>Switching versions includes all views of the new version.</small>}
            {!video && <p>Reference slots · {Math.min(total, limit)} of {limit} used{total > limit && " · " + (total - limit) + " skipped"}
              <button className="pin-action" disabled={disabled || pin?.version === version} onClick={() => apply(item.id, "pin", item)}>
                {pin?.version === version ? "Pinned" : "Pin to shot"} · v{version}</button></p>}
            <div className="section-line"><button disabled={disabled} onClick={() => { setRemoving(false); edit(item); setSource(false); }}>Edit latest</button>
              <button disabled={disabled} onClick={() => { setRemoving(true); edit(item); }}>Remove from library</button></div>
          </article>;
        })}
      </>}
    </dialog>
  </div>;
}
