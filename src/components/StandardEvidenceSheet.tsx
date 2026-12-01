"use client";

import Sheet from "@/components/ui/Sheet";
import StandardEvidencePicker from "@/components/StandardEvidencePicker";
import { siteFor } from "@/lib/sites";

/** The Standard list as a sheet (opened from the Evidence page header and the
 *  empty state). The checklist itself is StandardEvidencePicker, which the
 *  Evidence view also shows inline. */
export default function StandardEvidenceSheet({
  open,
  onClose,
  entityCode,
}: {
  open: boolean;
  onClose: () => void;
  entityCode: string;
}) {
  const site = siteFor(entityCode);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Standard evidence to request"
      subtitle={`Tick what applies at ${site?.name ?? entityCode}. Nothing is requested until you confirm.`}
    >
      <StandardEvidencePicker entityCode={entityCode} resetKey={open} />
    </Sheet>
  );
}
