import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* The tablet is the device, not a narrow desktop.
 *
 *  Three things were wrong at once, and all three cost capture rather than
 *  looks:
 *
 *  1. The desk build is a mouse design — 26px chips, 9px type. On an apron,
 *     tapped with a gloved thumb, a target missed twice is an auditor who
 *     stops capturing and writes on paper.
 *  2. The check screen went two-pane only at xl (1280px). An iPad in
 *     landscape is 1180px, so it stacked — and the reference column is first
 *     in the DOM, which put basis, thresholds and every ACSA document above
 *     the controls. Capture was below the fold on the exact device it was
 *     designed for.
 *  3. Field mode is the walkabout screen and was the one screen that never
 *     showed the walkabout options. 9,836 researched options sat in a library
 *     only the desk screen opened, and the flag marking which observations
 *     want a photograph rendered nowhere but a desk tooltip.
 *
 *  Source-read, like the other offline suites. */

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");

const css = src("app", "globals.css");
const detail = src("components", "CheckDetail.tsx");
const channelsSrc = src("components", "CheckChannels.tsx");
const acsaPanel = src("components", "AcsaRequirementPanel.tsx");
/* build prompt 7 (22 Nov 2026): /field is now a redirect; moved to walk/page.tsx. */
const field = src("app", "(app)", "walk", "page.tsx");
const capture = src("components", "Capture.tsx");
const shell = src("components", "AppShell.tsx");
const sticky = src("components", "StickyActions.tsx");
const addItem = src("components", "AddItemSheet.tsx");

let failures = 0;
const check = (name, cond, detailText = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detailText ? `  [${detailText}]` : ""}`);
  }
};

/* --------------------------------------- Part 1: targets a thumb can hit */

check(
  "the touch floor applies where the pointer is coarse",
  /@media \(pointer: coarse\)/.test(css),
  "a mouse should see no change at all"
);

check(
  "buttons and selects get a 44px floor on touch",
  /button:not\(\.tap-tight\)[\s\S]{0,200}?min-height: 44px;/.test(css),
  ""
);

check(
  "icon-only controls get width too",
  /:has\(> svg:only-child\)[\s\S]{0,80}?min-width: 44px;/.test(css),
  "an icon button has no text to widen it"
);

check(
  "form fields are 16px on touch",
  /input,\s*\n\s*textarea,\s*\n\s*select \{\s*\n\s*font-size: 16px;/.test(css),
  "iOS zooms the page in below 16px and does not zoom back out"
);

check(
  "the floor is opt-out-able",
  /\.tap-tight/.test(css),
  "a global floor with no escape hatch breaks a dense strip somewhere"
);

check(
  "Answer Library chip rows opt in",
  /\.chip-row button \{[\s\S]{0,80}?min-height: 44px;/.test(css) &&
    /chip-row/.test(detail),
  "the chips are the capture control — they are the targets that matter most"
);

/* ------------------------------------- Part 2: capture is not below the fold */

/* THE TWO-COLUMN TAB STRIP IS GONE (build prompt 3, "the check, one
   screen" redesign, 21 Nov 2026) — not narrowed, removed. What it
   guarded against — a second copy of the controls, doubling what an
   auditor has to track — is now guarded a different way: there is
   exactly one Interview/Evidence/Walk row each, flat content, not a
   tab that could exist twice in two columns because there is only one
   column left. */
check(
  "the check screen is a single column at every width — no two-pane tab split survives",
  !/lg:grid-cols-\[minmax\(0,1fr\)_minmax\(0,1\.08fr\)\]/.test(detail) &&
    !/role="tabpanel"/.test(detail) &&
    !/lg:w-1\/2 lg:shrink-0 lg:overflow-y-auto lg:border-r/.test(detail),
  "a tab strip per column was the busyness Sarel named — removing the second column removes the risk of a second strip with it"
);
check(
  "each channel row (Interview, Evidence, Walk) appears exactly once, not duplicated across a layout split",
  (detail.match(/<CheckChannels\b/g) || []).length === 1 &&
    (channelsSrc.match(/title="Interview"/g) || []).length === 1 &&
    (channelsSrc.match(/title="Evidence"/g) || []).length === 1 &&
    (channelsSrc.match(/title="Walk"/g) || []).length === 1
);

/* CAPTURE STILL COMES BEFORE REFERENCE — same concern the old strip-
   ordering check guarded ("an auditor is not scrolling past four pages
   of background to reach the controls"), now satisfied more directly:
   the three channel rows sit in the normal scroll flow right after the
   question; ACSA's own wording and the register's reference material
   are not in that flow at all by default — they are a Sheet, reached
   only on request. */
check(
  "the channel rows sit ahead of any reference content in the DOM, not behind it",
  detail.indexOf("<CheckChannels") <
    detail.indexOf('<Sheet open={sheet === "standard"}'),
  "the reference used to be first in the DOM and sat above the controls when the panes stacked — it must not be first again"
);

check(
  "the reference is still reachable, not hidden behind a desktop-only class",
  !/hidden lg:block[\s\S]{0,200}?AcsaRequirementPanel/.test(detail) &&
    /<AcsaRequirementPanel check=\{check\} \/>/.test(detail) &&
    /check\.siteVariant\?\.conflict \? \(/.test(acsaPanel) &&
    /\) : check\.siteVariant \? \(/.test(acsaPanel),
  "the site variant must never be collapsed away — 40 checks are stricter here, and the panel that shows it is unconditionally reachable from CheckDetail, not width-gated"
);

/* ------------------------- Part 3: field mode does the walkabout it is for */

check(
  "field mode loads the Answer Library",
  /useAnswerLibrary\(\)/.test(field),
  "the walkabout screen was the one screen that never opened it"
);

/* "FIELD MODE SHOWS THE RESEARCHED WALKABOUT OPTIONS" AND "TAPPING AN
   OPTION RECORDS IT" ARE GONE, 11 October 2026 — Sarel: remove the answer
   options from the popup screen. `library?.[c.id]?.WO ?? []` is still read
   (for `needsPhoto`, two checks below) but no longer `.map()`-ed into chips,
   and nothing in this popup calls `setWalkabout` any more — the desk
   screen's own Walkabout tab (CheckDetail.tsx) is the only place left that
   does. The regression to guard against is the chips coming back. */
check(
  "the researched walkabout options do not come back in the popup",
  /library\?\.\[c\.id\]\?\.WO \?\? \[\]/.test(field) &&
    !/wo\.map\(\(w, i\) =>/.test(field) &&
    !/setWalkabout\(c\.id, i, w\.sets\)/.test(field),
  "four status buttons is not a visual inspection — WO is still read for needsPhoto, just no longer rendered as chips"
);

check(
  "the photograph expectation is computed from the library flag",
  /wo\[picked\]\?\.photo === true && photos\.length === 0/.test(field),
  "the flag was carried in the data and rendered nowhere but a desk tooltip"
);

check(
  "and said on screen while the auditor is still in front of the asset",
  /Photograph expected for this observation/.test(field),
  ""
);

/* Gone with the chips themselves, 11 October 2026 — see the note two checks
   above. The desk screen's Walkabout tab still carries its own copy of this
   marker (CheckDetail.tsx), unaffected. */
check(
  "the option's own photo marker is gone from the popup too",
  !/w\.photo \? " 📷" : ""/.test(field),
  ""
);

/* ------------------------------------------------- Part 4: less scrolling */

/* RETIRED 2026-09-10, and replaced rather than deleted.
   This asserted the card grid the "Seen on the walk" section used — a block of
   ad-hoc items above the register, three across on a tablet. That section is
   gone: Sarel asked for walk items to be filed into the asset system they
   belong to rather than shown at the top, so they are rows in the same list as
   the check-points now and there is no grid left to be three-up. What the
   assertion was really protecting — that a tablet in landscape shows more work
   per screen and not fewer — is protected by the row list itself, so the test
   moves to the property that replaced it. */
check(
  "walk items are rows in the asset system, not a block above the register",
  /data-walk=\{it\.id\}/.test(field) &&
    /for \(const it of walkVisible\) bucket\(it\.system\?\.trim\(\) \|\| NO_SYSTEM\)\.walk\.push\(it\);/.test(
      field
    ) &&
    !/Seen on the walk · not part of the/.test(field),
  "an item filed somewhere else entirely is one the auditor does not see again until the export"
);

check(
  "and a walk item says it is not one of ACSA's, in words and not by colour",
  /ADDED ON THE WALK/.test(field),
  "a row that looks like one of the 324 while being none of those things is the most misleading thing this screen could render"
);

/* --------------------------- Part 5: the scope bugs this pass turned up */

check(
  "media is named with the entity in view",
  /const entityCode = useEntityCode\(\);/.test(capture) &&
    !/CURRENT_ENTITY/.test(capture),
  "a voice note recorded at Cape Town was filenamed FALE-voice-…"
);

check(
  "field mode's zone note names the entity in view",
  !/CURRENT_ENTITY/.test(field),
  ""
);

/* ------------------------ And the phone, for the walkabout ---------------- */

/* The site walkabout is done on a PHONE, not the tablet — nobody carries an
   iPad up a ladder. Measured on an iPhone 12 (390x664) before any of this:

     the nav was 36px wide holding 844px of destinations

   It scrolled, technically. A 36px sliver is not a control, it reads as a
   rendering fault, and against the dark masthead it was a black stub. The
   whole navigation was effectively gone on the device the screen is for. */

check(
  "below sm the header wraps so the nav gets a row of its own",
  /masthead flex min-h-\[52px\] shrink-0 flex-wrap[\s\S]{0,80}sm:h-\[52px\] sm:flex-nowrap/.test(shell),
  "36px of navigation on the device the walkabout is actually done on"
);

check(
  /* THE WRAPPER, not the scrolling element itself — split in two on
     28 September 2026 so a fade could sit fixed at the nav's edge while the
     nav underneath it scrolls, which needs a positioned ancestor the fade can
     anchor to. The wrapper still claims the row exactly as it did when it was
     one element; only the scrolling and the "flex" that does it moved one
     level in, onto <nav> itself. */
  "and the nav's wrapper claims that whole row, going back to a flex child from sm",
  /order-last relative w-full min-w-0 shrink-0 basis-full[\s\S]{0,90}sm:order-none sm:w-auto sm:flex-1 sm:basis-auto/.test(
    shell
  ) && /app-nav hide-scrollbar flex w-full/.test(shell)
);

/* FOUR HEADER CONTROLS BECAME ONE MENU.
   Sync, Export, Start again and the shortcuts sheet each held a slot in the
   masthead all day. Reset and the shortcuts sheet were hidden below sm to keep
   an iPhone SE header at two rows rather than three — 107px of a 568px screen
   instead of 155px. They are all in "More" now, which costs ONE slot, so the
   phone gets the two that matter back rather than losing the other two. */
check(
  "the four header actions are one menu, so the phone header stays two rows",
  /aria-haspopup="menu"/.test(shell) &&
    /label="Keyboard shortcuts"/.test(shell) &&
    /label="Start again"/.test(shell) &&
    /label="Export the workbook"/.test(shell) &&
    /label="Sync to the portal"/.test(shell),
  "four slots for controls used once a day, on every screen, all audit"
);

check(
  "and the menu itself is offered at EVERY width — Export and Sync were never phone-only losses",
  /className="relative">\s*\n\s*<button\s*\n\s*onClick=\{\(\) => \{ setMore/.test(shell),
  "a menu hidden below sm would have taken exporting from a phone away entirely"
);

/* The role simulator stays the one control a phone can go without: it exists
   so somebody can see what ACSA sees, and nobody does that one-handed. */
check(
  "the role pill is still desk-and-tablet only",
  /className="relative hidden sm:block">\s*\n\s*<button\s*\n\s*onClick=\{\(\) => \{ setRoleOpen/.test(shell)
);

check(
  "THE ACTION BAR CLEARS THE HOME INDICATOR",
  /paddingBottom: "calc\(0\.625rem \+ var\(--sticky-safe\)\)"/.test(sticky) &&
    /--sticky-safe: env\(safe-area-inset-bottom\);/.test(css),
  "bottom-0 on an iPhone puts Save & next under the one bit of screen furniture nobody can move"
);

check(
  "and only ONE of the two bottom bars pads for it",
  /--sticky-safe: 0px;/.test(css) && /--bottom-nav: calc\(56px \+ env\(safe-area-inset-bottom\)\)/.test(css),
  "both padding would float the action bar on 34px of nothing"
);

check(
  "the action bar sits ABOVE the bottom nav, not behind it",
  /bottom: "var\(--bottom-nav\)"/.test(sticky) &&
    /* the CODE, not the prose describing it — this assertion tripped on its
       own file's header comment the first time it was written */
    !/className="sticky bottom-0/.test(sticky)
);

/* 11 October 2026: folded onto the title's own row (Sarel: this view also
   has a lot of wasted space on top, optimise it) rather than sitting under
   it as its own stacked block — a few extra characters of width instead of
   a whole line of height. Still hidden below sm; a 664px phone has room
   for neither version of it. The class lost `mt-1 max-w-[78ch]` (no
   longer its own line to cap the width of) and the size dropped a notch
   to `text-[11.5px]` to sit quietly beside the title. */
check(
  "the walkabout's preamble is kept off the phone's first screen",
  /hidden text-\[11\.5px\] sm:block/.test(field),
  "preamble, toggle, search and a category note filled all 664px and the first check-point sat below the fold"
);

/* THE CAVEAT IS THE EXCEPTION, and it took a defect to see why.
   It used to carry `hidden ... sm:block` alongside the preamble, on the same
   reasoning — prose, costs a scroll, hide it on a phone. But it is not prose:
   it is the sentence saying the location axis is not really locations, and the
   register's `area` column it falls back on holds 133 values of which a third
   are not places ("Appointments", "Documentation", "Lessons learnt"). Hiding it
   below sm meant the auditor most likely to read "Appointments" as somewhere
   to walk to was the only one never told it is not. So the phone gets a short
   version and the tablet the full one; neither gets nothing. */
check(
  "the zone caveat renders at 375px, shortened rather than hidden",
  /register&rsquo;s categories, not physical zones\./.test(field) &&
    /<span className="sm:hidden">/.test(field) &&
    !/mt-\[7px\] hidden text-\[10\.5px\] leading-\[1\.5\] sm:block/.test(field),
  "a caveat nobody on a phone can read is a caveat that is not there"
);

/* And the row of filter chips that used to sit under it is gone entirely — the
   list is a tree grouped by discipline now, so a discipline filter chip was a
   second control doing the tree's job, at about 50px of a 664px screen. */
/* A SCREEN IS CALLED WHAT ITS TAB CALLS IT.
   The navigation says "Inspection"; this heading said "Site walkabout", so an
   auditor told to go to Inspection arrived somewhere apparently else. Same
   defect the home screen's flow-strip test caught on the HIRA rename, on a
   screen nothing was checking. */
/* A STICKY HEADER INSIDE AN `overflow-hidden` BOX NEVER STICKS.
   `overflow: hidden` makes an element its own scroll container, so a
   position:sticky child sticks within THAT box — and the tree wrapper is
   taller than the viewport and cannot itself scroll, so the group header
   scrolled away in silence. It looked identical to a header that had not
   reached its stopping point yet, which is why this is asserted rather than
   eyeballed: the screenshot that caught it only caught it because the header
   was expected and absent. */
check(
  "the inspection tree does not clip its own sticky group headers",
  /* UX-audit P1's mechanical border-radius pass (src/components/ui/
     primitives.tsx) moved this ad-hoc 13px value to the shared scale's
     11px tier — nearest of {8, 11, 16} — along with every other rounded-
     [13px] in the app. The radius number is incidental to what this
     assertion protects (that this wrapper is never combined with
     overflow-hidden); it is updated here to track that move. */
  /className="rounded-\[11px\] border"/.test(field) &&
    !/overflow-hidden rounded-\[11px\]/.test(field),
  "the square corner where the first group row meets the border is the price of a header that works"
);
check(
  "the group header stops below the sticky filter bar, not under it",
  /stickyTop=\{barH\}/.test(field) && /new ResizeObserver\(measure\)/.test(field),
  "measured rather than a constant: the bar's height changes with the width and with the axis"
);

check(
  "the Inspection screen names itself as the navigation names it",
  /* 2026-09-10: 16px on a phone, 18px from sm. The subtitle wrapped the
     heading onto a second line at 375px, which is 22px of a 664px screen spent
     restating the tab name — so it is desk-only and the title shrank with it.
     11 October 2026: the two-tier size collapsed to one flat 15px when the
     title and the (now-adjacent) preamble moved onto the same flex row — see
     the preamble check above. The assertion is unchanged in substance: the
     screen is called what the navigation calls it. */
  /<h2 className="text-\[15px\] font-bold">\s*\n\s*Inspection/.test(field),
  "the audit method's word for the session is kept as the subtitle, not as the title"
);

check(
  "the filter chip row is not back",
  !/All \$\{groupBy === "area"/.test(field),
  "the tree is the filter; two controls for one job is how they drift apart"
);

check(
  "NAVIGATION IS UNDER THE THUMB ON A PHONE",
  /\.app-nav \{[\s\S]{0,200}position: fixed;[\s\S]{0,200}bottom: 0;/.test(css) &&
    /@media \(max-width: 639\.98px\)/.test(css),
  "eight destinations pinned to the top of a 664px screen, on a walkabout done one-handed"
);

check(
  "and it is the SAME nav element, not a second copy of the links",
  (shell.match(/<nav/g) || []).length === 1,
  "two navs is two sets of counts to keep in step and two things to get wrong"
);

check(
  "the scrolling content and the toasts both clear it",
  /\.app-scroll \{\s*padding-bottom: var\(--bottom-nav\);/.test(css) &&
    /\.toast-bottom \{\s*bottom: calc\(22px \+ var\(--bottom-nav\)\);/.test(css),
  "a row you can see and cannot press"
);

/* EVERY SCREEN NEEDS ITS OWN SCROLLER, NOT JUST THE ONES SOMEBODY REMEMBERED.
 *
 *  html/body are `overflow: hidden` on purpose (see the note at the top of
 *  globals.css) — the document never scrolls, so a screen with no `.app-scroll`
 *  of its own has NO WAY to scroll at all. Nine screens shipped exactly that
 *  way: isf, ppe, site-access, attendance, interviews, diary, evidence,
 *  people and forms all read fine with nothing in them, because a page that
 *  fits the viewport does not need to scroll — and then a real check with a
 *  few people on it, or a long evidence log, pushed its own Save/Close button
 *  past the bottom of the screen with no way to reach it. Sarel: "i cant
 *  scroll down, i dont see save and close buttons." Source-read because this
 *  is a structural property of the page, not a rendered pixel — but checked
 *  against every page the app actually has, not a hand-picked list, so a
 *  tenth screen added later without `.app-scroll` fails this too.
 *
 *  /capture is the one deliberate exception: it is a two-pane layout, and the
 *  scroller lives on CheckDetail's own root (checked separately, just above),
 *  not on capture/page.tsx.
 *
 *  UPDATED, 13 October 2026 — /review was rebuilt onto the same rail-plus-
 *  CheckDetail shape (task: "the central place to review everything for an
 *  audit check"; see tests/review.test.mjs), so it inherited the same
 *  exception for the same reason: CheckDetail is what scrolls, and a second
 *  `.app-scroll` wrapped around it here would be a second scroller for one
 *  scrollable thing.
 *
 *  UPDATED again — /workspace (the consolidated capture tree, see its own
 *  page header) is the same shape a third time: a tree rail with its own
 *  `overflow-y-auto` plus CheckDetail on the right when a check is active.
 *  Same reason, same exception.
 *
 *  UPDATED AGAIN, build prompt 7 (22 Nov 2026) — /field is now a bare
 *  server-side redirect() to /walk (see that file's own header comment):
 *  it never renders any layout at all, so a scroller on it would be dead
 *  code, not a fix for anything. /walk, which carries the real screen this
 *  rule exists to check, is in `screenDirs` on its own account and already
 *  has `.app-scroll`, ported unchanged from field/page.tsx.
 *
 *  UPDATED AGAIN, build prompt 8 (22 Nov 2026) — /closure and /raise are
 *  now the same kind of bare redirect() (to /issues?filter=carried and
 *  /issues?open=raise respectively; see each file's own header), same
 *  reasoning as /field above. /review is already excluded by name, for
 *  its own two-pane reason, so it needed no new entry here even though it
 *  is also a redirect now. /issues, which carries the real screens this
 *  rule exists to check, is in `screenDirs` on its own account and already
 *  has `.app-scroll` in its "Carried" branch, ported unchanged from
 *  closure/page.tsx. */
const appDir = path.join(here, "..", "src", "app", "(app)");
const screenDirs = fs
  .readdirSync(appDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(appDir, d.name, "page.tsx")))
  .map((d) => d.name)
  .filter(
    (name) =>
      name !== "capture" &&
      name !== "review" &&
      name !== "workspace" &&
      name !== "field" &&
      name !== "closure" &&
      name !== "raise",
  );
const missingScroller = screenDirs.filter(
  (name) => !/app-scroll/.test(src("app", "(app)", name, "page.tsx"))
);
check(
  "every screen (bar capture's and review's two-pane exception) has its own .app-scroll",
  missingScroller.length === 0,
  `checked ${screenDirs.length} screens, missing on: ${missingScroller.join(", ")}`
);

/* THE ICON-ONLY RANGE IS GONE, Sarel: "add the label for each menu items" —
   every inactive icon between Checks and Dashboard read as unlabelled at
   desktop widths (everything from sm to 1440px), which is exactly what this
   direct instruction asked fixed. Every item now shows its SHORT label
   (`n.short ?? n.label` — the same short forms the phone's bottom bar
   already used) from sm up, active or not; `nav`'s own overflow-x-auto is
   the fallback at the very narrowest desktop widths rather than hiding text
   again. */
check(
  "every destination keeps a label from sm up, not just the active one",
  /className="hidden sm:inline">\{n\.short \?\? n\.label\}/.test(shell),
  "icons must carry a visible label at every desktop width, per Sarel's direct instruction"
);
check(
  "the old icon-only-until-1440px state is gone from the label/count spans themselves",
  !/className=\{[^}]*min-\[1440px\]/.test(shell) && !/className="[^"]*min-\[1440px\]/.test(shell),
  "min-[1440px]:inline must not survive in any className this bar's label/count spans actually render"
);

/* FIX, 21 Oct 2026, folded into the same header pass that made the check
   above: the active item used to carry no "hidden" class at all on its
   full-label span, so it rendered on the bottom bar too — for Asset
   Assurance specifically, that was "Asset Assurance" rather than "Assets",
   and it overflowed the bar by ~50px at 375px and ~11px at 414px with
   Dashboard clipped off the end. Both the active and inactive paths now
   read the same short label below sm. */
check(
  "the active item's bottom-bar label is the short one too, not the full one that overflowed",
  /className="block text-center text-\[11px\] leading-\[1\.05\] font-semibold whitespace-nowrap sm:hidden"\s*\n\s*>\s*\n\s*\{n\.short \?\? n\.label\}/.test(
    shell
  ),
  "Asset Assurance's active bottom-bar label must read n.short ?? n.label (\"Assets\"), unconditionally, or it overflows the 390/414px bar again"
);

check(
  "pull-to-refresh cannot reload the app mid-walkabout",
  /overscroll-behavior-y: contain;/.test(css),
  "over-scrolling upward is not a rare accident on a list you scroll for 168,000 pixels"
);

check(
  "and the 300ms double-tap delay is gone from everything tappable",
  /touch-action: manipulation;/.test(css) && /-webkit-tap-highlight-color: transparent;/.test(css),
  "a third of a second of nothing after every answer is what makes an app feel broken"
);

check(
  "the walkabout's search box is a real target",
  /* 2026-09-10: `min-w-0` was added when the discipline filter came to share
     this row — without it the flex child refuses to shrink and the search box
     pushes the filter off the edge on a 375px screen. The 40px is the part
     under test and it is untouched. */
  /min-h-\[40px\] w-full min-w-0 border-none bg-transparent text-\[13px\]/.test(field),
  "24px, and it is how an auditor finds the check for the thing in front of them"
);

/* 2026-09-10: Findings no longer HAS an empty screen. It used to early-return
   "no findings yet" when nobody had raised one; it is an asset-system
   assessment now, and every site has asset systems whether or not anything was
   found against them — a system with nothing against it is precisely what has
   to be rateable. The one remaining early return is the hazard register's, and
   the property under test is unchanged for it. */
check(
  "the EMPTY state clears the bottom bar too",
  /app-scroll flex flex-1 items-center justify-center p-8/.test(
    src("app", "(app)", "hazards", "page.tsx")
  ),
  "it is an early return, so it misses the scroller's padding — and its one button is the whole screen"
);

check(
  "and Findings has no empty screen to clear, because it cannot be empty",
  !/app-scroll flex flex-1 items-center justify-center p-8/.test(
    src("app", "(app)", "findings", "page.tsx")
  ),
  "every site has asset systems; one with nothing found against it is the one that most needs rating"
);

/* ---- THE INSPECTION TAB (/field), ROUND 2 — Sarel, on a real phone
   screenshot of "Add an inspection item": "doesnt look like you made any
   changes tonight on the inspections page for mobile." The earlier
   field-capture mobile pass touched CheckDetail.tsx — the "Checks" tab in
   the bottom nav (/capture) — not "Inspection" (/field), a different
   screen. This closes the two gaps a real screenshot of /field's own
   AddItemSheet showed: the same attribution-line clutter CheckDetail.tsx
   already lost, and icon-only Photo/Voice buttons that read as no
   different from before. ------------------------------------------------ */

check(
  "the per-check sheet's own attribution line is desktop-only on /field too, same as CheckDetail's",
  /const subtitle = isWideDetail \? "ACSA check-point/.test(field)
);

check(
  "the Add-item sheet's own explanatory paragraph is desktop-only, not on every phone screen",
  /hidden text-\[11px\] sm:block/.test(addItem)
);

check(
  "Photo and Voice note on the Add-item sheet are labelled, not bare icons — the visible difference a screenshot can show",
  !/<PhotoButton\s*\n\s*compact/.test(addItem) && !/<VoiceNoteButton\s*\n\s*compact/.test(addItem)
);

/* ------------------------------------------------------------------ result */

console.log(
  failures === 0 ? "\nTABLET OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`
);
process.exit(failures === 0 ? 0 : 1);
