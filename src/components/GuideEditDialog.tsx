import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Undo2 } from "lucide-react";
import { useApp } from "../state";
import type { Dataset, Guide, GuideProgress } from "../core/types";
import type { StructuralBlock, StructuralOperation } from "../core/routeEditing";
import { SavedRouteComparison } from "./SavedRouteComparison";
import { Button } from "./ui";
import "./GuideEditDialog.css";

interface Draft {
  guide: Guide;
  structural: boolean;
  lostNotes: string[];
}

export default function GuideEditDialog({ source, progress, dataset, initialIndex, onClose }: {
  source: Guide; progress: GuideProgress; dataset: Dataset; initialIndex: number; onClose: () => void;
}) {
  const { saveEditedCopy, libraryEpoch, notify, navigate } = useApp();
  const [start] = useState(() => ({ source, progress, epoch: libraryEpoch }));
  const [draft, setDraft] = useState<Draft>(() => ({ guide: source, structural: false, lostNotes: [] }));
  const [prior, setPrior] = useState<Draft[]>([]);
  const [index, setIndex] = useState(initialIndex);
  const [blocks, setBlocks] = useState<StructuralBlock[]>();
  const [quest, setQuest] = useState<number>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [showComparison, setShowComparison] = useState(false);
  const lastTyped = useRef<string | null>(null);
  const working = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const step = draft.guide.steps[index];
  const block = blocks?.find(b => b.questId === quest);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  function remember() {
    setPrior(list => [...list, draft]);
    lastTyped.current = null;
  }
  function writeNote(value: string) {
    if (lastTyped.current !== step.id) {
      remember();
      lastTyped.current = step.id;
    }
    const steps = draft.guide.steps.slice();
    steps[index] = { ...step, personalNote: value || undefined };
    setDraft({ ...draft, guide: { ...draft.guide, steps } });
  }
  function undo() {
    const previous = prior.at(-1);
    if (!previous) return;
    setDraft(previous);
    setIndex(i => Math.min(i, previous.guide.steps.length - 1));
    setPrior(prior.slice(0, -1));
    lastTyped.current = null;
    setBlocks(undefined);
    setMessage("");
  }
  function effectiveProgress() {
    const p = start.progress;
    const done = new Set(p.completed);
    return p.currentStepId === start.source.steps.find(s => !done.has(s.id))?.id
      ? { ...p, currentStepId: draft.guide.steps.find(s => !done.has(s.id))?.id ?? null } : p;
  }
  async function run(work: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage("");
    try { await work(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not update the draft."); }
    finally { working.current = false; setBusy(false); }
  }
  function listQuests() {
    void run(async () => {
      const { prepareStructuralEdits } = await import("../core/routeEditing");
      const result = await prepareStructuralEdits(dataset, draft.guide, effectiveProgress());
      setBlocks(result.blocks);
      setQuest(result.blocks.find(b => b.questId === step?.questId)?.questId ??
        result.blocks.find(b => b.exclude)?.questId ?? result.blocks[0]?.questId);
      setMessage(result.issue ?? (result.blocks.length ? "" : "There are no independent quest blocks in this route."));
    });
  }
  function edit(operation: StructuralOperation) {
    if (!block) return;
    void run(async () => {
      const { editQuestBlock } = await import("../core/routeEditing");
      const result = await editQuestBlock(dataset, draft.guide, effectiveProgress(), block.questId, operation);
      if ("issue" in result) { setMessage(result.issue); return; }
      remember();
      setDraft({ guide: result.guide, structural: true, lostNotes: [...draft.lostNotes, ...result.lostNotes] });
      const next = result.guide.steps.findIndex(s => s.questId === block.questId);
      setIndex(next >= 0 ? next : Math.min(index, result.guide.steps.length - 1));
      setBlocks(undefined);
      setShowComparison(true);
    });
  }
  function save() {
    void run(async () => {
      const copy = await saveEditedCopy(start.source, draft.guide, start.epoch, start.progress, draft.structural);
      if (!copy) { setMessage("The copy could not be saved. Check the library notification before retrying."); return; }
      notify("Edited copy saved to My guides.", "success");
      onClose();
      navigate(`guide/${copy.id}`);
    });
  }
  return <dialog ref={dialog} className="guide-edit-dialog" aria-labelledby="guide-edit-title"
    onCancel={e => { e.preventDefault(); if (!working.current) onClose(); }}>
    <div className="guide-edit-header"><div><span className="eyebrow">{start.source.name}</span><h2 id="guide-edit-title">Edit a copy</h2></div>
      <Button size="sm" variant="ghost" disabled={busy || !prior.length} onClick={undo} icon={<Undo2 size={15} />}>Undo</Button></div>
    <div className="guide-edit-body">
      <label className="field">Step
        <select className="select" value={index} disabled={busy} onChange={e => { setIndex(Number(e.target.value)); lastTyped.current = null; }}>
          {draft.guide.steps.map((s, i) => <option key={s.id} value={i}>{i + 1}. {s.title}</option>)}
        </select>
      </label>
      {step && <><p className="muted small">{step.zoneName}{step.detail && " · " + step.detail}</p>
        <label className="field">My note<textarea maxLength={2000} rows={3} value={step.personalNote ?? ""} disabled={busy}
          onChange={e => writeNote(e.target.value)} /></label></>}
      <div className="guide-edit-tools">
        <Button size="sm" onClick={listQuests} disabled={busy}>Change quest order</Button>
        <Button size="sm" variant="ghost" aria-expanded={showComparison} onClick={() => setShowComparison(!showComparison)}>
          {showComparison ? "Hide comparison" : "Compare with original"}</Button>
      </div>
      {!!blocks?.length && <><label className="field">Quest block<select className="select" value={quest} disabled={busy}
        onChange={e => setQuest(Number(e.target.value))}>{blocks.map(b => <option key={b.questId} value={b.questId}>{b.name}</option>)}</select></label>
        <div className="guide-edit-tools">
          <Button size="sm" icon={<ArrowUp size={14} />} disabled={busy || !block?.earlier} onClick={() => edit("earlier")}>Move earlier</Button>
          <Button size="sm" icon={<ArrowDown size={14} />} disabled={busy || !block?.later} onClick={() => edit("later")}>Move later</Button>
          <Button size="sm" variant="ghost" disabled={busy || !block?.exclude} onClick={() => edit("exclude")}>Exclude quest</Button>
        </div>{block?.reason ? <p className="muted small">{block.reason}</p> : block && <p className="muted small">
          {!block.earlier && "There is no independent, unplayed quest immediately before this block. "}
          {!block.later && "There is no independent, unplayed quest immediately after this block."}
        </p>}</>}
      <p role="status" className="muted small">{busy ? "Working…" : message}</p>
      {!!draft.lostNotes.length && <p>Notes removed with changed stops: {draft.lostNotes.join(", ")}</p>}
      {showComparison && <SavedRouteComparison dataset={dataset} saved={start.source} candidate={draft.guide} />}
    </div>
    <div className="guide-edit-footer"><Button variant="ghost" onClick={onClose} disabled={busy}>Discard</Button>
      <Button variant="primary" onClick={save} disabled={busy || !prior.length}>Save edited copy</Button></div>
  </dialog>;
}
