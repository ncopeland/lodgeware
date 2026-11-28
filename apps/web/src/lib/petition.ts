/**
 * Configurable public petition forms (tenant JSON).
 * Default: Iowa Grand Lodge Official Form No. 8 field set.
 */

export type PetitionFieldType =
  | "text"
  | "email"
  | "tel"
  | "date"
  | "textarea"
  | "yesno"
  | "checkbox"
  | "hidden";

export type PetitionField = {
  name: string;
  label: string;
  type: PetitionFieldType;
  required?: boolean;
  placeholder?: string;
  help?: string;
  /** Prefill from lodge tenant (e.g. lodgeName) */
  prefill?: "lodgeName" | "lodgeNumber" | "lodgeCity" | "lodgeState" | "today";
  /** Only show when another field equals value */
  showWhen?: { field: string; equals: string };
  rows?: number;
  maxLength?: number;
  /** Maps into pipeline / GV payload */
  mapTo?:
    | "firstName"
    | "middleName"
    | "lastName"
    | "fullName"
    | "email"
    | "phone"
    | "cellPhone"
    | "homePhone"
    | "dob"
    | "address"
    | "city"
    | "state"
    | "zip";
};

export type PetitionSection = {
  id: string;
  title: string;
  description?: string;
  fields: PetitionField[];
};

export type PetitionFormConfig = {
  /** Stable id — e.g. iowa-form-8 */
  id: string;
  title: string;
  /** Short blurb above the online form */
  intro?: string;
  /** Legal / affirmation text above signature */
  affirmation?: string;
  sections: PetitionSection[];
};

export type PetitionConfig = {
  enabled: boolean;
  /** Optional form preset ("iowa-form-8" or "generic"). Defaults to "generic". */
  preset?: "iowa-form-8" | "generic";
  /** Offer official PDF download */
  pdfEnabled: boolean;
  pdfPath?: string;
  pdfLabel?: string;
  pdfDownloadName?: string;
  /** Offer configurable online form */
  onlineEnabled: boolean;
  form: PetitionFormConfig;
  /** Push submissions to Grand View when GV enabled + API key + petitions scope */
  grandviewSync?: boolean;
  /** GV membership event / prospect type hint */
  grandviewEventType?: string;
  /**
   * When petitioner enters Fee Enclosed > 0 and lodge Stripe is enabled,
   * redirect to Stripe Checkout (lodge-owned keys — never Ilion).
   */
  feeCheckout?: boolean;
  /** Optional default fee in cents if Fee Enclosed left blank but payOnline checked — unused by default */
  defaultFeeCents?: number;
};

/** Iowa Official Form No. 8 — Petition for the Degrees of Masonry */
export const IOWA_FORM_8: PetitionFormConfig = {
  id: "iowa-form-8",
  title: "Petition for the Degrees of Masonry",
  intro:
    "Please print carefully. An intentional misstatement is a Masonic offense.",
  affirmation:
    "All of the statements I have made in this petition are true and correct to the best of my knowledge. An intentional misstatement of the facts on this petition is a Masonic offense. The penalty shall be expulsion. I understand that by submitting this petition I may be subject to a criminal background inquiry. An additional release form will be required.",
  sections: [
    {
      id: "lodge",
      title: "Lodge",
      description:
        "To the officers and members of this lodge — I respectfully petition for the Degrees of Entered Apprentice, Fellow Craft, and Master Mason.",
      fields: [
        {
          name: "lodge_name",
          label: "Lodge name",
          type: "text",
          required: true,
          prefill: "lodgeName",
        },
        {
          name: "lodge_number",
          label: "Lodge No.",
          type: "text",
          required: true,
          prefill: "lodgeNumber",
        },
        {
          name: "lodge_city",
          label: "Lodge city (Iowa)",
          type: "text",
          required: true,
          prefill: "lodgeCity",
        },
      ],
    },
    {
      id: "identity",
      title: "Petitioner",
      fields: [
        {
          name: "first_name",
          label: "First name",
          type: "text",
          required: true,
          maxLength: 80,
          mapTo: "firstName",
        },
        {
          name: "middle_name",
          label: "Middle name",
          type: "text",
          maxLength: 80,
          mapTo: "middleName",
        },
        {
          name: "last_name",
          label: "Last name",
          type: "text",
          required: true,
          maxLength: 80,
          mapTo: "lastName",
        },
        {
          name: "dob",
          label: "Date of birth",
          type: "date",
          required: true,
          mapTo: "dob",
        },
        {
          name: "place_of_birth",
          label: "Place of birth",
          type: "text",
          required: true,
          maxLength: 160,
        },
      ],
    },
    {
      id: "contact",
      title: "Mailing address & contact",
      fields: [
        {
          name: "mailing_address",
          label: "Mailing address",
          type: "text",
          required: true,
          maxLength: 200,
          mapTo: "address",
        },
        {
          name: "city",
          label: "City",
          type: "text",
          required: true,
          maxLength: 80,
          mapTo: "city",
        },
        {
          name: "state",
          label: "State",
          type: "text",
          required: true,
          maxLength: 40,
          prefill: "lodgeState",
          mapTo: "state",
        },
        {
          name: "zip",
          label: "Zip",
          type: "text",
          required: true,
          maxLength: 20,
          mapTo: "zip",
        },
        {
          name: "home_phone",
          label: "Home phone",
          type: "tel",
          maxLength: 40,
          mapTo: "homePhone",
        },
        {
          name: "cell_phone",
          label: "Cell phone",
          type: "tel",
          required: true,
          maxLength: 40,
          mapTo: "cellPhone",
        },
        {
          name: "email",
          label: "E-mail",
          type: "email",
          required: true,
          maxLength: 160,
          mapTo: "email",
        },
      ],
    },
    {
      id: "faith_residence",
      title: "Faith & residence",
      fields: [
        {
          name: "supreme_being",
          label: "Do you profess a faith in a Supreme Being?",
          type: "yesno",
          required: true,
        },
        {
          name: "iowa_since",
          label: "I have resided in Iowa continuously since",
          type: "date",
          required: true,
        },
        {
          name: "prev_city",
          label: "I resided previously in City",
          type: "text",
          maxLength: 80,
        },
        {
          name: "prev_state",
          label: "Previous state",
          type: "text",
          maxLength: 40,
        },
        {
          name: "wife_name",
          label: "Wife's name",
          type: "text",
          maxLength: 120,
        },
        {
          name: "minor_children",
          label: "Names and ages of minor children",
          type: "textarea",
          rows: 2,
          maxLength: 500,
        },
      ],
    },
    {
      id: "background",
      title: "Background",
      fields: [
        {
          name: "conviction",
          label:
            "Have you ever been convicted of a felony or a misdemeanor other than a minor traffic offense?",
          type: "yesno",
          required: true,
        },
        {
          name: "conviction_explain",
          label: "If yes, explain the offense and when",
          type: "textarea",
          rows: 3,
          maxLength: 2000,
          showWhen: { field: "conviction", equals: "yes" },
        },
        {
          name: "background_check",
          label: "I am willing to submit to a criminal background check",
          type: "yesno",
          required: true,
        },
        {
          name: "prior_petition",
          label: "Have you ever previously petitioned a Masonic lodge?",
          type: "yesno",
          required: true,
        },
        {
          name: "prior_lodge_name",
          label: "If yes — lodge name",
          type: "text",
          maxLength: 120,
          showWhen: { field: "prior_petition", equals: "yes" },
        },
        {
          name: "prior_lodge_number",
          label: "Lodge No.",
          type: "text",
          maxLength: 40,
          showWhen: { field: "prior_petition", equals: "yes" },
        },
        {
          name: "prior_lodge_location",
          label: "Located at",
          type: "text",
          maxLength: 160,
          showWhen: { field: "prior_petition", equals: "yes" },
        },
        {
          name: "prior_petition_date",
          label: "Date applied",
          type: "date",
          showWhen: { field: "prior_petition", equals: "yes" },
        },
        {
          name: "prior_rejected",
          label: "Was the petition rejected?",
          type: "yesno",
          showWhen: { field: "prior_petition", equals: "yes" },
        },
      ],
    },
    {
      id: "occupation",
      title: "Occupation",
      fields: [
        {
          name: "occupation",
          label: "My occupation is",
          type: "text",
          required: true,
          maxLength: 120,
        },
        {
          name: "employer",
          label: "Employer",
          type: "text",
          required: true,
          maxLength: 160,
        },
        {
          name: "employer_address",
          label: "Employer address",
          type: "textarea",
          rows: 2,
          maxLength: 300,
        },
      ],
    },
    {
      id: "references",
      title: "References — names and addresses",
      description:
        "They need not be members of the Masonic Fraternity. Provide three.",
      fields: [
        {
          name: "ref1",
          label: "Reference 1",
          type: "textarea",
          required: true,
          rows: 2,
          maxLength: 300,
        },
        {
          name: "ref2",
          label: "Reference 2",
          type: "textarea",
          required: true,
          rows: 2,
          maxLength: 300,
        },
        {
          name: "ref3",
          label: "Reference 3",
          type: "textarea",
          required: true,
          rows: 2,
          maxLength: 300,
        },
      ],
    },
    {
      id: "signature",
      title: "Signature",
      fields: [
        {
          name: "fee_enclosed",
          label: "Fee enclosed $",
          type: "text",
          maxLength: 40,
          placeholder: "0",
          help: "Please contact the lodge secretary for the current petition fee and payment details.",
        },
        {
          name: "signature_date",
          label: "Date",
          type: "date",
          required: true,
          prefill: "today",
        },
        {
          name: "signature",
          label: "Type your full legal name as signature",
          type: "text",
          required: true,
          maxLength: 160,
          help: "Must match first + middle + last name above.",
        },
        {
          name: "affirm",
          label: "I agree to the affirmation above",
          type: "checkbox",
          required: true,
        },
      ],
    },
  ],
};

/** Lodge- and jurisdiction-neutral petition form used when a lodge does not select a state preset or custom form. */
export const GENERIC_PETITION_FORM: PetitionFormConfig = {
  ...IOWA_FORM_8,
  id: "generic-petition",
  sections: IOWA_FORM_8.sections.map((section) => ({
    ...section,
    fields: section.fields.map((field) => {
      if (field.name === "lodge_city") {
        return { ...field, label: "Lodge city" };
      }
      if (field.name === "iowa_since") {
        return {
          ...field,
          name: "resided_since",
          label: "I have resided in this jurisdiction continuously since",
        };
      }
      return field;
    }),
  })),
};

export const DEFAULT_PETITION: PetitionConfig = {
  enabled: true,
  preset: "generic",
  pdfEnabled: false,
  pdfLabel: "Download the Petition (PDF)",
  pdfDownloadName: "Petition-for-the-Degrees-of-Masonry.pdf",
  onlineEnabled: true,
  form: GENERIC_PETITION_FORM,
  grandviewSync: false,
  grandviewEventType: "Petitioned",
  feeCheckout: false,
};

/** Replace the fee-enclosed help when a lodge sets publicCopy.petitionFeeHelp. */
export function applyFeeHelp(form: PetitionFormConfig, feeHelp?: string): PetitionFormConfig {
  if (!feeHelp) return form;
  return {
    ...form,
    sections: form.sections.map((section) => ({
      ...section,
      fields: section.fields.map((field) =>
        field.name === "fee_enclosed"
          ? { ...field, help: feeHelp }
          : field,
      ),
    })),
  };
}

export function resolvePetitionConfig(
  raw?: Partial<PetitionConfig> | null,
  feeHelp?: string,
): PetitionConfig {
  if (!raw) {
    return { ...DEFAULT_PETITION, form: applyFeeHelp(GENERIC_PETITION_FORM, feeHelp) };
  }
  const presetForm = raw.preset === "iowa-form-8" ? IOWA_FORM_8 : GENERIC_PETITION_FORM;
  const form =
    raw.form && raw.form.id !== GENERIC_PETITION_FORM.id ? raw.form : presetForm;
  const defaultPdfPath =
    raw.preset === "iowa-form-8" ? "/forms/Form-8-Petition-for-Membership.pdf" : undefined;
  return {
    ...DEFAULT_PETITION,
    ...raw,
    form: applyFeeHelp(form, feeHelp),
    pdfPath: raw.pdfPath ?? defaultPdfPath,
  };
}

export function flattenFields(form: PetitionFormConfig): PetitionField[] {
  return form.sections.flatMap((s) => s.fields);
}

export function fullNameFromAnswers(answers: Record<string, string>): string {
  const first = answers.first_name?.trim() || "";
  const mid = answers.middle_name?.trim() || "";
  const last = answers.last_name?.trim() || "";
  return [first, mid, last].filter(Boolean).join(" ");
}
