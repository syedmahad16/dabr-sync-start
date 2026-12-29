import { useCallback, useEffect, useRef, useState } from "react";
import { saveDraftFn } from "@/functions/projects";
import type { StepDraft } from "@/lib/types";

export type DraftStatus = "idle" | "saving" | "saved" | "retrying" | "secret" | "conflict";
type Content = Pick<StepDraft, "fields" | "value" | "stuck">;

const WAIT_MS = 800;
const RETRY_MS = 4000;

/**
 * Saves an answer shortly after typing stops, one save at a time, and keeps
 * trying while the connection is down. Nothing is saved until something changes.
 */
export function useDraft({
  projectId,
  requirementId,
  content,
  start,
  onSaved,
}: {
  projectId: string;
  requirementId: string;
  content: Content;
  start: StepDraft | undefined;
  /** Keeps the page's copy current, so moving between steps shows the latest. */
  onSaved: (draft: StepDraft) => void;
}) {
  const [status, setStatus] = useState<DraftStatus>(start ? "saved" : "idle");
  const [theirs, setTheirs] = useState<StepDraft | null>(null);
  const key = JSON.stringify(content);
  const state = useRef({
    base: start?.version ?? 0,
    saved: key,
    latest: key,
    busy: false,
    stop: false,
  });
  const timer = useRef<number | undefined>(undefined);
  const savedCallback = useRef(onSaved);
  savedCallback.current = onSaved;

  const save = useCallback(async () => {
    const s = state.current;
    window.clearTimeout(timer.current);
    if (s.busy || s.stop || s.latest === s.saved) return;
    s.busy = true;
    const sending = s.latest;
    setStatus((was) => (was === "retrying" ? was : "saving"));
    let again = 0;
    try {
      const body = JSON.parse(sending) as Content;
      const res = await saveDraftFn({
        data: { projectId, requirementId, ...body, base: s.base },
      });
      if (res.status === "saved") {
        s.base = res.version;
        s.saved = sending;
        savedCallback.current({ requirement_id: requirementId, ...body, version: res.version });
        setStatus("saved");
        if (s.latest !== sending) again = WAIT_MS;
      } else if (res.status === "conflict") {
        s.stop = true;
        setTheirs(res.draft);
        setStatus("conflict");
      } else if (res.status === "secret") {
        setStatus("secret");
        if (s.latest !== sending) again = WAIT_MS;
      } else {
        s.stop = true;
        setStatus("idle");
      }
    } catch {
      setStatus("retrying");
      again = RETRY_MS;
    } finally {
      s.busy = false;
    }
    if (again && !s.stop) timer.current = window.setTimeout(() => void save(), again);
  }, [projectId, requirementId]);

  useEffect(() => {
    const s = state.current;
    s.latest = key;
    if (s.stop || key === s.saved) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), WAIT_MS);
  }, [key, save]);

  useEffect(() => {
    const now = () => void save();
    const warn = (e: BeforeUnloadEvent) => {
      const s = state.current;
      if (!s.stop && s.latest !== s.saved) e.preventDefault();
    };
    window.addEventListener("online", now);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("online", now);
      window.removeEventListener("beforeunload", warn);
      now(); // leaving for another step: don't lose the last words
      window.clearTimeout(timer.current);
    };
  }, [save]);

  return {
    status,
    theirs,
    /** After a conflict: carry on from the other version, or save over it. */
    resolve: (keep: "mine" | "theirs") => {
      const s = state.current;
      if (!theirs) return;
      s.base = theirs.version;
      s.stop = false;
      if (keep === "theirs") {
        const { fields, value, stuck } = theirs;
        s.saved = JSON.stringify({ fields, value, stuck });
        savedCallback.current(theirs);
      }
      setTheirs(null);
      setStatus("saved");
      if (keep === "mine") void save();
    },
    /** Submitting: no more draft saves for this step. */
    stop: () => {
      state.current.stop = true;
      window.clearTimeout(timer.current);
    },
    resume: () => {
      state.current.stop = false;
    },
  };
}
