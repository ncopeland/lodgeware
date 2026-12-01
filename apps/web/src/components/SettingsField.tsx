import type { ChangeEvent, InputHTMLAttributes } from "react";
import type { FieldDef } from "@/lib/site-settings";

/**
 * One Website settings field. Uncontrolled by default (the form editor).
 * Pass onValue for the in-page preview, which updates as the officer types.
 */
export function SettingsField({
  def,
  value,
  placeholder,
  onValue,
  idPrefix = "f",
}: {
  def: FieldDef;
  value: string | boolean | undefined;
  placeholder?: string;
  onValue?: (value: string | boolean) => void;
  idPrefix?: string;
}) {
  const id = `${idPrefix}-${def.name}`;
  const controlled = onValue != null;
  if (def.kind === "checkbox") {
    const checked = value === true;
    return (
      <label className="check-row" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          name={def.name}
          {...(controlled
            ? { checked, onChange: (e: ChangeEvent<HTMLInputElement>) => onValue(e.target.checked) }
            : { defaultChecked: checked })}
        />
        <span className="check-copy">
          <strong>{def.label}</strong>
          {def.help ? <span>{def.help}</span> : null}
        </span>
      </label>
    );
  }
  const str = typeof value === "string" ? value : "";
  const help = def.help ? <span className="field-help">{def.help}</span> : null;
  if (def.kind === "textarea") {
    return (
      <label htmlFor={id}>
        {def.label}
        <textarea
          id={id}
          name={def.name}
          rows={def.rows ?? 3}
          placeholder={placeholder}
          {...(controlled
            ? { value: str, onChange: (e: ChangeEvent<HTMLTextAreaElement>) => onValue(e.target.value) }
            : { defaultValue: str })}
        />
        {help}
      </label>
    );
  }
  if (def.kind === "select") {
    return (
      <label htmlFor={id}>
        {def.label}
        <select
          id={id}
          name={def.name}
          {...(controlled
            ? { value: str, onChange: (e: ChangeEvent<HTMLSelectElement>) => onValue(e.target.value) }
            : { defaultValue: str })}
        >
          {(def.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {help}
      </label>
    );
  }
  if (def.kind === "color") {
    return (
      <label htmlFor={id} className="color-field">
        {def.label}
        <span className="color-row">
          <input
            id={id}
            type="color"
            name={def.name}
            {...(controlled
              ? {
                  value: str.toLowerCase(),
                  onChange: (e: ChangeEvent<HTMLInputElement>) => onValue(e.target.value),
                }
              : { defaultValue: str.toLowerCase() })}
          />
          <code>{str}</code>
        </span>
      </label>
    );
  }
  const type =
    def.kind === "email" ? "email" : def.kind === "tel" ? "tel" : def.kind === "url" ? "url" : "text";
  const extra: InputHTMLAttributes<HTMLInputElement> = {};
  if (def.kind === "zip") {
    extra.pattern = "\\d{5}(-\\d{4})?";
    extra.inputMode = "numeric";
    extra.title = "12345 or 12345-6789";
  }
  if (def.kind === "state") {
    extra.pattern = "[A-Za-z]{2}";
    extra.maxLength = 2;
    extra.title = "Two-letter state code";
  }
  if (def.kind === "money") {
    extra.inputMode = "decimal";
    extra.pattern = "\\$?\\d{1,5}(\\.\\d{1,2})?";
  }
  if (def.kind === "url") extra.pattern = "https://.*";
  return (
    <label htmlFor={id}>
      {def.label}
      <input
        id={id}
        type={type}
        name={def.name}
        required={def.required}
        placeholder={placeholder}
        {...extra}
        {...(controlled
          ? { value: str, onChange: (e: ChangeEvent<HTMLInputElement>) => onValue(e.target.value) }
          : { defaultValue: str })}
      />
      {help}
    </label>
  );
}
