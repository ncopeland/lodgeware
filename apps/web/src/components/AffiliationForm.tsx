import { saveAffiliationSettings } from "@/lib/setup-actions";
import { usualStyleForState, type AffiliationChoice } from "@/lib/jurisdiction";
import { JURISDICTIONS } from "@/lib/jurisdiction-registry";

const STATES: { code: string; label: string }[] = [
  ["AL","Alabama"],["AK","Alaska"],["AZ","Arizona"],["AR","Arkansas"],["CA","California"],
  ["CO","Colorado"],["CT","Connecticut"],["DE","Delaware"],["DC","District of Columbia"],
  ["FL","Florida"],["GA","Georgia"],["HI","Hawaii"],["ID","Idaho"],["IL","Illinois"],
  ["IN","Indiana"],["IA","Iowa"],["KS","Kansas"],["KY","Kentucky"],["LA","Louisiana"],
  ["ME","Maine"],["MD","Maryland"],["MA","Massachusetts"],["MI","Michigan"],["MN","Minnesota"],
  ["MS","Mississippi"],["MO","Missouri"],["MT","Montana"],["NE","Nebraska"],["NV","Nevada"],
  ["NH","New Hampshire"],["NJ","New Jersey"],["NM","New Mexico"],["NY","New York"],
  ["NC","North Carolina"],["ND","North Dakota"],["OH","Ohio"],["OK","Oklahoma"],["OR","Oregon"],
  ["PA","Pennsylvania"],["PR","Puerto Rico"],["RI","Rhode Island"],["SC","South Carolina"],
  ["SD","South Dakota"],["TN","Tennessee"],["TX","Texas"],["UT","Utah"],["VT","Vermont"],
  ["VA","Virginia"],["WA","Washington"],["WV","West Virginia"],["WI","Wisconsin"],["WY","Wyoming"],
].map(([code, label]) => ({ code, label }));

export function AffiliationForm({
  state,
  affiliation,
  style,
  returnTo,
  submitLabel,
}: {
  state?: string;
  affiliation?: AffiliationChoice;
  style?: string;
  returnTo: string;
  submitLabel: string;
}) {
  const defaultStyle = usualStyleForState(state) ?? "A.F. & A.M.";
  const defaultAffiliation: AffiliationChoice =
    affiliation ??
    (defaultStyle === "F. & A.M."
      ? "f_am"
      : defaultStyle === "A.F. & A.M."
        ? "af_am"
        : "other");
  const phaDefault =
    style === "F. & A.A.M." || style === "F.A.A.M." ? "faam" : "fam";
  const hasPha = state
    ? JURISDICTIONS.some(
        (e) =>
          e.family === "pha" &&
          (e.state === state.toUpperCase() || e.alsoServes?.includes(state.toUpperCase())),
      )
    : true;

  return (
    <form className="stack card" action={saveAffiliationSettings} style={{ margin: "1rem 0" }}>
      <input type="hidden" name="returnTo" value={returnTo} />
      <label>
        Lodge state
        <select name="state" defaultValue={(state ?? "").toUpperCase()} required>
          <option value="">Select state</option>
          {STATES.map((s) => (
            <option key={s.code} value={s.code}>
              {s.label} ({s.code})
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Style / affiliation</legend>
        <p className="muted tiny">
          This chooses the typographic style on the public site and, for Prince
          Hall lodges, the Prince Hall Grand Lodge for this state rather than
          the mainstream Grand Lodge. The default below is this state&apos;s
          usual mainstream style ({defaultStyle}) and can be changed later.
        </p>
        <label className="check-row">
          <input
            type="radio"
            name="affiliation"
            value="af_am"
            defaultChecked={defaultAffiliation === "af_am"}
          />
          <span>A.F. &amp; A.M. (Ancient Free &amp; Accepted Masons)</span>
        </label>
        <label className="check-row">
          <input
            type="radio"
            name="affiliation"
            value="f_am"
            defaultChecked={defaultAffiliation === "f_am"}
          />
          <span>F. &amp; A.M. (Free &amp; Accepted Masons)</span>
        </label>
        <label className="check-row">
          <input
            type="radio"
            name="affiliation"
            value="pha"
            defaultChecked={defaultAffiliation === "pha"}
            disabled={!hasPha && Boolean(state)}
          />
          <span>
            Prince Hall (PHA)
            {!hasPha && state ? " — no PHA Grand Lodge is in the registry for this state" : ""}
          </span>
        </label>
        {hasPha || !state ? (
          <div className="sub-choices">
            <p className="tiny muted">Prince Hall lodges only: the style this lodge uses.</p>
            <label className="check-row">
              <input type="radio" name="phaStyle" value="fam" defaultChecked={phaDefault === "fam"} />
              <span>F. &amp; A.M.</span>
            </label>
            <label className="check-row">
              <input type="radio" name="phaStyle" value="faam" defaultChecked={phaDefault === "faam"} />
              <span>F. &amp; A.A.M.</span>
            </label>
            <label className="check-row">
              <input type="radio" name="phaStyle" value="other" defaultChecked={phaDefault !== "fam" && phaDefault !== "faam" && defaultAffiliation === "pha"} />
              <span>Other PHA style</span>
            </label>
          </div>
        ) : null}
        <label className="check-row">
          <input
            type="radio"
            name="affiliation"
            value="other"
            defaultChecked={defaultAffiliation === "other"}
          />
          <span>Other</span>
        </label>
        <label className="sub-choices">
          Other style (only if you chose Other or Other PHA style)
          <input
            name="otherStyle"
            defaultValue={
              defaultAffiliation === "other" || (defaultAffiliation === "pha" && phaDefault !== "fam" && phaDefault !== "faam")
                ? (style ?? "")
                : defaultStyle === "A.F.M." || defaultStyle === "F.A.A.M."
                  ? defaultStyle
                  : ""
            }
            placeholder="e.g. A.F.M. or F.A.A.M."
          />
        </label>
      </fieldset>
      <button type="submit">{submitLabel}</button>
    </form>
  );
}
