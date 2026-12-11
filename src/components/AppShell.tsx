"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AUDITORS,
  checksAt,
  priorFindingsAt,
  useEntityCode,
  useResponses,
  useStore,
  useVerifications,
  useVisitFindings,
  useVisitHazards,
  useVisitId,
  useVisits,
  deskDone,
  fieldDone,
  isComplete,
} from "@/lib/store";
import { entity as entityOf } from "@/lib/programme";
import { needsDesk, needsField } from "@/lib/verification";
import { useAssistAvailable, useTranscribeAvailable } from "@/lib/assist";
import { portalIdFor } from "@/lib/sites";
import { requestPersistentStorage } from "@/lib/media";
import { usePhotoSync } from "@/lib/sync";
import { useRefNumbers } from "@/lib/useRefNumbers";
import { useSignatureSync } from "@/lib/signatureSync";
import { useShared } from "@/lib/shared";
import ExportPanel from "@/components/ExportPanel";
import ActivityPanel from "@/components/ActivityPanel";
import JoinPrompt from "@/components/JoinPrompt";
import PersistErrorBanner from "@/components/PersistErrorBanner";
import TabGuard from "@/components/TabGuard";
import { SyncPanel } from "@/components/SyncPanel";
import ResetPanel from "@/components/ResetPanel";
import AuditsPanel from "@/components/AuditsPanel";
import { FlowStepper, FLOW_STEPS } from "@/components/ui/FlowStepper";
import SharedSheet from "@/components/SharedSheet";
import {
  IconActivity,
  IconClipboard,
  IconCamera,
  IconClock,
  IconCloud,
  IconCloudUp,
  IconGrid,
  IconDownload,
  IconFlag,
  IconGauge,
  IconWand,
  IconLeft,
  IconRight,
  IconHelp,
  IconInbox,
  IconLock,
  IconLoop,
  IconMore,
  IconPin,
  IconPlus,
  IconSearch,
  IconTeam,
} from "@/components/ui/icons";
import { Pill } from "@/components/ui/primitives";


/* The labels name the AUDIT ACTIVITY, not the software action.
 *
 *  "Capture" and "Field" described what the app does; an auditor thinks in
 *  sessions — working the check-list, walking the assets, following up last
 *  cycle. "Follow-up" earns its place most: it and "Findings" were both about
 *  findings, and neither word said which cycle it meant.
 *
 *  THE ROUTES ARE DELIBERATELY UNCHANGED. /capture, /field and /closure are in
 *  deployed links, the command palette and several test suites; renaming a URL
 *  to match a label is churn with a real cost and no reader benefit. */
const NAV = [
  { href: "/capture", label: "Checks", icon: IconClipboard },
  /* AUDIT MOVED TO THE MORE MENU, FOR NOW — Sarel, 17 Nov 2026: "move tab
     'Audit' to the more menu for now." The screen itself, its route and
     the ~180 "is there a current, valid document" checks it covers
     (Check.confirmedBy === "Document") are unchanged — only the bar slot
     is gone, same reversible "declutter the bar, keep the feature" move
     already made for Safety/Review/HIRA/Pre-flight above and below. See
     the MoreItem below and OFF_NAV for where its heading and nav slot
     now live; see src/app/(app)/audit/page.tsx for the screen itself. */
  { href: "/field", label: "Inspection", icon: IconPin },
  /* RAISE — a fresh, dedicated screen, alongside Inspection rather than
     replacing it. Sarel, after testing the Inspection tab's own
     declutter pass on his phone: "I really think we must create a new
     tab, start fresh. There's too many things that's not working there
     ... Keep the structure for raising a finding." Both stay in the bar
     together on purpose — Sarel's own plan was to prove this one works
     before disabling the other, not to cut over blind. See
     src/app/(app)/raise/page.tsx for the screen itself. */
  { href: "/raise", label: "Raise a finding", short: "Finding", icon: IconCamera },
  /* SAFETY MOVED TO THE MORE MENU (Sarel, 30 Sep): "move safety and review
     menu items out of the main menu bar."
     THEN: it sat here, second, on the reasoning that it was the rarest
     destination in the bar and the only one where a swipe was a real cost —
     SWP-07 says notify the ACSA representative VERBALLY AT ONCE, and the
     app's own record of when that happened starts the moment somebody
     reaches this screen, so the extra press behind "More" was argued to be
     worth paying for exactly this one destination.
     NOW: Sarel's direct word overrides that on both Safety and Review, so
     both leave the bar by the same instruction. The screen itself is
     unchanged — SWP-07's own urgency is the ISF screen's problem to solve,
     not the nav's, and it still does (see src/lib/isf.ts). What survives is
     the label and the route; see the MoreItem below and OFF_NAV, which
     keeps the page's own heading saying "Safety" now that NAV no longer
     does. */
  /* ASSET ASSURANCE, not "Findings".
     The screen stopped being a findings register when it became the place the
     group agrees an asset system's band — which is the number ACSA publishes
     and the whole reason the engagement exists. "Findings" named the evidence
     rather than the work, and it named it in a way that suggested the register
     of findings was the destination; the findings are still there, one press
     inside it. "Asset assurance" is what TPJV was appointed to do. */
  /* short: "Assets" — Sarel, reviewing the bottom nav at 390px: the full
     label was set at 6.5px and wrapping to fit six destinations, which
     is below the 11px floor and the no-wrap rule every other label on
     this bar already follows. "Assets" is the one label on the bar that
     needs its own mobile-only shorthand; the full name stays everywhere
     else (sm+, the active-item label, and the accessible name below). */
  { href: "/findings", label: "Asset Assurance", short: "Assets", icon: IconLoop },
  /* HIRA REMOVED FROM THE BAR (Sarel, 15 Nov 2026): "remove HIRA tab only,
     not the sync, we will still use the sync." This is the TAB leaving, not
     the feature — /hazards, every Hazard record, and every write path into
     it (Asset Assurance's own promotion flow, Inspection's "raise a hazard"
     button, Follow-up's own hazardous-event linking) are all untouched, and
     so is sharepoint.ts's hazards sync, which the portal's Findings list
     still depends on entirely (see that file's own note — hazards, not raw
     findings, are what actually reaches the portal). Moved to the More menu
     instead of deleted, same move already made for Safety and Review just
     above — same instinct, same reversible "declutter the bar, keep the
     feature" shape. See the MoreItem below and OFF_NAV for where its own
     page heading and nav slot now live. The name itself (HIRA, not
     "Hazards"/"Risks") is unchanged — SACAA's own language for the B170
     001M instrument, see the git history on this line for the fuller
     reasoning if this ever needs re-litigating. */
  /* IconActivity, not IconLoop — Asset Assurance already owns IconLoop
     in this same bar, and the two read as one destination tapped twice
     on a row of icons nobody has time to read the words on first. */
  { href: "/closure", label: "Follow-up", icon: IconActivity },
  /* TRIAGE BACK IN THE BAR — Sarel, 18 Nov 2026: "move triage to the main
     toolbar."
     THEN (30 Sep): "move safety and review menu items out of the main
     menu bar" — it left for the More menu.
     THEN (2026-09-11), while still in the More menu: "it was moved to sit
     after Follow-up, not third — it is not a capture screen and nobody
     opens it on an apron, so it belonged with the other after-the-fact
     views rather than in the middle of the capture run." That reasoning
     is exactly why it slots back in HERE, right after Follow-up, rather
     than earlier in the bar.
     NOW: his direct word puts it back. IconSearch, not IconCamera — this
     bar already uses IconCamera for Raise a finding, and two tabs
     carrying the same icon read as one destination tapped twice (see
     Follow-up's own IconActivity-not-IconLoop note below for the same
     reasoning the other way round). The route and the screen's own
     Checks/Risk/Evidence tabs are unchanged; only the bar slot is back. */
  { href: "/review", label: "Triage", icon: IconSearch },
  /* DASHBOARD HIDDEN FROM THE BAR, FOR NOW — Sarel, 17 Nov 2026: "hide the
     dashboard page for now." Not moved to the More menu either — unlike
     Safety/Review/HIRA/Pre-flight, this screen is not getting a one-tap
     fallback home, it is coming off the bar outright until there is a
     reason to put it back. The route, the page and the ACSA role's own
     forced redirect to it (the effect a few lines below that sends
     role==="acsa" to /dashboard on every path) are all untouched; Home's
     tile list and FlowStepper's step-7 entry still point at it too — this
     is the bar slot leaving, not the screen. See OFF_NAV for where its
     heading now comes from, so a visit that still lands here (the ACSA
     redirect, Home, the stepper) doesn't read "Squawk". */
  /* PRE-FLIGHT MOVED TO THE MORE MENU TOO (Sarel, 30 Sep, on the same
     screenshot that asked for Safety and Review): "move review, safety,
     preflight into the more menu."
     THEN: it kept a nav slot specifically because the shortcut sheet was
     hidden below sm and a phone is exactly the device whose microphone,
     storage and offline cache somebody needs to check before walking onto
     an apron — a cost paid deliberately for that one screen.
     NOW: his direct word overrides it, same as Safety and Review. The
     "shared record needs you" dot this item used to carry moved to the
     More button itself, so the alert is not lost — see sharedNeedsYou
     below and the Pre-flight MoreItem's hint. */
];

/** Screens reached from somewhere other than the nav bar, and what the page's
 *  one heading calls them.
 *
 *  /home hangs off the brand mark; /interviews off the More menu. Without this
 *  both fall back to "Squawk", which names the app where every other screen
 *  names the work — and a screen reader announcing "Squawk — KSIA Sep 2026" on
 *  two different screens has told the listener nothing about either. */
const OFF_NAV: Record<string, string> = {
  "/home": "Home",
  "/forms": "All forms",
  "/interviews": "Interview records",
  "/attendance": "Attendance register",
  "/diary": "Daily diary",
  "/ppe": "PPE checks",
  "/site-access": "Site access",
  "/toolbox-talk": "Toolbox talk",
  "/incident": "Incident / near-miss report",
  "/closeout": "Daily site closeout",
  "/evidence": "Document and evidence collection log",
  "/people": "People directory",
  "/setup": "Setup",
  /* Safety, Pre-flight, HIRA and Audit moved out of NAV into the More menu
     (Safety/Pre-flight: Sarel, 30 Sep; HIRA: 15 Nov; Audit: 17 Nov) —
     without an entry here their own heading would fall back to "Squawk".
     Triage (formerly Review) HAD an entry here too from the same 30 Sep
     move; it came off this list 18 Nov when Sarel put it back in NAV —
     NAV supplies its heading directly now, same as every other bar tab.
     Setup (21 Nov) is the Nov redesign's config screen — off NAV, reached
     from the More menu's own MoreItem entry below. */
  "/isf": "Safety",
  "/preflight": "Pre-flight",
  "/hazards": "HIRA",
  "/audit": "Audit",
  /* Dashboard came off the bar outright (Sarel, 17 Nov) rather than into
     the More menu — still reached directly by the ACSA role's own forced
     redirect, Home's tile list and the FlowStepper, so it still needs its
     own heading here. */
  "/dashboard": "Dashboard",
  /* WORKSPACE — the consolidated capture tree, see its own page header for
     why it exists and why it is additional rather than a replacement. In
     the More menu for now, same "prove it before it earns a bar slot"
     rollout /raise got before Checks/Inspection/Raise a finding/Asset
     Assurance/HIRA/Follow-up/Dashboard's own eight-wide bar had room for a
     ninth without reopening the mobile label-wrapping problem noted above
     /findings's own NAV entry. */
  "/workspace": "Capture (all)",
  /* LIBRARY (build prompt 9) — ACSA's procedures, as reference. More-menu
     only, like Setup above; reached from the MoreItem below and from the
     deep links in AcsaRequirementPanel/ReviewRiskPanel/ReviewRiskTable. */
  "/library": "Library",
  /* PHOTO LIBRARY — photographs kept without raising a finding. More-menu
     only; Raise a finding also picks from it. */
  "/photos": "Photo library",
};

/** Hidden for now — Sarel, 5 October 2026: official O.R. Tambo work has
 *  started, and "Start again" clearing a real audit by accident is a
 *  categorically worse failure than it was during the dry run, when that
 *  was the whole point of the button. The panel and every bit of the
 *  reset/sync logic underneath it are untouched; this is a one-line
 *  reversion once there is a reason to let somebody reach it again (a
 *  genuine dry run elsewhere, a future audit's own setup phase). */
const RESET_ENABLED = false;

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  /* THE HYDRATION RACE. Confirmed as a real cause of lost data, 7 October
     2026: zustand reads the device's own IndexedDB asynchronously, and
     nothing before this gated a tap on it finishing — an answer given in
     the gap between first paint and hydration completing was overwritten
     the instant hydration's own merge landed, because the merge takes
     whatever was on disk over whatever just happened in memory. The sync
     poller already had this guard (see `hydrated` in shared.ts); every
     interactive screen shared the shell that never did. Closing the window
     here, once, covers all of them rather than threading the same check
     through every page. */
  const hydrated = useStore((s) => s.hydrated);
  const role = useStore((s) => s.role);
  const setRole = useStore((s) => s.setRole);
  const auditor = useStore((s) => s.auditor);
  const setAuditor = useStore((s) => s.setAuditor);
  const checkChannels = useStore((s) => s.checkChannels);
  const responses = useResponses();
  const verifications = useVerifications();
  const findings = useVisitFindings();
  const hazards = useVisitHazards();
  const entityCode = useEntityCode();
  /* Contacts at THIS site — not the whole directory, which spans every
     airport and Corporate. The hint is "who is on file here", the same
     question the screen itself answers first. People directory is the one
     register not reachable from the Forms hub, so it keeps its own menu
     entry and its own count. */
  const contactsHere = useStore((s) => s.contacts.filter((c) => c.site === s.entity).length);
  const shared = useShared();
  /* Only the states a person can actually do something about. "Waiting for
     signal" is not one of them — an auditor in a basement does not need a dot
     telling them they are in a basement. */
  const sharedNeedsYou = shared?.state === "locked" || shared?.state === "error";
  /* The menu line says the state, so "is this device on the team record" is
     answered without opening anything. Locked reads as an instruction rather
     than a status, because locked is the one state that is somebody's job. */
  const sharedHint =
    shared?.state === "locked"
      ? "Enter the team passphrase to join this audit"
      : shared?.state === "synced"
        ? `Joined — everyone sees the same record${
            shared.lastSyncAt
              ? `, last sync ${new Date(shared.lastSyncAt).toLocaleTimeString("en-ZA", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}`
              : ""
          }`
        : shared?.state === "syncing"
          ? "Syncing with the team record now"
          : shared?.state === "offline"
            ? "Joined — waiting for signal, nothing is lost"
            : shared?.state === "retrying"
              ? "Reconnecting — your work is saved on this device"
              : shared?.state === "error"
                ? "Sync needs attention — open for details"
              : "Not set up on this deployment";
  const visitId = useVisitId();

  /* `visitLabel` below runs off the visits this entity actually has.
     Switching audits (entity or visit) now happens entirely inside
     AuditsPanel, opened from the "Switch audit" button in the masthead or
     the More menu — see that button's own doc comment — so this file no
     longer calls setEntity/setVisit directly itself. */
  const visits = useVisits(entityCode);
  const visitLabel =
    visits.find((v) => v.id === visitId)?.label ?? visitId;

  /* WHETHER THE NAV HAS MORE TO SHOW, in each direction.
   *
   *  The bar has scrolled sideways since the very first version of this file
   *  and has always hidden its own scrollbar — a visible track across the top
   *  of the app reads as a defect. That was fine at six destinations; at nine
   *  it means a bar that is clearly cut off (a label sliced in half at the
   *  edge) with nothing telling the reader that a swipe reveals the rest. A
   *  cut-off word looks broken; a faded edge looks like a shelf with more on
   *  it. So the fade is real, driven by the actual scroll position, not a
   *  fixed decoration — a fade on the left when there is nothing to the left
   *  would be the same lie in the other direction. */
  const navRef = useRef<HTMLElement>(null);
  const [navScroll, setNavScroll] = useState({ left: false, right: false });
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const measure = () => {
      setNavScroll({
        left: el.scrollLeft > 2,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      });
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    /* The set of destinations changes with role (ACSA sees fewer disabled
       ones styled the same width) and the window can be resized at a desk,
       both of which change whether it overflows at all. */
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      ro.disconnect();
    };
  }, []);

  const [palette, setPalette] = useState(false);
  const aiOn = useAssistAvailable();
  const transcribeOn = useTranscribeAvailable();
  const dictation = useStore((s) => s.dictation);
  const setDictation = useStore((s) => s.setDictation);
  const [help, setHelp] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [resetting, setResetting] = useState(false);
  /* The two masthead popovers. Only one is ever open — opening either closes
     the other, because two overlapping panels hanging off one header is a
     thing to dismiss twice. */
  const [more, setMore] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [audits, setAudits] = useState(false);
  const [sharedOpen, setSharedOpen] = useState(false);
  const [q, setQ] = useState("");

  /* This site's checklist, not the register. 324 at an international, 319 at a
     regional, 200 at Corporate Office — a ring drawn against 324 everywhere
     would never reach 100% at seven of the ten sites. */
  const checks = useMemo(() => checksAt(entityCode), [entityCode]);
  /* NOT `Object.values(responses).filter(r => r.captured)`. A check with
     every channel switched off in Setup never gets a Response at all —
     there is no screen left that would ever call commit() on it (see
     needsDesk/needsField's own scoping of Capture/Field below) — so a count
     keyed off `responses` could never see it and this ring could never
     reach 100% for an audit that, by design, has nothing left outstanding
     on it. isComplete() reads the channel config directly, with or without
     a saved Response, so it sees that check the same as every other. */
  const done = useMemo(
    () => checks.filter((c) => isComplete(c.id, responses[c.id], checkChannels)).length,
    [checks, responses, checkChannels]
  );
  const priorTotal = priorFindingsAt(entityCode).length;
  const verified = Object.values(verifications).filter((v) => v.outcome).length;
  const pct = checks.length ? Math.round((done / checks.length) * 100) : 0;

  /* Each nav badge counts what is outstanding in THAT view, not across the
     register. Capture and Field both list every check at this site that
     still needs that half — same denominator in the common case of every
     channel on, narrower wherever Setup has switched one off (see
     needsDesk/needsField in verification.ts). */
  const desk = useMemo(() => {
    const scope = checks.filter((c) => needsDesk(c, checkChannels));
    return { done: scope.filter((c) => deskDone(responses[c.id])).length, total: scope.length };
  }, [checks, responses, checkChannels]);
  /* Findings nobody has put into a hazard yet. A finding may sit in at most
     one, so this is a straight set difference. */
  const ungrouped = useMemo(() => {
    const inHazard = new Set(hazards.flatMap((h) => h.findingIds));
    return findings.filter((f) => !inHazard.has(f.id)).length;
  }, [findings, hazards]);
  const field = useMemo(() => {
    const scope = checks.filter((c) => needsField(c, checkChannels));
    return { done: scope.filter((c) => fieldDone(responses[c.id])).length, total: scope.length };
  }, [checks, responses, checkChannels]);

  useEffect(() => {
    if (role === "acsa" && pathname !== "/dashboard") router.replace("/dashboard");
  }, [role, pathname, router]);

  /* Ask once, on the way in, before there is anything to lose. The browser may
     refuse; the export panel reports the answer rather than this pretending it
     succeeded. */
  useEffect(() => {
    void requestPersistentStorage();
  }, []);

  /* Mounted once, here, so the queue drains whichever screen the auditor is on
     and keeps going while they capture. */
  const sync = usePhotoSync();
  const sigSync = useSignatureSync();
  /* Report reference numbers (ORT-CIV-F-012) for every reportable item. */
  useRefNumbers();

  /* "ADD A REFRESH BUTTON SO I CAN MAKE SURE I GET THE LATEST VERSION" —
   *  Sarel, after not seeing a shipped change on his phone. This is a
   *  DIFFERENT problem from the "Refresh" item above: that one pulls the
   *  latest DATA from the shared record; this one forces a check for the
   *  latest CODE. A browser only re-fetches /sw.js (and so notices a new
   *  build at all) roughly once a day on its own — OfflineReady.tsx already
   *  auto-activates and reloads the instant it DOES notice (Sarel, 13
   *  October: "auto-update the builds and apps, instantly"), so the actual
   *  gap is that nobody ever told it to go look sooner. `reg.update()` is
   *  exactly that ask, forced on demand instead of waiting for the browser's
   *  own clock. If it finds a new build, OfflineReady's own listeners on this
   *  same registration take it from there — install, auto-activate, reload —
   *  and the fallback reload below becomes a harmless no-op on top of that.
   *  If it finds nothing (already current), the fallback reload is still the
   *  honest answer to "refresh it": the device checked, for real, and this
   *  is what's actually live. */
  const refreshApp = async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
      /* Give a found update a moment to install and hand off control —
         OfflineReady's own `controllerchange` reload fires first if so, and
         this call becomes a no-op; a plain reload still goes ahead either
         way, as the device's own confirmation that it checked. */
      await new Promise((r) => setTimeout(r, 1200));
    } catch {
      /* No service worker, or the check itself failed — a plain reload is
         still the right fallback, same as if nothing had gone wrong. */
    }
    location.reload();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA/.test(
        (document.activeElement as HTMLElement)?.tagName ?? ""
      );
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (e.key === "Escape") {
        setPalette(false);
        setHelp(false);
        setExporting(false);
        setActivityOpen(false);
        setSyncing(false);
        setResetting(false);
        setAudits(false);
        setSharedOpen(false);
        /* The masthead popovers close on Escape like everything else here. A
           panel that can only be dismissed by finding its own button again is
           one an auditor learns to avoid opening. */
        setMore(false);
        setRoleOpen(false);
        return;
      }
      if (!typing && e.key === "?") setHelp(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return checks
      .filter(
        (c) =>
          !s ||
          `${portalIdFor(entityCode, c.id)} ${c.requirement} ${c.system} ${c.discipline} ${c.acsaThreshold}`
            .toLowerCase()
            .includes(s)
      )
      .slice(0, 40);
  }, [q, checks, entityCode]);

  const C = 2 * Math.PI * 12;

  /* Nothing below this is interactive until the device's own storage has
     actually loaded — see the note on `hydrated` above. A blank beat is a
     far smaller cost than a tap that gets silently wiped a moment later. */
  if (!hydrated) {
    return (
      <div
        className="flex min-h-screen w-full flex-1 items-center justify-center"
        style={{ background: "var(--bg)" }}
      >
        <p className="text-[12px]" style={{ color: "var(--ink-3)" }}>
          Loading your audit…
        </p>
      </div>
    );
  }

  return (
    /* THE SHELL IS LOCKED TO THE VIEWPORT, and it took a real defect to make
       that explicit rather than incidental.

       Sarel, on the laptop: "when i scroll to the bottom the whole UI moves up,
       it should be locked so that this doesn't happen." Measured on /closure at
       1440x900: the shell was 900px and `overflow: hidden`, the page's own
       scroller held the 1,178px of content correctly — and the DOCUMENT still
       reported a scrollHeight of 1077 and scrolled 177px, carrying the masthead,
       the audit strip and the navigation off the top of the screen.

       The cause was `sr-only`. Tailwind's sr-only is `position: absolute`, and
       with no positioned ancestor those spans resolve against the INITIAL
       containing block — so a screen-reader label sitting 1,077px down the
       inner scroller inflated the html box by exactly that much. Nine of them
       on that screen; the document's scrollHeight matched the last one to the
       pixel.

       Two fixes, because either alone leaves a way back in:
         `position: relative` here gives every absolutely positioned descendant
         a containing block INSIDE the shell, where `overflow: hidden` can clip
         it — so a stray absolute added later cannot reach the document.
         `overflow: hidden` on html and body (globals.css) means the document
         has no scroll to give even if something does escape.

       And the height is `100dvh` where the browser has it, falling back to the
       `h-screen` class where it does not: on a phone `100vh` is the viewport
       WITH the browser chrome retracted, so a shell sized to it is taller than
       what you can see and the bottom navigation sits under the address bar. */
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ height: "100dvh" }}>
      {/* One row, and it must FIT.
       *
       *  It did not. Measured on the device this is built for, the header
       *  wanted 1,552px against an 820px portrait iPad and 1,590px against a
       *  1,024px one — and the app shell clips rather than scrolls, so the
       *  overflow was not merely awkward, it was gone. In portrait that meant
       *  Dashboard, Jump to check, **Export**, Reset, the shortcut sheet and
       *  the TPJV/ACSA switch could not be reached at all. Export is the
       *  deliverable; an auditor who cannot reach it cannot hand anything over.
       *
       *  The rule now: the brand and the right-hand controls are shrink-0 and
       *  always reachable, and the NAV is the flexible one — min-w-0 so it may
       *  shrink and overflow-x-auto so every destination stays reachable by
       *  swipe, which is the ordinary tablet gesture. */}
      {/* The masthead carries no inline colours of its own: `.masthead`
          redefines the surface tokens for everything inside it, so the
          controls below are unchanged and a control added later inherits
          the dark band instead of staying stubbornly light. */}
      {/* MEASURED ON AN iPHONE 12: the nav was 36px wide holding 844px of
          destinations. It scrolled, technically, but a 36px sliver is not a
          control — it read as a rendering fault, and the dark masthead made it
          a black stub. The whole navigation was effectively gone on the device
          the walkabout is actually done on.

          So below sm the header wraps and the nav takes a full-width row of its
          own. It costs about 44px of a 664px screen and buys back seven
          destinations. From sm upward nothing moves: one row, 52px, exactly as
          measured at 820/1024/1180. */}
      {/* Straight to the work, for anyone driving this from the keyboard. Seven
          destinations plus the audit switcher is a lot of tabbing to reach the
          first check. Invisible until it is focused, which is the only time it
          is of use to anybody. */}
      <a
        href="#work"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[100] focus:rounded-[8px] focus:px-3 focus:py-2 focus:text-[12px] focus:font-semibold"
        style={{ background: "var(--panel)", color: "var(--acc)", boxShadow: "var(--e2)" }}
      >
        Skip to the audit
      </a>
      <header className="masthead flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3.5 py-1 sm:h-[52px] sm:flex-nowrap sm:py-0">
        {/* The brand mark goes HOME, which is the one thing everybody already
            expects it to do — and it is why /home needs no ninth destination in
            a nav that is already 767px of bar inside an 820px portrait iPad.
            For ACSA it stays on the dashboard: their role is read-only across
            the audit and the shell redirects them there anyway, so pointing
            their only header link at a screen that bounces would be a link
            that visibly does nothing. */}
        <Link
          href={role === "acsa" ? "/dashboard" : "/home"}
          className="flex min-h-[44px] shrink-0 items-center gap-[9px] no-underline"
        >
          <span
            className="flex h-[27px] w-[27px] items-center justify-center rounded-[8px]"
            style={{
              background: "linear-gradient(140deg, var(--acc), var(--acc-2))",
              boxShadow: "var(--e1)",
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" width={15} height={15} style={{ color: "var(--on-acc)" }}>
              <path d="M5 13l4 4L19 6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          {/* THE AUDIT IS THE HEADLINE, not the app name.

              This was the other way round: "Squawk" at 13px bold over the site
              and visit at 8.5px. But nobody needs telling which app they are
              in, and the one question the masthead has to answer without being
              asked is WHICH AUDIT AM I CAPTURING AGAINST — ten sites and six
              visits each, all of which look identical once you are inside a
              check. Capturing a day's work against the wrong visit is not
              recoverable by anyone who does not know it happened.

              So the hierarchy is inverted and the visit carries the accent:
              the site code is the constant, the visit is the thing that can be
              wrong. */}
          <span className="min-w-0">
            <span
              className="block font-mono text-[8.5px] leading-[1.1] tracking-[0.09em]"
              style={{ color: "var(--ink-3)" }}
            >
              SQUAWK
            </span>
            <b className="flex items-center gap-[6px] font-display text-[13.5px] leading-[1.25] font-bold whitespace-nowrap">
              <span style={{ color: "var(--ink)" }}>{entityOf(entityCode).short}</span>
              {/* A chip, not a colour: inside the masthead --acc IS white, so
                  colouring the visit would have painted it the same as the site
                  code beside it. The chip separates them on any ground. */}
              <span
                className="rounded-[8px] px-[7px] py-[1px] text-[12.5px]"
                style={{ background: "var(--acc-soft)", color: "var(--ink)" }}
              >
                {visitLabel}
              </span>
            </b>
          </span>
        </Link>

        {/* THE AUDIT STRIP COLLAPSES INTO THIS ONE BUTTON — Sarel's second
            visual-hierarchy pass, item 1: "collapse the three stacked header
            bands into ONE app bar. Move the airport/visit context into a
            single compact selector in that bar." The desk-only strip that
            used to sit under this header (an entity `<select>`, an "All
            audits" button and a row of visit chips — see git history for
            the removed block) did exactly one job three ways: open a
            different audit. AuditsPanel already IS that job, fully — same
            entity list, same visit list, same "start a new one" — opened
            from the More menu on every width since the UI refresh, and now
            from right here too, so a desk user reaches it in one tap
            instead of a whole permanent band underneath this one. Nothing
            it could do is gone; it is one tap away rather than always on
            screen. */}
        <button
          type="button"
          onClick={() => setAudits(true)}
          title="Switch audit — open any site or visit, or start a new one"
          aria-label="Switch audit"
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[8px] transition-[var(--t)]"
          style={{ color: "var(--ink-3)" }}
        >
          <IconGrid width={14} height={14} />
        </button>

        {/* THE WRAPPER carries the sizing and the fade; the nav itself only
            scrolls. Splitting them is what lets the fade sit ON TOP of the
            scrolling content at a fixed position instead of scrolling away
            with it. */}
        {/* THE THREE HEADER ZONES, made to read as three rather than one row
            of controls — audit context (the brand mark, to the left),
            destinations (this nav), account and sharing controls (the
            cluster to the right). Nothing moves and nothing resizes: a
            hairline rule sits in the gap the header's own `gap-x-3` already
            leaves on either side of the nav (sm and up only — below sm the
            nav is already its own full-width row, already visually its own
            zone, and a vertical rule across a bottom bar would mean nothing).
            `border-box` (globals.css) means the 1px costs no layout width,
            so none of the pixel-measured overflow handling below is
            affected by adding it. */}
        <div
          className="order-last relative w-full min-w-0 shrink-0 basis-full sm:order-none sm:w-auto sm:flex-1 sm:basis-auto sm:border-l"
          style={{ borderColor: "var(--line)" }}
        >
          <nav
            ref={navRef}
            className="app-nav hide-scrollbar flex w-full gap-[2px] overflow-x-auto rounded-[11px] p-[3px]"
            style={{ background: "var(--sunken)" }}
          >
            {NAV.map((n) => {
            const active = pathname === n.href;
            /* ACSA is read-only across the audit, but Visual review is where
               their engineers answer a photograph — the one screen where their
               input is the point rather than a risk. Comments are labelled by
               role and never touch the observation or the finding.

               The `n.href !== "/dashboard"` exception this line used to carry
               alongside `/review` is gone, not because ACSA lost anything —
               Dashboard just isn't a NAV entry any more (it left the bar
               outright, see NAV's own comment above), so there is no longer
               a matching `n` for that href to ever disable in the first
               place. The role's forced redirect to /dashboard (a few lines
               up) is untouched; this bar just can't show it as "active"
               since it no longer has a tab for it. */
            const disabled = role === "acsa" && n.href !== "/review";
            const Icon = n.icon;
            /* Counts read DONE OF TOTAL where there is a finite amount of
               work, because a bare number does not say which it is. "299"
               beside Capture could be 299 done or 299 left, and the auditor
               who needs to know is the one least able to guess.
               Findings and Hazards stay bare: there is no denominator for how
               many findings an audit ought to find, and inventing one would be
               worse than the ambiguity. */
            const badge =
              n.href === "/capture"
                ? `${desk.done}/${desk.total}`
                : n.href === "/field"
                  ? `${field.done}/${field.total}`
                  : n.href === "/closure"
                    ? `${verified}/${priorTotal}`
                    : n.href === "/findings"
                      ? findings.length || ""
                      : "";
            return (
              <Link
                key={n.href}
                href={disabled ? "#" : n.href}
                aria-disabled={disabled}
                /* The visit chips lower in this file already say which one is
                   current with aria-current; the main destinations never did.
                   "page" because each of these is a full navigation, not a
                   step or a location within one screen. */
                aria-current={active ? "page" : undefined}
                /* THE PER-ITEM COUNT LIVES HERE NOW, NOT AS A STANDING BADGE —
                   Sarel's second visual-hierarchy pass, item 1: "remove the
                   per-nav-item counts (324/324, 10, 22/33) from the top bar —
                   show overall progress once [the ring, a few lines down]
                   ... and put per-section counts on the Dashboard or as a
                   tooltip." The ring already says how the whole register is
                   doing; nine identical badges said it again, per
                   destination, on every screen, permanently. `badge`'s own
                   computation (desk/field/verified/ungrouped, just below) is
                   unchanged — only where it is read: a hover/long-press title
                   now, not a chip rendered beside every icon. */
                title={
                  active
                    ? undefined
                    : badge !== "" && badge !== 0
                      ? `${n.label} — ${badge}`
                      : n.label
                }
                /* THE FULL NAME, ALWAYS, to anyone who cannot see which of
                   the two labels is showing. Below sm the visible text can
                   be `n.short` ("Assets") — this guarantees the accessible
                   name stays "Asset Assurance" regardless, the same
                   reasoning as STATUSES' aria-label on the C/NC/N/A
                   buttons in CheckDetail.tsx. */
                aria-label={n.label}
                onClick={(e) => disabled && e.preventDefault()}
                /* 44px, because this is a tablet held on an apron.
                   Measured: the nav links were 29px while every other tappable
                   thing in the app was already 44 or more — 8 undersized
                   targets out of 130, and all 8 of them were these, the
                   controls used more than anything else. */
                /* px-[9px] not px-3 — Sarel, wide desktop: "the top menu bar is
                   getting very full, review how this can be utilised and not
                   have to scroll." Measured before touching it: at 1920px
                   nine items with px-3 need 1173px and just fit; the same
                   nine at 1440px need 756px of room and get it, 374px short.
                   Horizontal padding alone cannot close that on its own —
                   see the note on the fixed-width cluster to the right of
                   this nav, and the one on NAV itself, for the rest of what
                   this pass changed. */
                /* COLUMN BELOW sm, ROW FROM sm — the mobile bottom bar stacks
                   icon over label (a "two-row tap target") so a text label can
                   sit next to five others across 390px; from sm this goes
                   back to the single row it always was. justify-center keeps
                   the (now shorter) stacked content centred in the 44px
                   target rather than pinned to its top edge. */
                /* text-[11px] below sm, same 11.5px from sm up — the active
                   item's own label (the span below that this ask could not
                   touch without unpinning tests/tablet.test.mjs's literal
                   match on it) is the only text in this link with no font
                   size of its own; it inherits whichever this Link sets.
                   NO LABEL BELOW 11px, Sarel's own floor, reviewing this bar
                   at 390px — 9px (and the inactive span's old 6.5px, just
                   below) both sat under it. Growing both to 11px/11px makes
                   this label the same height it always was at sm+, so the
                   bar's own measured height grows too — see the updated
                   --bottom-nav (globals.css) and the inactive span's own
                   note, just below, for the rest of what that cost. */
                className="flex min-h-[44px] flex-col items-center justify-center gap-[5px] whitespace-nowrap rounded-[8px] px-[9px] py-[6px] font-display text-[11px] font-semibold no-underline transition-[var(--t)] sm:flex-row sm:text-[11.5px]"
                style={{
                  background: active ? "var(--panel)" : "transparent",
                  color: active ? "var(--acc)" : "var(--ink-2)",
                  boxShadow: active ? "var(--e1)" : "none",
                  opacity: disabled ? 0.32 : 1,
                  pointerEvents: disabled ? "none" : "auto",
                }}
              >
                <span className="relative flex shrink-0">
                  <Icon width={13} height={13} />
                </span>
                {/* A REAL LABEL BELOW sm TOO, not only on the active item.
                    Icon-only read as six unlabelled buttons on the one device
                    the walkabout is actually done on — exactly the ask this
                    pass was given. Deliberately separate from the label span
                    a few lines down, which later lost its own icon-only
                    range entirely (see that span's own comment) — this one
                    is the dedicated below-sm, two-row stacked label and was
                    untouched by that later change.

                    NO LONGER WRAPS, AND NO LONGER 6.5px. Sarel's own
                    screenshot at 390px: a wrapped, 6.5px label reads as
                    neither readable text nor a deliberate icon-only state —
                    it is the worst of both. `n.short ?? n.label` is the
                    fix for the one label long enough to have needed the
                    wrap ("Asset Assurance" → "Assets", see NAV above); every
                    other label already fits one line at 11px without it.
                    whitespace-nowrap, same as the active item's own label
                    two states up, so the two read as one convention rather
                    than two different bars depending on which item is
                    open.

                    UNCONDITIONAL NOW, not `!active`-only — a correctness fix
                    folded into this same item-1 commit, found by a separate
                    mobile-UI review agent while this pass was already
                    restructuring this header: the ACTIVE item used to skip
                    this short-label span entirely and fall through to the
                    unconditional full-label span below with no `sm:hidden`
                    of its own, so opening the one destination whose label
                    actually needs shortening — Asset Assurance — overflowed
                    the bottom bar by ~50px at 375px and ~11px at 414px
                    (Dashboard clipped off the right edge). `n.short ?? n.label`
                    already existed for exactly this label; the active path
                    simply never read it. Both states read it now, so the
                    active destination can never render wider than the
                    inactive one beside it. */}
                <span
                  className="block text-center text-[11px] leading-[1.05] font-semibold whitespace-nowrap sm:hidden"
                >
                  {n.short ?? n.label}
                </span>
                {/* On the bottom bar all seven destinations have to fit across
                    390px, and seven full labels do not — three fitted and the
                    rest were a swipe nobody would think to make. The ACTIVE one
                    keeps its label so you always know where you are. Full
                    labels return at sm.

                    FULL LABELS FOR EVERY ITEM DID NOT RETURN UNTIL xl
                    (1280px). Sarel, wide desktop and tablet both: "you
                    shouldn't have to scroll, you should see all the menu
                    options there." Six full labels plus the fixed-width
                    brand, search and account cluster measured at 680px of
                    nav alone — more than fits in the ~464px a 1024px tablet
                    or a windowed 1152px laptop actually leaves it, which is
                    exactly the overflow that was scrolling. Between sm and
                    xl every inactive item is its icon alone — still names
                    every destination (the label is always in the accessible
                    name and the hover title), still fits every one on
                    screen at once, no swipe required.

                    MOVED FROM xl (1280px) TO min-[1440px], review-risk-fields
                    addendum §1: Sarel, 12 Nov 2026, observing the bar at
                    1280px — "nav overflows... 'Follow-u' is clipped." Eight
                    items' full labels fit the 680px measured at the TOP of
                    that range (1920px, 1440px) but not at its bottom: at
                    exactly 1280px the same eight labels run out of room one
                    letter into the last one, which is worse than staying
                    icon-only — a clipped word reads as broken, where an icon
                    with a tooltip reads as deliberate. So the icon-only
                    state this comment already describes for sm–xl now simply
                    holds a little longer, to min-[1440px], where the bar has
                    re-measured as having room again; nothing about sm–1280
                    changes. Arbitrary-value breakpoint because this is the
                    one callsite that needed it — adding a project-wide 1440
                    token for one nav bar would be the tail wagging the dog.

                    `sm:inline` ADDED TO THE ACTIVE BRANCH, same fix as above:
                    this span used to carry no "hidden" class at all when
                    active, so it rendered below sm too — alongside the short
                    label two lines up, for Asset Assurance specifically,
                    that was the full "Asset Assurance" string on the bottom
                    bar, not "Assets". `hidden sm:inline` keeps it exactly as
                    it was from sm up (active always shows its full label)
                    and hides it below sm, where the short-label span above
                    now carries every destination, active or not. */}
                {/* LABELLED FROM sm NOW, ACTIVE OR NOT — Sarel, reviewing the
                    top bar: "add the label for each menu items" (every icon
                    between Checks and Dashboard read as unlabelled except
                    the active one). The icon-only range this comment block
                    used to describe (sm–1440px, chosen to dodge the 1280px
                    clipping this file's history documents at length) is
                    gone: every item now carries its SHORT label
                    (`n.short ?? n.label` — "Finding"/"Assets" are already
                    the short forms the mobile bar below sm uses, so this
                    reuses them rather than inventing a third label set) from
                    sm up, same as the active item already did. `nav`'s own
                    `overflow-x-auto` (see its className above) is the
                    fallback if the shorter labels still don't all fit at the
                    narrowest desktop widths — a swipe on a rare width beats
                    an unlabelled bar on every width, which is what Sarel's
                    direct instruction asks for. */}
                <span className="hidden sm:inline">{n.short ?? n.label}</span>
                {/* THE STANDING BADGE IS GONE, BUT CHECKS AND INSPECTION GET A
                    QUIET COUNT BACK — Desktop/tablet redesign phase 1,
                    checkpoint item: Sarel's second visual-hierarchy pass
                    (item 1, d7d79bb) dropped every per-nav-item count to the
                    `title` tooltip below, which an auditor glancing at the
                    bar never sees. Checks and Inspection are the two screens
                    whose whole job is a progress figure, so their count
                    comes back on the face of the tab — not as the coloured
                    pill d7d79bb removed (that read as a status, which is
                    exactly the "bolder visual hierarchy" pass's complaint),
                    but as small, muted-grey text, same `badge` value the
                    tooltip already carries, computed nowhere new. Every
                    other destination (Asset Assurance, HIRA, Follow-up,
                    Dashboard) keeps the tooltip-only trade d7d79bb chose —
                    they have no register denominator to be quiet about. */}
                {(n.href === "/capture" || n.href === "/field") && badge !== "" && (
                  <span
                    /* Same sm breakpoint as the label span above now, and for
                       the same reason — this count sits right next to the
                       label it describes and must appear on the same
                       breakpoint as it, not independently. */
                    className="tnum font-mono text-[10px] hidden sm:inline"
                    style={{ color: "var(--ink-4)" }}
                  >
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
          </nav>

          {/* THE FADES. Each one is only in the DOM when there is genuinely
              something in that direction — a fade with nothing behind it
              would be the same lie the cut-off label already told. Built from
              the panel colour rather than a plain gradient, because the strip
              this sits over is --sunken, not --panel, and a fade to the wrong
              shade is a visible seam. */}
          {navScroll.left && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-[3px] left-0 flex w-[26px] items-center justify-start rounded-l-[11px]"
              style={{ background: "linear-gradient(90deg, var(--sunken) 40%, transparent)" }}
            >
              <IconLeft width={11} height={11} style={{ color: "var(--ink-3)" }} />
            </span>
          )}
          {navScroll.right && (
            /* THE FADE ALONE READ AS A SOFT EDGE, NOT AS "MORE HERE" — checked
               by screenshotting it, not by assuming a gradient reads as an
               affordance. The chevron is what actually says so. */
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-[3px] right-0 flex w-[26px] items-center justify-end rounded-r-[11px]"
              style={{ background: "linear-gradient(270deg, var(--sunken) 40%, transparent)" }}
            >
              <IconRight width={11} height={11} style={{ color: "var(--ink-3)" }} />
            </span>
          )}
        </div>

        {/* ZONE THREE — account and sharing controls. The matching rule to
            the nav's own, same reasoning: it sits in the gap the header's
            `gap-x-3` already leaves, sm and up only, costs no width. */}
        <div
          className="flex shrink-0 items-center gap-1.5 sm:gap-2 sm:border-l"
          style={{ borderColor: "var(--line)" }}
        >
          {/* FIVE CONTROLS BECAME ONE BUTTON AND A PILL.
              Sync, Export, Reset and the shortcuts sheet stood in the masthead
              at every width, on every screen, for the whole audit. All four are
              things you reach for once a day at most — three of them at the END
              of an audit — and together they took about a third of a 1280px
              header from the two things that are used constantly: which check
              you are on, and jumping to another one.

              They are behind "More" now. It is a WORD, not a bare glyph: an
              icon alone is one more thing to learn, and the 40px a label costs
              is cheaper than a control nobody finds.

              THE ROLE STAYS OUT HERE, because it is not an action — it is
              state, and it changes what the whole app will do. ACSA is
              read-only: no capture, no Export, no Sync. An auditor who does not
              notice they are in ACSA mode does not go looking in a menu; they
              find that half the app has quietly stopped working. So the pill
              says which role is live at all times, and opens the switch when
              pressed. */}
          {/* AT EVERY WIDTH, unlike the four controls it replaced.

              Reset and the shortcuts sheet used to be hidden below sm to keep
              the phone header at two rows instead of three — but Export and
              Sync were NOT, and putting all four behind a menu that was itself
              hidden on a phone would have taken an auditor's ability to export
              or sync from a phone away entirely. One button costs one slot at
              every width, which is what made the menu worth having. */}
          <div className="relative">
            <button
              onClick={() => { setMore((v) => !v); setRoleOpen(false); }}
              aria-expanded={more}
              aria-haspopup="menu"
              className="flex min-h-[44px] items-center gap-[5px] rounded-[8px] border px-[8px] py-[7px] text-[11.5px] transition-[var(--t)]"
              style={{
                background: more ? "var(--acc-soft)" : "var(--panel)",
                borderColor: more ? "var(--acc-line)" : "var(--line-2)",
                color: more ? "var(--acc)" : "var(--ink-2)",
              }}
            >
              <span className="relative flex shrink-0">
                <IconMore width={14} height={14} />
                {/* Pre-flight's own dot, carried across now that it left the
                    nav bar: the shared record needs a person, this device
                    has not been let into the audit yet, or its last sync
                    failed. Still aria-hidden with the words in an sr-only
                    span below, same reasoning as when it lived on the nav
                    item itself. */}
                {sharedNeedsYou && (
                  <span
                    aria-hidden
                    className="absolute -top-[3px] -right-[3px] h-[6px] w-[6px] rounded-full"
                    style={{ background: "var(--warn)" }}
                  />
                )}
              </span>
              More
              {sharedNeedsYou && (
                <span className="sr-only">— the shared record needs you</span>
              )}
            </button>

            {more && (
              <>
                {/* Catches the press that closes it, at the size of the screen.
                    A menu that only closes on its own button is a menu you have
                    to learn to escape. */}
                <div
                  className="fixed inset-0 z-[70]"
                  onClick={() => setMore(false)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  aria-label="More"
                  /* 300px not 268 — wide enough that a group label and a
                     shortened hint no longer force a second line on every
                     row, which was most of what made the old flat list of
                     eleven read as long. A max-height + scroll so the menu
                     itself never pushes off the bottom of a short viewport;
                     the groups inside still scroll as one list.

                     FIXED AND INSET BELOW sm, 20 Oct 2026 — found by the
                     scheduled mobile-UI review: `right-0` here anchors to
                     this button's own narrow `relative` wrapper, not to the
                     header's actual right edge — and on a phone, several
                     more controls (role pill, sync status, the avatar)
                     still sit to the right of "More" in the same row, so
                     that wrapper's right edge can be well short of the
                     screen's own right edge. A 300px-wide panel anchored
                     there ran off the LEFT side of a 375–414px screen
                     entirely, every row's text clipped and unreadable —
                     still tappable, just not readable, which is worse than
                     either failing loudly or working. `fixed` with
                     `inset-x-3` makes it viewport-relative and fluid-width
                     below `sm`, so it can never run past either edge
                     whatever sits beside the button; `sm:` and up keeps the
                     exact anchored-to-the-button behaviour this always had,
                     since nothing there was broken. */
                  className="fixed inset-x-3 top-[58px] z-[75] max-h-[min(72vh,620px)] overflow-y-auto rounded-[11px] border p-[5px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+7px)] sm:w-[300px]"
                  style={{
                    background: "var(--menu-bg)",
                    borderColor: "var(--menu-line)",
                    boxShadow: "var(--e3)",
                  }}
                >
                  {/* CURATED, NOT DUMPED — Sarel: "when you click on more,
                      that list is very long." It was one flat list of eleven
                      rows; nothing here is cut (every destination and action
                      below is exactly the one that used to be a bare
                      MoreItem), but three named groups now say what kind of
                      thing each row is before you read its hint, and the
                      hints themselves are shorter — the full explanation that
                      used to be the second line of six different rows mostly
                      repeated "this leaves the device" or "this is a screen
                      you go to", which the group label now says once. */}
                  <MoreGroup label="Go to">
                    {/* MOVED HERE FROM THE MASTHEAD, 20 Oct 2026 — Sarel: "move
                        the menu item jump to check to the more menu." It was a
                        standalone button at every width from sm up, one of the
                        fixed-width controls the file's own header note
                        describes fighting the nav bar for room; ⌘K still opens
                        the same palette directly (see the keydown handler
                        above), this is only the pointer/touch route to it now.
                        FIRST in this group, same reasoning "All audits" was
                        given it for — the thing reached for constantly. */}
                    <MoreItem
                      icon={<IconSearch width={14} height={14} />}
                      label="Jump to check"
                      hint="Search by ID, wording, system or ACSA figure — ⌘K"
                      onClick={() => { setMore(false); setPalette(true); }}
                    />
                    {/* on a phone it is the ONLY route to another site or
                        another audit — the strip that used to carry them is
                        desk-only now. */}
                    <MoreItem
                      icon={<IconGrid width={14} height={14} />}
                      label="All audits"
                      hint={`${entityOf(entityCode).short} ${visitLabel} now`}
                      onClick={() => { setMore(false); setAudits(true); }}
                    />
                    {/* SAFETY, MOVED HERE from the nav bar (Sarel, 30 Sep):
                        "move safety and review menu items out of the main
                        menu bar." Safety kept the nav slot it has through
                        two presses of urgency before this — SWP-07's
                        VERBALLY AT ONCE timer starts on reaching the screen,
                        not on reaching the menu that opens it — but that is
                        now his call to make, not this file's to re-argue.
                        Review (renamed Triage, 18 Nov) moved here on the
                        same 30 Sep instruction and left again 18 Nov, when
                        Sarel put it back in the nav bar — see NAV's own
                        entry above, right after Follow-up. */}
                    <MoreItem
                      icon={<IconClock width={14} height={14} />}
                      label="Safety"
                      hint="Immediate Safety Findings — SWP-07"
                      selected={pathname === "/isf"}
                      onClick={() => { setMore(false); router.push("/isf"); }}
                    />
                    {/* AUDIT, MOVED HERE from the nav bar (Sarel, 17 Nov):
                        "move tab 'Audit' to the more menu for now." The
                        screen, its route and the ~180 document-validity
                        checks it covers are unchanged — only the bar slot
                        is gone, same move as Safety/Review just above. */}
                    <MoreItem
                      icon={<IconInbox width={14} height={14} />}
                      label="Audit"
                      hint="Streamlined capture for document/certificate checks"
                      selected={pathname === "/audit"}
                      onClick={() => { setMore(false); router.push("/audit"); }}
                    />
                    {/* HIRA, MOVED HERE from the nav bar (Sarel, 15 Nov):
                        "remove HIRA tab only, not the sync, we will still
                        use the sync" — the route, every Hazard record and
                        the sync it feeds are all untouched; only the bar
                        slot is gone, same move already made for Safety and
                        Review above. `ungrouped` (already computed above
                        for the old nav badge) becomes this item's own hint
                        instead of disappearing with the badge. */}
                    <MoreItem
                      icon={<IconFlag width={14} height={14} />}
                      label="HIRA"
                      hint={ungrouped ? `${ungrouped} finding${ungrouped === 1 ? "" : "s"} not yet in a hazard` : "Hazard identification & risk assessment"}
                      selected={pathname === "/hazards"}
                      onClick={() => { setMore(false); router.push("/hazards"); }}
                    />
                    {/* CAPTURE (ALL) — the new consolidated tree, see
                        src/app/(app)/workspace/page.tsx's own header. */}
                    <MoreItem
                      icon={<IconGrid width={14} height={14} />}
                      label="Setup"
                      hint="What each check needs: interview, evidence, walk"
                      selected={pathname === "/setup"}
                      onClick={() => { setMore(false); router.push("/setup"); }}
                    />
                    {/* LIBRARY (build prompt 9) — ACSA's procedures as
                        read-only reference, aggregated from the register's
                        own acsaDocs/acsaRequirement/etc. fields (see
                        src/lib/library.ts). Also reached from a check's
                        "ACSA requirement" panel and from Issues. */}
                    <MoreItem
                      icon={<IconClipboard width={14} height={14} />}
                      label="Library"
                      hint="ACSA's procedures, as reference"
                      selected={pathname === "/library"}
                      onClick={() => { setMore(false); router.push("/library"); }}
                    />
                    <MoreItem
                      icon={<IconCamera width={14} height={14} />}
                      label="Photo library"
                      hint="Keep photographs now, raise a finding from them later"
                      selected={pathname === "/photos"}
                      onClick={() => { setMore(false); router.push("/photos"); }}
                    />
                    <MoreItem
                      icon={<IconPlus width={14} height={14} />}
                      label="Capture (all)"
                      hint="Every discipline, one Add button — trying this alongside Checks/Inspection/Raise a finding"
                      selected={pathname === "/workspace"}
                      onClick={() => { setMore(false); router.push("/workspace"); }}
                    />
                    {/* PRE-FLIGHT, added to this group a moment later than
                        Safety and Review — Sarel, on the same screenshot:
                        "move review, safety, preflight into the more menu."
                        Its own dot (the shared record needs a person, or the
                        last sync failed) moved to the More button itself;
                        the hint below still says so for anyone who opens the
                        menu without having noticed the dot. */}
                    <MoreItem
                      icon={<IconGauge width={14} height={14} />}
                      label="Pre-flight"
                      hint={
                        sharedNeedsYou
                          ? "The shared record needs you, before the walk"
                          : "Prove the device works before the apron"
                      }
                      selected={pathname === "/preflight"}
                      onClick={() => { setMore(false); router.push("/preflight"); }}
                    />
                    {/* BULK CLEANUP — Sarel: "build polish notes in app...
                        select which discipline it needs to clean up and
                        clean up all audit check notes and photo captions in
                        bulk." TPJV-only, same reasoning as Forms/People
                        below: a report-polish tool has no business in
                        ACSA's own view of the audit. */}
                    {role !== "acsa" && (
                      <MoreItem
                        icon={<IconWand width={14} height={14} />}
                        label="Cleanup"
                        hint="Polish notes and captions, link stray photos — by discipline"
                        selected={pathname === "/cleanup"}
                        onClick={() => { setMore(false); router.push("/cleanup"); }}
                      />
                    )}
                    {/* FORCE A CHECK FOR A NEWER BUILD, RIGHT NOW — see
                        refreshApp's own doc comment above for why this exists
                        and how it differs from the data "Refresh" item below. */}
                    <MoreItem
                      icon={<IconLoop width={14} height={14} />}
                      label="Refresh app"
                      hint="Check for the latest version and reload it"
                      onClick={() => { setMore(false); void refreshApp(); }}
                    />
                    {/* THE ONE ENTRY POINT for every TK-003 form and register
                        (Sarel, 2 October 2026: "remove the individual forms
                        from the menu, they can all be accessed from the all
                        forms screen") — nine separate MoreItems used to sit
                        here, one per form. The Forms hub already lists and
                        filters all of them. People directory keeps its own
                        entry, because it is the one register the Forms hub
                        does not list. */}
                    {role !== "acsa" && (
                      <MoreItem
                        icon={<IconGrid width={14} height={14} />}
                        label="All forms"
                        hint="Every form and register, one list"
                        selected={pathname === "/forms"}
                        onClick={() => { setMore(false); router.push("/forms"); }}
                      />
                    )}
                    {role !== "acsa" && (
                      <MoreItem
                        icon={<IconTeam width={14} height={14} />}
                        label="People directory"
                        hint={
                          contactsHere
                            ? `${contactsHere} contact${contactsHere === 1 ? "" : "s"} at ${entityOf(entityCode).short}`
                            : "TPJV and ACSA contacts, per site"
                        }
                        selected={pathname === "/people"}
                        onClick={() => { setMore(false); router.push("/people"); }}
                      />
                    )}
                  </MoreGroup>

                  <MoreGroup label="Your work, off this device">
                    {role !== "acsa" && (
                      <MoreItem
                        icon={<IconCloudUp width={14} height={14} />}
                        label="Sync to the portal"
                        hint="Send this visit to SharePoint, as you"
                        onClick={() => { setMore(false); setSyncing(true); }}
                      />
                    )}
                    {/* Next to Sync, not next to Export: both answer "is my
                        work leaving this device", and they are the two that
                        fail silently. */}
                    <MoreItem
                      icon={<IconTeam width={14} height={14} />}
                      label="Shared record"
                      hint={sharedHint}
                      onClick={() => { setMore(false); setSharedOpen(true); }}
                    />
                    {/* ONE TAP TO PULL THE LATEST, no sheet to open first —
                        Sarel: "add functionakity that when i swipe down on
                        mobile that the screen refresh." A swipe gesture was
                        built and then deliberately backed out — "maybe to be
                        safe add a refresh button instead" — a touch gesture on
                        a screen that already scrolls for 168,000 pixels is
                        exactly the kind of thing worth being cautious about
                        two days before a live audit; a button is not. Calls
                        the SAME shared.syncNow() the "Sync now" button inside
                        the Shared record sheet already uses (SharedPanel.tsx)
                        — one action, reached from two places, never a second
                        copy of what a sync actually does. Gated the same way
                        that button is: hidden with nothing to refresh (no
                        shared record at all), and also hidden on a locked
                        device, since syncNow() has no passphrase to sync with
                        yet and would otherwise no-op silently — "Shared
                        record" is where that device unlocks. */}
                    {shared && shared.state !== "off" && shared.unlocked && (
                      <MoreItem
                        icon={<IconLoop width={14} height={14} />}
                        label="Refresh"
                        hint="Pull the latest from the team record now"
                        onClick={() => { setMore(false); shared.syncNow(); }}
                      />
                    )}
                    {role !== "acsa" && (
                      <MoreItem
                        icon={<IconDownload width={14} height={14} />}
                        label="Export the workbook"
                        hint="Register, findings, hazards, photographs"
                        onClick={() => { setMore(false); setExporting(true); }}
                      />
                    )}
                    {/* WHAT WAS CAPTURED AND SYNCED, BY WHOM, EACH DAY —
                        Sarel, after a sync bug let held-back data through:
                        "Build an audit log for me to keep track of all sync
                        and captures to see what was done everyday by whom." */}
                    {role !== "acsa" && (
                      <MoreItem
                        icon={<IconActivity width={14} height={14} />}
                        label="Activity"
                        hint="Captured and synced, by whom, each day"
                        onClick={() => { setMore(false); setActivityOpen(true); }}
                      />
                    )}
                  </MoreGroup>

                  <MoreGroup label="Help" last={!(role !== "acsa" && RESET_ENABLED)}>
                    <MoreItem
                      icon={<IconHelp width={14} height={14} />}
                      label="Keyboard shortcuts"
                      hint="What the keys do, on a device that has them"
                      onClick={() => { setMore(false); setHelp(true); }}
                    />
                  </MoreGroup>

                  {role !== "acsa" && RESET_ENABLED && (
                    /* Last, its own group under a rule, and named for what it
                       does rather than for the word Reset — this one clears
                       captured work. */
                    <MoreGroup label="Dry run" tone="warn" last>
                      <MoreItem
                        icon={<IconLoop width={14} height={14} />}
                        label="Start again"
                        hint="Clear captured work for a dry run"
                        tone="warn"
                        onClick={() => { setMore(false); setResetting(true); }}
                      />
                    </MoreGroup>
                  )}
                </div>
              </>
            )}
          </div>

          {/* The role, always legible, one press to change. It is state,
              not a selection or a primary action (see the comment below) —
              item 4 of Sarel's second visual-hierarchy pass takes the
              brand accent off TPJV so it reads the same neutral as the
              role pill everywhere else this role shows. */}
          <div className="relative hidden sm:block">
            <button
              onClick={() => { setRoleOpen((v) => !v); setMore(false); }}
              aria-expanded={roleOpen}
              aria-haspopup="menu"
              aria-label={`Viewing as ${role === "acsa" ? "ACSA" : "TPJV"} — change`}
              className="flex min-h-[44px] items-center gap-[5px] rounded-[8px] border px-[8px] py-[7px] font-mono text-[10px] font-semibold transition-[var(--t)]"
              style={
                role === "acsa"
                  ? { background: "var(--warn-bg)", borderColor: "var(--warn-line)", color: "var(--warn)" }
                  : { background: "var(--neu-bg)", borderColor: "var(--line-2)", color: "var(--neu)" }
              }
            >
              {role === "acsa" ? "ACSA" : "TPJV"}
            </button>

            {roleOpen && (
              <>
                <div
                  className="fixed inset-0 z-[70]"
                  onClick={() => setRoleOpen(false)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  aria-label="Viewing as"
                  className="absolute right-0 top-[calc(100%+7px)] z-[75] w-[268px] overflow-hidden rounded-[11px] border p-[5px]"
                  style={{
                    background: "var(--menu-bg)",
                    borderColor: "var(--menu-line)",
                    boxShadow: "var(--e3)",
                  }}
                >
                  <MoreItem
                    icon={<IconTeam width={14} height={14} />}
                    label="TPJV"
                    hint="Capture, export and sync — the full audit"
                    selected={role !== "acsa"}
                    onClick={() => { setRoleOpen(false); setRole("tpjv"); }}
                  />
                  <MoreItem
                    icon={<IconLock width={14} height={14} />}
                    label="ACSA"
                    hint="Read-only: what the client sees, nothing captured"
                    selected={role === "acsa"}
                    onClick={() => { setRoleOpen(false); setRole("acsa"); }}
                  />
                </div>
              </>
            )}
          </div>

          {/* PULL THE LATEST, RIGHT FROM THE BAR — Sarel: "add a refresh sync
              feature which you put as a button on the top bar." The same
              action already existed one tap deeper, in the More menu (see
              that MoreItem's own doc comment on why a button rather than a
              swipe gesture) and inside the Shared record sheet
              (SharedPanel.tsx's own "Sync now") — this is the SAME
              shared.syncNow() call, not a third copy, just reachable
              without opening anything first. Gated identically to the
              More-menu item: hidden with nothing to sync (state "off") and
              on a locked device (syncNow() has no passphrase to sync with
              yet and would otherwise no-op silently — the Shared record
              sheet is where that device unlocks). The icon itself carries
              the "syncing now" state via shared.state, the same vocabulary
              sharedHint above already reads — no second status to keep in
              step. */}
          {shared && shared.state !== "off" && shared.unlocked && (
            <button
              type="button"
              onClick={() => shared.syncNow()}
              disabled={shared.state === "syncing"}
              title={sharedHint}
              aria-label="Refresh — pull the latest from the team record"
              className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-[8px] border"
              style={{
                background: shared.state === "error" ? "var(--warn-bg)" : "var(--panel)",
                borderColor: shared.state === "error" ? "var(--warn-line)" : "var(--line-2)",
                color: shared.state === "error" ? "var(--warn)" : "var(--ink-3)",
                opacity: shared.state === "syncing" ? 0.6 : 1,
              }}
            >
              <IconLoop width={14} height={14} />
            </button>
          )}

          {/* Whether the evidence has left the tablet yet. An auditor who has
              captured forty photographs on an apron is entitled to know they
              are still only on the apron. Silent when everything is safely in
              the record store, which is most of the time. */}
          {(sync.outstanding > 0 || sync.failed > 0) && (
            <button
              onClick={sync.run}
              disabled={sync.uploading || !sync.online}
              title={
                sync.failed
                  ? "Some photographs could not be sent to the record store. Tap to try again."
                  : sync.online
                    ? "Photographs still only on this device. Tap to send them now."
                    : "Offline — photographs will be sent when there is a network."
              }
              className="flex shrink-0 items-center gap-[5px] rounded-[8px] border px-[8px] py-[4px] font-mono text-[9.5px]"
              style={{
                background: sync.failed ? "var(--warn-bg)" : "var(--panel)",
                borderColor: sync.failed ? "var(--warn-line)" : "var(--line-2)",
                color: sync.failed ? "var(--warn)" : "var(--ink-3)",
              }}
            >
              <IconCloud width={11} height={11} />
              {sync.uploading
                ? `sending ${sync.outstanding}`
                : !sync.online
                  ? `${sync.outstanding} waiting · offline`
                  : sync.failed
                    ? `${sync.failed} failed`
                    : `${sync.outstanding} on device only`}
            </button>
          )}

          {/* Same signal, for signatures — an attendance register or an
              evidence log can be signed on one device and synced to
              SharePoint from another, same as a photograph. */}
          {(sigSync.outstanding > 0 || sigSync.failed > 0) && (
            <button
              onClick={sigSync.run}
              disabled={sigSync.uploading || !sigSync.online}
              title={
                sigSync.failed
                  ? "Some signatures could not be sent to the record store. Tap to try again."
                  : sigSync.online
                    ? "Signatures still only on this device. Tap to send them now."
                    : "Offline — signatures will be sent when there is a network."
              }
              className="flex shrink-0 items-center gap-[5px] rounded-[8px] border px-[8px] py-[4px] font-mono text-[9.5px]"
              style={{
                background: sigSync.failed ? "var(--warn-bg)" : "var(--panel)",
                borderColor: sigSync.failed ? "var(--warn-line)" : "var(--line-2)",
                color: sigSync.failed ? "var(--warn)" : "var(--ink-3)",
              }}
            >
              <IconCloud width={11} height={11} />
              {sigSync.uploading
                ? `sending ${sigSync.outstanding}`
                : !sigSync.online
                  ? `${sigSync.outstanding} waiting · offline`
                  : sigSync.failed
                    ? `${sigSync.failed} failed`
                    : `${sigSync.outstanding} signature${sigSync.outstanding === 1 ? "" : "s"} on device only`}
            </button>
          )}

          <div className="flex items-center gap-[7px] border-l pl-[9px]" style={{ borderColor: "var(--line)" }}>
            {/* THE RING AND THE COUNT SAY THE SAME THING AT md+, and used to
                say it twice — "0%" inside the ring, "0/324" beside it, both
                visible at once. Below md the ring is the ONLY progress
                indicator so its own number stays; at md+ the count takes over
                and the ring goes back to being what a ring is best at, a
                shape read at a glance, with the number moved to where a
                screen reader — or a mouse hovering — can still ask for it. */}
            <div
              className="relative h-[30px] w-[30px]"
              role="img"
              aria-label={`${pct}% of the register captured`}
              title={`${pct}% captured`}
            >
              <svg viewBox="0 0 30 30" width={30} height={30} style={{ transform: "rotate(-90deg)" }} aria-hidden>
                <circle cx="15" cy="15" r="12" fill="none" stroke="var(--line)" strokeWidth="3.5" />
                <circle
                  cx="15" cy="15" r="12" fill="none" stroke="var(--acc)" strokeWidth="3.5" strokeLinecap="round"
                  strokeDasharray={`${checks.length ? (C * done) / checks.length : 0} ${C}`}
                  style={{ transition: "stroke-dasharray 500ms cubic-bezier(.2,.7,.3,1)" }}
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center font-mono text-[8px] font-semibold md:hidden" aria-hidden>
                {pct}%
              </span>
            </div>
            {/* Stacked under the count, the auditor picker measured TWELVE
                pixels tall — the smallest control in the app, in the header, on
                a tablet. Side by side it can be 44px without the header growing
                past its 52. */}
            <div className="hidden items-center gap-[7px] md:flex">
              <b className="font-mono text-[12px] leading-[1.2] font-semibold tnum">
                {done}/{checks.length}
              </b>
              <select
                value={auditor}
                onChange={(e) => setAuditor(e.target.value)}
                aria-label="Auditor"
                className="min-h-[44px] max-w-[112px] rounded-[8px] border px-[7px] text-[10.5px] outline-none"
                style={{ background: "var(--panel)", borderColor: "var(--line-2)", color: "var(--ink-2)" }}
              >
                {AUDITORS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </header>

      {/* THE AUDIT STRIP IS GONE — folded into the "Switch audit" button in
          the masthead itself (see that button's own doc comment, just above
          the nav in this file). This used to be a second, desk-only band
          doing the identical job in more pixels: an entity `<select>`, an
          "All audits" button and a row of visit chips, costing a fixed
          40px-tall strip above every screen at sm+ to say what the masthead
          and one tap on the new button already say. Sarel had already cut
          its mobile duplicate once ("there is a duplication in KSIA label");
          this pass (item 1: "collapse the three stacked header bands into
          ONE app bar") cuts the desk one too, for the same reason. */}

      {/* WHERE THIS SCREEN SITS IN THE SEVEN-STEP FLOW, AS PLAIN TEXT IN THE
          PAGE'S OWN TITLE AREA — Sarel's second visual-hierarchy pass, item
          1: "move 'Step X of 7' into the page title area as plain small
          text (not a bordered breadcrumb band)." It used to be the third
          stacked band under the masthead: its own border-b, its own
          var(--panel) fill, permanent furniture the full width of the
          screen. FlowStepper's own markup was always just small mono text
          with two links either side (see FlowStepper.tsx) — the band was
          this wrapper's doing, not its. Dropping the border and the fill
          and sitting it directly above `<main>`, on the page's own
          background, is what turns "a fourth bar" into "a line of text at
          the top of the page" without moving the render out of AppShell
          (which would mean touching this seven-screen's worth of page
          files for a wording-free restyle). Still one central render, keyed
          off the route; FlowStepper still returns null off the sequence. */}
      {/* NOT ON /capture — build prompt 3 (Checks screen redesign, 21 Nov
          2026): "Remove the icon row clutter and the 'Step 1 of 7' line
          from this screen." Every other screen in the seven-step flow
          still shows it; FLOW_STEPS itself is untouched (Checks stays
          step 1 of 7, and Inspection's own "‹ Checks" link still works),
          only this one render is suppressed for this one route. */}
      {FLOW_STEPS.some((s) => s.href === pathname) && pathname !== "/capture" && (
        <div className="shrink-0 px-3.5 pt-2 pb-1">
          <FlowStepper current={pathname} />
        </div>
      )}

      {/* A landmark, and the one heading each screen was missing.

          Every screen started at an h2 — the check's own title on Capture, a
          section title elsewhere, nothing at all on Findings and Hazards — so
          somebody navigating by headings had no top of the document to start
          from, and no way to skip the seven-destination nav to reach the work.
          The heading is visually hidden because the screens are already
          titled by the masthead for a sighted auditor; it names the screen AND
          the audit, because "Findings" without the airport is the one thing
          this app must never be ambiguous about. */}
      {/* Asks a device with nothing captured to join the shared audit. Renders
          itself only when there is one to join and nobody has waved it away —
          see JoinPrompt.

          IN FLOW, ABOVE THE WORK, not floating over a corner of it. The first
          build put it bottom-right, which on the check screen lands squarely on
          the sticky compliance bar: the prompt would have covered the three
          buttons the whole audit is made of. A banner that pushes the work down
          costs a strip of height once and can never swallow a tap. */}
      <JoinPrompt />
      {/* Same in-flow reasoning as JoinPrompt above — a device's own storage
          failing is read here, not floated over the work. */}
      <PersistErrorBanner />
      {/* A full block, not in-flow — see TabGuard's own header for why a
          second tab gets a refusal rather than a banner. */}
      <TabGuard />

      <main id="work" className="flex min-h-0 flex-1">
        <h1 className="sr-only">
          {/* /home is reached from the brand mark rather than the nav, so it has
              no NAV row to take a label from — and "Squawk — KSIA Sep 2026" is
              the app's name where every other screen names the work. */}
          {OFF_NAV[pathname] ??
            (NAV.find((n) => n.href === pathname)?.label ?? "Squawk")}{" "}
          — {entityOf(entityCode).short} {visitLabel}
        </h1>
        {children}
      </main>

      {palette && (
        <div
          className="fixed inset-0 z-[80] flex justify-center pt-[10vh]"
          style={{ background: "rgba(16,10,32,.5)", backdropFilter: "blur(4px)" }}
          onClick={() => setPalette(false)}
        >
          <div
            className="w-[min(620px,92vw)] overflow-hidden rounded-[16px] border"
            style={{ background: "var(--panel)", borderColor: "var(--line-2)", boxShadow: "var(--e3)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b px-[17px] py-3.5" style={{ borderColor: "var(--line)" }}>
              <IconSearch width={16} height={16} style={{ color: "var(--ink-3)" }} />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                /* Named, not just placeheld. The placeholder is built from the
                   site and its check count so it is different on every screen,
                   which makes it useless to a screen reader announcing the
                   field and useless to a test trying to find it. */
                aria-label="Jump to check"
                placeholder={`Search ${entityOf(entityCode).short}'s ${checks.length} checks — ID, wording, system or ACSA figure…`}
                className="w-full border-none bg-transparent text-[14.5px] outline-none"
              />
            </div>
            <div className="max-h-[min(420px,52vh)] overflow-y-auto p-[5px]">
              {results.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setPalette(false);
                    setQ("");
                    router.push(`/capture?check=${c.id}`);
                  }}
                  className="flex w-full items-start gap-[9px] rounded-[8px] px-[11px] py-2 text-left transition-[var(--t)] hover:bg-[var(--acc-soft)]"
                >
                  <span className="w-[92px] shrink-0 pt-[1px] font-mono text-[9.5px]" style={{ color: "var(--ink-4)" }}>
                    {portalIdFor(entityCode, c.id)}
                  </span>
                  <span className="line-clamp-2 min-w-0 flex-1 text-[12px] leading-snug">{c.requirement}</span>
                  <Pill>{c.discipline}</Pill>
                </button>
              ))}
              {results.length === 0 && (
                <div className="px-4 py-6 text-center text-[12px]" style={{ color: "var(--ink-3)" }}>
                  Nothing matches.
                </div>
              )}
            </div>
            <div className="flex gap-3.5 border-t px-4 py-2 font-mono text-[9px]" style={{ borderColor: "var(--line)", color: "var(--ink-4)" }}>
              <span>↵ open</span>
              <span>esc close</span>
            </div>
          </div>
        </div>
      )}

      {help && (
        <div
          className="fixed inset-0 z-[80] flex justify-center pt-[12vh]"
          style={{ background: "rgba(16,10,32,.5)", backdropFilter: "blur(4px)" }}
          onClick={() => setHelp(false)}
        >
          <div
            className="w-[min(520px,92vw)] rounded-[16px] border p-[22px]"
            style={{ background: "var(--panel)", borderColor: "var(--line-2)", boxShadow: "var(--e3)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-3 text-[14px] font-bold">Keyboard</h3>
            <div className="grid grid-cols-[auto_1fr] items-center gap-x-3.5 gap-y-[7px] text-[12px]">
              {[
                ["⌘K", "Jump to any check"],
                ["1 – 4", "Set status: compliant, non-compliant, N/A, not available"],
                ["← →", "Previous / next check"],
                ["?", "This panel"],
                ["esc", "Close"],
              ].map(([k, v]) => (
                <span key={k} className="contents">
                  <kbd
                    className="justify-self-start rounded-[8px] border px-[7px] py-[2px] font-mono text-[10px]"
                    style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
                  >
                    {k}
                  </kbd>
                  <span>{v}</span>
                </span>
              ))}
            </div>

            <h3 className="mt-5 mb-2 text-[14px] font-bold">Voice notes</h3>
            <p className="text-[12px] leading-[1.6]" style={{ color: "var(--ink-2)" }}>
              Every voice note is recorded and kept on this device. It plays back
              beside the check it belongs to and stays there until the audit is
              exported or reset — that part needs no network and no service, and
              it is not optional.
            </p>

            {/* The consent switch. It is a switch and not a line of prose
                because "dictation is on" was previously true of every recording
                and said nowhere. */}
            <label
              className="mt-2.5 flex cursor-pointer items-start gap-2.5 rounded-[11px] border p-[11px]"
              style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
            >
              <input
                type="checkbox"
                checked={dictation}
                onChange={(e) => setDictation(e.target.checked)}
                className="mt-[2px] h-[16px] w-[16px] shrink-0 accent-[var(--acc)]"
                aria-label="Live text while recording"
              />
              <span className="min-w-0 text-[12px] leading-[1.55]">
                <b>Live text while recording</b>
                <span className="block" style={{ color: "var(--ink-2)" }}>
                  Shows words on screen as you speak. Your browser does this by
                  streaming the audio to its vendor&rsquo;s speech service — on Chrome
                  that is Google — so it is off unless you switch it on. It is
                  English-only and it is absent on iPad Safari. The recording itself
                  is unaffected either way.
                </span>
              </span>
            </label>

            <p className="mt-2.5 text-[12px] leading-[1.6]" style={{ color: "var(--ink-2)" }}>
              {transcribeOn ? (
                <>
                  <b>Transcribe</b> on a note sends that one recording to the
                  transcription service and stores what it heard, word for word. It
                  handles English and Afrikaans in the same sentence, which the
                  browser cannot. It runs only when you press it — never on save,
                  never in the background.
                </>
              ) : (
                <>
                  No transcription service is configured, so a note&rsquo;s text is
                  typed by hand. To turn it on, set{" "}
                  <code className="font-mono text-[11px]">ELEVENLABS_API_KEY</code> in
                  the deployment environment.
                </>
              )}
            </p>

            <h3 className="mt-5 mb-2 text-[14px] font-bold">Drafting &amp; transcription</h3>
            <p className="text-[12px] leading-[1.6]" style={{ color: "var(--ink-2)" }}>
              {aiOn ? (
                <>
                  A model is connected. It drafts wording, reads a procedure back in
                  plain English, offers a view on a rating, and turns a transcribed
                  voice note into the written observation — always as a suggestion you
                  accept, edit or ignore. It never sets a status, never rates a finding
                  and never writes to the record on its own. When it writes up a note,
                  the words you actually said are kept beside the suggestion so you can
                  check nothing was changed. Only text is sent to it: the check you are
                  on and, for a write-up, that transcript. Photographs are never sent to
                  it, and audio never is either.
                </>
              ) : (
                <>
                  No model is connected, and everything works without one —{" "}
                  <b>Compose from taps</b> builds your observation from the buttons you
                  have pressed, offline. To turn the assistant on, set{" "}
                  <code className="font-mono text-[11px]">ANTHROPIC_API_KEY</code> in the
                  deployment environment.
                </>
              )}
            </p>

            <p className="mt-2.5 text-[11px] leading-[1.55]" style={{ color: "var(--ink-3)" }}>
              Three things can send data off this device: live text, Transcribe and
              the assistant. Each is listed above, each is separately switched, and
              all three are off until someone turns them on. Nothing else in the app
              leaves the tablet. This is the design document&rsquo;s Q4 question and it
              is not settled yet.
            </p>
          </div>
        </div>
      )}

      {exporting && <ExportPanel onClose={() => setExporting(false)} />}
      {activityOpen && <ActivityPanel onClose={() => setActivityOpen(false)} />}
      {syncing && <SyncPanel onClose={() => setSyncing(false)} />}
      {resetting && <ResetPanel onClose={() => setResetting(false)} />}
      {audits && <AuditsPanel onClose={() => setAudits(false)} />}
      {sharedOpen && <SharedSheet onClose={() => setSharedOpen(false)} />}

      {role === "acsa" && (
        /* The same read-only ACSA state the role pill flags elsewhere in
           warn — item 4 of Sarel's second visual-hierarchy pass takes the
           brand accent off this banner so the two agree. */
        <div
          className="fixed bottom-4 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-[11px] px-3.5 py-2 text-[11.5px]"
          style={{ background: "var(--warn-bg)", color: "var(--warn)", boxShadow: "var(--e2)" }}
        >
          <IconLock width={13} height={13} />
          ACSA view — dashboard only. Capture is TPJV.
        </div>
      )}
    </div>
  );
}

/** A named section of the More menu — Sarel: "when you click on more, that
 *  list is very long." The items inside did not change, only how they read:
 *  a small caption says what kind of thing the rows below it are (somewhere
 *  to go, work leaving the device, help), so the menu reads as a handful of
 *  short, curated groups rather than one long list to scan top to bottom.
 *  `last` drops the trailing rule for whichever group ends the menu, since
 *  the panel's own bottom edge already closes it off. */
function MoreGroup({
  label,
  tone,
  last = false,
  children,
}: {
  label: string;
  tone?: "warn";
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div
        className="px-[9px] pt-[7px] pb-[3px] font-mono text-[9px] font-semibold tracking-[0.08em] uppercase"
        style={{ color: tone === "warn" ? "var(--menu-warn)" : "var(--menu-ink-2)" }}
      >
        {label}
      </div>
      {children}
      {!last && <div className="my-[4px] h-px" style={{ background: "var(--menu-line)" }} />}
    </div>
  );
}

/** One row in a masthead menu: an icon, what it does, and a line saying what
 *  that means. The hint is not decoration — "Reset" and "Start again" are the
 *  same button, and only one of them tells you it clears captured work. */
function MoreItem({
  icon,
  label,
  hint,
  onClick,
  tone,
  selected,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
  tone?: "warn";
  selected?: boolean;
}) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      /* --menu-* rather than --panel and friends: this row renders inside the
         masthead, which redefines those for the dark band. See globals.css. */
      className="flex w-full min-h-[44px] items-start gap-[9px] rounded-[8px] px-[9px] py-[8px] text-left transition-[var(--t)] hover:bg-[var(--menu-hover)]"
      style={selected ? { background: "var(--menu-acc-soft)" } : undefined}
    >
      <span
        className="mt-[1px] shrink-0"
        style={{ color: tone === "warn" ? "var(--menu-warn)" : selected ? "var(--menu-acc)" : "var(--menu-ink-2)" }}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="block text-[11.5px] font-semibold"
          style={{ color: tone === "warn" ? "var(--menu-warn)" : selected ? "var(--menu-acc)" : "var(--menu-ink)" }}
        >
          {label}
        </span>
        <span className="mt-[1px] block text-[10.5px] leading-[1.45]" style={{ color: "var(--menu-ink-2)" }}>
          {hint}
        </span>
      </span>
      {/* The current role says so in a word, not only by its tint. */}
      {selected && (
        <span className="mt-[2px] shrink-0 font-mono text-[9px]" style={{ color: "var(--menu-acc)" }}>
          NOW
        </span>
      )}
    </button>
  );
}
