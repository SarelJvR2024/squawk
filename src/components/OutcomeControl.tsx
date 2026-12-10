"use client";

import type { Compliance } from "@/lib/types";
import { IconCheck, IconClock, IconDash, IconEye, IconX } from "@/components/ui/icons";

/** THE OUTCOME OF ONE INSPECTION. One control, four segments.
 *
 *  ACSA's four values: C Compliant · NC Non-compliant · N/A N/A · NV Not
 *  verified.
 *  Sarel, 7 October 2026: "the check is pass or fail, it should stick to
 *  compliant and not compliant, the same as the checks view" — this screen
 *  used to say Pass/Fail where CheckDetail.tsx's own verdict buttons say
 *  Compliant/Non-compliant for the exact same two values; one inspection
 *  answering the same check as a desk answer must read as the same verdict,
 *  not a different-sounding one depending on which screen gave it.
 *
 *  THE WORDING STAYS SHARED; THE STORAGE NO LONGER IS, 20 Oct 2026. Sarel:
 *  "the compliances on the inspections page is a seperate compliance field
 *  th[a]n what is on the checks page... should not pull through to the
 *  other page. But they remain linked to the specific audit check." This
 *  control now writes `Response.fieldCompliance`
 *  (`src/app/(app)/field/page.tsx`), not the `compliance` CheckDetail's own
 *  buttons set — two independent verdicts on the same check, same reason
 *  the note above still holds: whichever screen answers, the word on the
 *  button must mean the same thing.
 *
 *  AN OUTCOME IS NOT A RATING, and the palette is where that gets taught
 *  wrongly. `--bad` (#B93338) and `--warn` (#946511) mean Unacceptable and
 *  Tolerable — they are band colours, in the report, on the dashboard and on
 *  every rating pill in the product. The four inspection buttons used to fill
 *  with them, so a Fail rendered in the colour of an Unacceptable rating and a
 *  Not verified in the colour of a Tolerable one. A reader who learns that
 *  equivalence on this screen then misreads every genuine band elsewhere,
 *  which is the more expensive half of the mistake.
 *
 *  So this control carries state with FILL AND WEIGHT in the brand indigo
 *  family and does not touch the rating palette at all. What separates the
 *  four is the icon and the word, which survive a projector, sunlight and a
 *  colour-blind reader in a way a hue never does.
 *
 *  Sizing: 56px on the inspection screen, 44px where it is denser. Equal
 *  widths, full container width, always in the same order — the point is that
 *  the same outcome is under the same thumb on every item, so it can be hit
 *  without being read. */

export const OUTCOMES: { key: Compliance; label: string; Icon: typeof IconCheck }[] = [
  { key: "C", label: "Compliant", Icon: IconCheck },
  { key: "NV", label: "Needs evidence", Icon: IconClock },
  { key: "NC", label: "Non-compliant", Icon: IconX },
  { key: "OBS", label: "Observation", Icon: IconEye },
  { key: "N/A", label: "N/A", Icon: IconDash },
];

export default function OutcomeControl({
  value,
  onChange,
  size = 56,
  idPrefix,
}: {
  value: Compliance | null;
  /** Never destructive: the caller keeps the note and the photographs. Passing
   *  null back is how the same segment tapped twice clears the outcome, which
   *  has to be possible — a status set by mistake that cannot be unset is how
   *  a blank "not captured" becomes an untrue "Pass". */
  onChange: (next: Compliance | null) => void;
  size?: number;
  /** Distinguishes the group when several are on one page, for screen readers. */
  idPrefix?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Outcome"
      className="grid w-full grid-cols-5 gap-[3px] rounded-[11px] border p-[3px]"
      /* The trough carries a border as well as a fill. Without it, four white
         segments on a white card read as four separate buttons again — which
         is the thing this replaced. */
      style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
    >
      {OUTCOMES.map(({ key, label, Icon }) => {
        const on = value === key;
        return (
          <button
            key={key}
            id={idPrefix ? `${idPrefix}-${key}` : undefined}
            role="radio"
            aria-checked={on}
            aria-label={label}
            onClick={() => onChange(on ? null : key)}
            className="flex flex-col items-center justify-center gap-[3px] rounded-[8px] font-display text-[10px] font-semibold leading-tight transition-[var(--t)] active:translate-y-[1px]"
            style={{
              minHeight: size,
              /* Solid fill, white ink and a lift for the chosen one; a quiet
                 surface for the rest. Nothing else changes, so the eye has one
                 thing to find. */
              background: on ? "var(--acc)" : "var(--panel)",
              color: on ? "var(--on-acc)" : "var(--ink-2)",
              boxShadow: on ? "var(--e2)" : "none",
              fontWeight: on ? 700 : 600,
            }}
          >
            <Icon width={16} height={16} />
            {label}
          </button>
        );
      })}
    </div>
  );
}
