# Agency readiness R9 — client brand kits

## Intended workflow

Use a separate existing profile for each client or creative brand. Open **Brand kit & memory** before the first campaign:
- Define shared audience, tone, visual style, formatting and brand constraints in creative direction.
- Upload authorized product photographs, logos, venue images, style/palette examples and other image references to Brand assets. Use collections for products or campaigns.
- Open Studio's Visual library to attach the relevant originals to the current shot or across the project. Selecting references is explicit, not automatic.
- Save useful generated frames to the existing visual library or versioned visual memory from Studio. Use the existing generation library for video takes and ordered original ZIP export.

The same profile API, lock, access controls and asset cache are reused. No new data model, automatic generation, client sharing, or budget policy. No paid calls. Members of a given profile can access its library; use a separate profile per client. Uploaded media are subject to existing image format, dimension and storage validations. HEIC/AVIF may be converted. Logo/typography/palette guidance is not deterministic artwork: preserve authorized originals for final editing and verify product/location fidelity before delivery. Video approval and formal brand font/color fields are not implemented.

## Design-partner input

The historical shared agency baseline reinforces the use cases of reference-driven product imagery, actual venue photos, ad variants, manual creative direction and external editing. It is a record of prior explorations and practice exercises, not confirmed client relationships, current business decisions, or validated demand. This implementation targets broadly reusable creative production for independent operators. No client-specific information or material copied into this repository; no prospect contact.

## Acceptance

- Project profile page exposes Brand kit & memory and permits upload before any project is created.
- Visual references use the existing profile assets endpoint and are available to Studio's existing picker. Search by name/category/collection.
- UI tests cover distinct profile scopes with a shared query client, collection/search filtering, upload payload and cache refresh.
- Keep creation and advanced tooling unchanged; no duplicate brand store.
- Live smoke test remains pending until deployment: use only fictional QA assets, create/reuse a collection, attach a reference, confirm parent profile scoped media, and verify zero generation spend. Do not import real client material without authorization.

## Deferred

Do not implement a full brand identity editor, font embedding, deterministic logo overlay, client approvals, paid-social campaign management or automatic asset tagging before Heba's first workflow feedback. Measure setup time, keeper rate, actual cost, reference fidelity and external editing friction in her chosen test; do not infer tier willingness-to-pay.
