# How an audit check is tracked: done states and results

Decided by Sarel, 10 December 2026. This is the rule the Check screen, Triage,
Review, the Dashboard, the exports and the report all follow.

## Three ways to track a check

| Channel | Screen label | What it is |
|---|---|---|
| The discussion | **Interview** | Was the audit check discussed with the person responsible? |
| The evidence | **Evidence** | Was the evidence requested, received and assessed? |
| The inspection | **Walk** | Was the asset or record seen on the site walk? |

Each channel has **two statuses**:

1. **Done** — one big tap on the channel's card: *Done* / *Not done*. A channel
   that does not apply is set to **N/A** instead and is ignored everywhere.
2. **Result** — one of four words, tapped on the same card. Tap the chosen
   result again to clear it.

## The four results

| Result | Stored as | Rule |
|---|---|---|
| **Compliant** | `C` | Everything is as it should be. |
| **Needs evidence** | `NV` | Anything is still outstanding. |
| **Non-compliant** | `NC` | A policy or procedure is not adhered to. |
| **Observation** | `OBS` | Not perfect, not a non-compliance, but we still want to log or mention it. |

`N/A` (stored `N/A`) remains the way to say a channel does not apply. It is not a result.

## The check's overall result

Derived, never typed in and never stored. It is the **worst answered result across
the channels**, ignoring N/A channels and unanswered ones:

**Non-compliant > Needs evidence > Observation > Compliant**

Nothing answered means *Not rated yet*. The function is `checkOverall()` in
`src/lib/checkResults.ts`; the ranking is `RANK` in `src/lib/review.ts`.

## Where each result is stored

| Channel | Field | Notes |
|---|---|---|
| Interview | `Response.compliance` | Set through `setCompliance`. |
| Evidence | `Response.evidenceVerdict` | Rated evidence items still combine in through `evidenceAxisFor`. |
| Walk | `Response.fieldCompliance` | If the reviewer has set `Response.siteInspection`, it is kept equal. |

Done states: `interviewDone`, `evidenceDone` (also true when every linked evidence
item is received), `fieldDoneAt`. N/A states: `interviewNA`, `evidenceNA`, `walkNA`.

## Automatic behaviour

* Choosing a result marks that channel **done**. The one exception is
  Evidence + **Needs evidence**, which is by definition not finished: it marks
  Evidence **not done**.
* **Non-compliant** or **Observation** on the Interview raises a finding on the
  check if it has no open one (type *non-compliance* / *observation*). The
  finding is where the note, photographs and rating live.
* Triage and Review turn the overall result into the finding's type:
  Non-compliant → Non-compliance, Needs evidence → Requires evidence to verify,
  Observation → Observation, Compliant → Compliant (internal). A finding the
  auditor has already typed as an observation is left alone.

## Where the rule is applied

Check screen (channel cards, derived overall result, hotkeys 1 Compliant,
2 Non-compliant, 3 N/A, 6 Needs evidence, 7 Observation; 4 and 5 stay retired),
Inspection (five-segment outcome control), Review (all result rows and chips),
Triage (compliance editor and status icons), Capture list and Audit list chips,
Dashboard (an Observations count), the Summary export (an Observation column),
and the report.

## Words

"Needs evidence" is the on-screen word for a check **result**. The previous-visit
finding status "Not verified" and the finding type "Requires evidence to verify"
are different concepts and keep their names.

## Open decision

The SharePoint sync writes the raw result code. ACSA's portal choices are
C / NC / N/A / NV; an `OBS` result is reported as a mismatch in the sync plan
rather than written, until ACSA confirms an Observation choice exists in their list.
