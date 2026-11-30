"use client";
/* VOICE NOTES IN TRIAGE — Sarel, 1 Dec 2026: "i dont see the voicenote or
   transcription in the triage, i should be able to convert the voicenote to
   transcription one by one or in bulk on the triage page. i should also see
   the transcriptions."

   A voice note recorded on an audit check lives on that check's response, not
   on the Triage row, so the row never showed it. Two pieces:
   - CheckVoiceNotes: under a row's text, every voice note (the check's own and
     the finding's own) with its transcript, or a Transcribe button.
   - TranscribeAllVoiceNotes: one button on the Triage toolbar that transcribes
     every untranscribed recording for this visit, one after another.
   Verbatim only: the transcript is stored on the recording, exactly as the
   check screen's own Transcribe button does. Nothing is rewritten and nothing
   enters a report. */
import { useRef, useState } from "react";
import { getBlob } from "@/lib/media";
import { transcribe, useTranscribeAvailable } from "@/lib/assist";
import { useStore } from "@/lib/store";
import type { Attachment, Finding, Response } from "@/lib/types";

type Owner = { kind: "check"; checkId: string } | { kind: "finding"; id: string };

export function voiceNotesOf(f: Finding, chk: Response | undefined): { owner: Owner; a: Attachment }[] {
  const out: { owner: Owner; a: Attachment }[] = [];
  if (f.checkId && chk) for (const a of chk.attachments ?? []) if (a.kind === "voice") out.push({ owner: { kind: "check", checkId: f.checkId }, a });
  for (const a of f.attachments ?? []) if (a.kind === "voice") out.push({ owner: { kind: "finding", id: f.id }, a });
  return out;
}

const canRun = (a: Attachment) => !!a.blobKey && !a.transcript && !a.unavailable;

function useSave() {
  const updateAttachment = useStore((s) => s.updateAttachment);
  const updateFindingAttachment = useStore((s) => s.updateFindingAttachment);
  return (o: Owner, id: string, patch: Partial<Attachment>) =>
    o.kind === "check" ? updateAttachment(o.checkId, id, patch) : updateFindingAttachment(o.id, id, patch);
}

async function hear(a: Attachment): Promise<string> {
  const blob = await getBlob(a.blobKey!);
  if (!blob) throw new Error("The audio for this note is no longer stored on this device.");
  return (await transcribe(blob, a.name || "note.webm")).text;
}

export function CheckVoiceNotes({ f, chk }: { f: Finding; chk: Response | undefined }) {
  const notes = voiceNotesOf(f, chk);
  const available = useTranscribeAvailable();
  const save = useSave();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (notes.length === 0) return null;
  return (
    <div data-testid="voice-notes" className="mt-[4px] flex flex-col gap-[4px]" onClick={(e) => e.stopPropagation()}>
      {notes.map(({ owner, a }, i) => {
        const dead = !!a.unavailable || (!a.blobKey && !a.dataUrl && !a.transcript);
        return (
          <div key={a.id} className="rounded-[7px] border px-[7px] py-[4px] text-[11px]" style={{ borderColor: "var(--line-2)", background: "var(--sunken)", color: "var(--ink-2)" }}>
            <div className="flex flex-wrap items-center gap-[6px]">
              <span className="font-semibold">Voice note {notes.length > 1 ? i + 1 : ""}</span>
              {a.transcript ? (
                <span style={{ color: "var(--ink-4)" }}>{a.transcriptSource === "service" ? "transcribed" : a.transcriptSource === "browser" ? "dictated" : "typed"}</span>
              ) : dead ? (
                <span style={{ color: "var(--ink-4)" }}>no audio stored</span>
              ) : (
                <span style={{ color: "var(--ink-4)" }}>not transcribed</span>
              )}
              {canRun(a) && available && (
                <button
                  type="button"
                  data-testid="transcribe-one"
                  disabled={busy === a.id}
                  className="rounded-[6px] px-[7px] py-[2px] font-semibold disabled:opacity-55"
                  style={{ background: "var(--acc)", color: "#fff" }}
                  onClick={async () => {
                    setBusy(a.id);
                    setErr(null);
                    try {
                      save(owner, a.id, { transcript: await hear(a), transcriptSource: "service", transcribedAt: Date.now() });
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : "Transcription failed.");
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {busy === a.id ? "Transcribing…" : "Transcribe"}
                </button>
              )}
              {a.transcript && (
                <button type="button" className="underline" style={{ color: "var(--acc)" }} onClick={() => setOpen((s) => ({ ...s, [a.id]: !s[a.id] }))}>
                  {open[a.id] ? "Show less" : "Show full"}
                </button>
              )}
            </div>
            {a.transcript && a.usedAs && !open[a.id] ? (
              <p data-testid="voice-used" className="m-0 mt-[2px]" style={{ color: "var(--ink-4)" }}>
                {a.usedAs === "issue" ? "Moved to an issue" : "Saved as the internal note"} — shown in the row above.
              </p>
            ) : (
              a.transcript && <p data-testid="voice-transcript" className={`m-0 mt-[2px] whitespace-pre-line break-words italic leading-[15px] ${open[a.id] ? "max-h-[260px] overflow-y-auto" : "line-clamp-3"}`}>
                “{a.transcript}”
              </p>
            )}
          </div>
        );
      })}
      {err && <div role="alert" className="text-[10.5px]" style={{ color: "var(--bad)" }}>{err}</div>}
    </div>
  );
}

/** Toolbar button: every untranscribed recording for these rows, in turn. */
export function TranscribeAllVoiceNotes({ rows, responses }: { rows: Finding[]; responses: Record<string, Response> }) {
  const available = useTranscribeAvailable();
  const save = useSave();
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const guard = useRef(false);
  /* One recording is owned by one place, so a note reached from two rows (a
     check row and its raised finding) is only counted and sent once. */
  const seen = new Set<string>();
  const todo: { owner: Owner; a: Attachment }[] = [];
  for (const f of rows)
    for (const n of voiceNotesOf(f, f.checkId ? responses[f.checkId] : undefined))
      if (canRun(n.a) && !seen.has(n.a.id)) { seen.add(n.a.id); todo.push(n); }
  if (!available) return null;
  async function run() {
    if (guard.current) return;
    guard.current = true;
    setRunning(true);
    setErrors([]);
    setDone(0);
    let ok = 0;
    for (const { owner, a } of todo) {
      try {
        save(owner, a.id, { transcript: await hear(a), transcriptSource: "service", transcribedAt: Date.now() });
        setDone(++ok);
      } catch (e) {
        setErrors((cur) => [...cur, e instanceof Error ? e.message : "Transcription failed."].slice(0, 3));
      }
    }
    setRunning(false);
    guard.current = false;
  }
  return (
    <div className="flex flex-col gap-[2px]">
      <button
        type="button"
        data-testid="transcribe-all"
        onClick={() => void run()}
        disabled={running || todo.length === 0}
        title="Sends each recording that has no transcript to the transcription service and keeps the words verbatim. Nothing goes in a report."
        className="min-h-[32px] whitespace-nowrap rounded-[8px] border px-3 py-1 text-[11.5px] font-semibold disabled:opacity-55"
        style={{ background: "var(--surface, #fff)", borderColor: "var(--line-2)", color: "var(--ink)" }}
      >
        {running ? `Transcribing… ${done}/${todo.length + done}` : todo.length === 0 ? "No voice notes to transcribe" : `Transcribe ${todo.length} voice note${todo.length === 1 ? "" : "s"}`}
      </button>
      {errors.map((e, i) => (
        <span key={i} role="alert" className="text-[10px]" style={{ color: "var(--bad)" }}>{e}</span>
      ))}
    </div>
  );
}
