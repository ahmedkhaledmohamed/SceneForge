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
