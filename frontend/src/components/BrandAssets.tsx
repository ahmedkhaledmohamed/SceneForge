import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, profileMedia } from "../api";
import Icon from "./Icon";
import { toastOk } from "./toast";

const categories = [
  ["logo", "Logo"],
  ["prop", "Product or object"],
  ["background", "Location"],
  ["style", "Style or colour reference"],
  ["other", "Other visual"],
] as const;
const categoryName = (role: string) => categories.find(([key]) => key === role)?.[1] ?? role;

/** The existing profile visual library, accessible before starting any project. */
export default function BrandAssets({ prof, name }: { prof: string; name: string }) {
  const cache = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [search, setSearch] = useState("");
  const [collection, setCollection] = useState("");
  const assets = useQuery({ queryKey: ["assets", prof, ""], queryFn: () => api.assets(prof) });
  const save = useMutation({
    mutationFn: (body: FormData) => api.addAsset(prof, body),
    onSuccess: async () => {
      form.current?.reset();
      setSearch("");
      setCollection("");
      await cache.invalidateQueries({ queryKey: ["assets", prof] });
      toastOk("Saved to this profile's visual library");
    },
    onSettled: () => { submitting.current = false; },
  });
  const rows = assets.data ?? [];
  const collections = [...new Set(rows.flatMap(asset => asset.tags))].sort();
  const needle = search.trim().toLowerCase();
  const visible = rows.filter(asset =>
    (!collection || asset.tags.includes(collection)) &&
    [asset.label, categoryName(asset.role), ...asset.tags].some(value => value.toLowerCase().includes(needle)));
  return <section className="brand-assets" aria-label="Brand assets">
    <h2>Brand assets</h2>
    <p className="muted">Save authorized product photos, logos, venue images and visual references for {name}.
      These belong to this profile, including its members. Use a separate profile for each client.</p>
    <form className="brief-editor brand-upload" ref={form} onSubmit={event => {
      event.preventDefault();
      if (submitting.current) return;
      const data = new FormData(event.currentTarget);
      const label = String(data.get("label") ?? "").trim();
      const file = data.get("file");
      if (!label || !(file instanceof File) || !file.size) return;
      data.set("label", label);
      submitting.current = true;
      save.mutate(data);
    }}>
      <fieldset disabled={save.isPending}>
        <label>Reference name<input name="label" required maxLength={100} placeholder="e.g. Approved product front view" /></label>
        <label>Category<select name="role" defaultValue="prop">
          {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Collections<input name="tags" maxLength={160} placeholder="e.g. spring, packaging" /></label>
        <label>Reference image<input type="file" name="file" required accept="image/png,image/jpeg,image/webp,image/heic,image/avif,.heic,.avif" /></label>
        <button type="submit"><Icon name="plus" size={16} />{save.isPending ? "Saving…" : "Save brand asset"}</button>
      </fieldset>
      {save.error && <p role="alert">{save.error.message}</p>}
    </form>
    <p className="muted">In Studio, open Visual library and choose individual images or a collection for a shot or all shots.
      References guide generation; they do not guarantee exact logo, text or product reproduction. Keep original artwork for final editing.</p>
    <div className="row brand-filters">
      <input type="search" aria-label="Search brand assets" placeholder="Search name, category or collection"
        value={search} onChange={e => setSearch(e.target.value)} />
      {!!collections.length && <select aria-label="Brand asset collection" value={collection} onChange={e => setCollection(e.target.value)}>
        <option value="">All collections</option>
        {collections.map(tag => <option key={tag}>{tag}</option>)}
      </select>}
    </div>
    {assets.isLoading && <p role="status">Loading brand assets…</p>}
    {assets.isError && <p role="alert">Could not load brand assets. <button onClick={() => assets.refetch()}>Retry</button></p>}
    {!assets.isLoading && !assets.isError && !visible.length && <p className="muted">{rows.length ? "No matching brand assets." : "No brand assets yet."}</p>}
    <div className="brand-asset-grid">
      {visible.map(asset => <article key={asset.id}>
        <img loading="lazy" src={profileMedia(prof, asset.file)} alt={asset.label} />
        <strong>{asset.label}</strong>
        <small>{categoryName(asset.role)}{asset.tags.length ? " · " + asset.tags.join(", ") : ""}</small>
        <a href={profileMedia(prof, asset.file)} download>Download original</a>
      </article>)}
    </div>
  </section>;
}
