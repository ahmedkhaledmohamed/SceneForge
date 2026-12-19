import type { Direction } from "../types";

export const inherited: Direction = { text: "", mode: "extend" };

export function DirectionField({ label, value, onChange, placeholder }: {
  label: string; value: Direction; onChange: (v: Direction) => void; placeholder: string;
}) {
  return (
    <div className="direction-field">
      <div className="row">
        <strong>{label}</strong>
        <select aria-label={label + " inheritance"} value={value.mode}
          onChange={e => onChange({ ...value, mode: e.target.value as Direction["mode"] })}>
          <option value="extend">Add to inherited</option>
          <option value="replace">Replace inherited</option>
          <option value="exclude">Skip this layer</option>
        </select>
      </div>
      <textarea aria-label={label} value={value.text} disabled={value.mode === "exclude"}
        maxLength={4000} rows={2} placeholder={placeholder}
        onChange={e => onChange({ ...value, text: e.target.value })} />
    </div>
  );
}

export function CreativeDetails({ scope, value, onChange }: {
  scope: "profile" | "project"; value?: Direction["details"]; onChange?: (details: Direction["details"]) => void;
}) {
  const fields = scope === "profile"
    ? [["audience", "Audience", "Who usually watches?"], ["tone", "Tone", "How should the work feel?"]] as const
    : [["goal", "Project goal", "What should viewers notice?"], ["delivery", "Delivery notes", "Channel, pacing or framing"]] as const;
  return <div className="creative-details">
    {fields.map(([key, label, placeholder]) => <label key={key}>{label}
      <textarea rows={2} name={key} placeholder={placeholder} maxLength={240} {...(onChange ?
        {value: value?.[key] ?? "", onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
          onChange({ ...value, [key]: e.target.value })} : {defaultValue: value?.[key]})} />
    </label>)}
    <small>Optional. Included in image prompts when this layer applies.</small>
  </div>;
}
