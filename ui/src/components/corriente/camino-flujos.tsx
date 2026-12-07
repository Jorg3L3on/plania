// PLA-I78-7..10: Pruebas › Flujos in plain words. Outside Modo experto each workflow is a card: one sentence, the strip
// file → job → what the PR shows → required, chips in labelled rows, its health, and every step with what it checks
// and where that meaning came from (editable, kept in Plania, never in the repo). Workflows GitHub runs without a file
// (Dependabot Updates) get a read-only card. Inside Modo experto the editable recipe stays; its warnings can be
// accepted with a reason (owner only, 90 days, back sooner when the file changes).
// PLA-I91-4: the cards became four numbers and one row per workflow (Cifras, Filas); one row opens at a time.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { readWorkflow, warnings, type Step, type Warn, type Workflow } from "@/lib/camino-ci";
import { askOf, barsOf, ciNumbers, gapsOf, healthOf, isDynamic, isSetup, meaningOf, pinLinkOf, requiredWhere, riskFp, riskId, riskOf, sentenceOf, stepId, whenOf, type Health } from "@/lib/camino-flujos";
import { caminoKey } from "./camino-query";
import { pruebasWords } from "@/lib/camino-pruebas-words";
import { agoText, githubStale } from "@/lib/camino";
import type { AcceptedRisk, CaminoRead, StepMeaning } from "@/lib/camino-types";
import { LOCALE } from "@/lib/locale";
import { Btn } from "./parts";
import type { Cambios } from "./camino-store";

const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");
type Stage = (path: string, before: string, after: string | null, label: string) => void;

/** One staged config map (meanings, risks) or list (kept_flows): edits merge, and going back to the read drops it. */
function useConfigEntry<T>(r: CaminoRead, cambios: Cambios, key: "meanings" | "risks") {
  const orig = (r.config[key] ?? {}) as Record<string, T>;
  const staged = (cambios.staged(key) as { patch: Record<string, Record<string, T>> } | undefined)?.patch[key];
  const cur = staged ?? orig;
  const label = key === "meanings" ? pruebasWords().label.meanings : pruebasWords().label.risks;
  const set = (id: string, v: T | null) => {
    const next = { ...cur };
    if (v === null) delete next[id];
    else next[id] = v;
    if (JSON.stringify(next) === JSON.stringify(orig)) cambios.drop(key);
    else cambios.stage({ key, change: { kind: "config", label, patch: { [key]: next } }, dest: "plania", from: String(Object.keys(orig).length), to: String(Object.keys(next).length) });
  };
  return { cur, orig, set, staged: !!staged };
}
export function useKept(r: CaminoRead, cambios: Cambios) {
  const orig = r.config.kept_flows ?? [];
  const cur = (cambios.staged("kept_flows") as { patch: { kept_flows: string[] } } | undefined)?.patch.kept_flows ?? orig;
  const toggle = (path: string) => {
    const next = cur.includes(path) ? cur.filter((x) => x !== path) : [...cur, path];
    if (next.length === orig.length && next.every((x) => orig.includes(x))) cambios.drop("kept_flows");
    else cambios.stage({ key: "kept_flows", change: { kind: "config", label: pruebasWords().label.kept, patch: { kept_flows: next } }, dest: "plania", from: orig.join(", ") || "—", to: next.join(", ") || "—" });
  };
  return { has: (p: string) => cur.includes(p), toggle };
}

const fmtDay = (iso: string) => new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" }).format(new Date(iso));

/** PLA-I91-4: the four numbers on top of Pruebas. */
export const Cifras = ({ r }: { r: CaminoRead }) => {
  const w = pruebasWords().ficha.nums;
  const now = new Date();
  const n = ciNumbers(r, now);
  if (!n) return null;
  const ago = n.last ? (agoText(n.last.at, now) ?? "") : "";
  return (
    <div className="cpr-nums" data-cifras>
      <div className="cpr-num" data-cifra="flujos">
        <span className="cpr-num-l">{w.flows}</span>
        <b>{n.flows}</b>
      </div>
      <div className="cpr-num" data-cifra="exigidas">
        <span className="cpr-num-l">{w.required(n.branch)}</span>
        <b>{n.required}</b>
      </div>
      <div className="cpr-num" data-cifra="ultima" data-estado={!n.last ? "nunca" : n.last.ok === true ? "paso" : n.last.ok === false ? "fallo" : "en-curso"}>
        <span className="cpr-num-l">{w.last}</span>
        <b className={cls("cpr-num-s", n.last?.ok === true && "ok-t", n.last?.ok === false && "bad-t")}>{!n.last ? w.none : n.last.ok === true ? w.ok(ago) : n.last.ok === false ? w.bad(ago) : w.going(ago)}</b>
      </div>
      <div className="cpr-num" data-cifra="avisos">
        <span className="cpr-num-l">{w.warns}</span>
        <b className={n.warnings ? "warn-t" : ""}>{n.warnings}</b>
      </div>
    </div>
  );
};

/** PLA-I91-4: one row per workflow (name, when it runs, required, its last 20 runs, warnings); one row open at a time
 * with its facts, warnings and every step. Replaces the PLA-I78-8 cards; the plain words and the meanings stay. */
export const Filas = ({ r, cambios, stage, onDeps }: { r: CaminoRead; cambios: Cambios; stage: Stage; onDeps: () => void }) => {
  const w = pruebasWords().ficha;
  const [open, setOpen] = useState<string | null>(null);
  const g = r.discovery?.github.ok ? r.discovery.github : null;
  if (!g || (!g.workflow_files.length && !g.workflows.length)) return null;
  const dyn = g.workflows.filter((x) => isDynamic(x.path));
  const toggle = (path: string) => setOpen((o) => (o === path ? null : path));
  return (
    <section className="cpr" data-fichas={g.workflow_files.length + dyn.length} aria-label={w.title}>
      <h3 className="cam-cap">{w.title}</h3>
      <p className="cam-hint">{w.lead}</p>
      <div className="cpr-tbl">
        <div className="cpr-grid cpr-head" aria-hidden>
          <span>{w.cols.flow}</span>
          <span>{w.cols.when}</span>
          <span>{w.cols.req}</span>
          <span>{w.cols.runs}</span>
          <span>{w.cols.warns}</span>
          <span />
        </div>
        {g.workflow_files.map((f) => (
          <Fila key={f.path} r={r} cambios={cambios} path={f.path} text={f.text} stage={stage} open={open === f.path} onToggle={() => toggle(f.path)} />
        ))}
        {dyn.map((d) => (
          <FilaDyn key={d.id} r={r} name={d.name} path={d.path} open={open === d.path} onToggle={() => toggle(d.path)} onDeps={onDeps} />
        ))}
      </div>
    </section>
  );
};

const panelId = (path: string) => "cpr-" + path.replace(/[^a-z0-9]+/gi, "-");

const Bars = ({ r, path, last }: { r: CaminoRead; path: string; last: { conclusion: string | null; at: string } | null | undefined }) => {
  const w = pruebasWords().ficha;
  const bars = barsOf(r, path);
  if (!bars.length) return <span className="cam-hint">{w.noRuns}</span>;
  return (
    <>
      <span className="cpr-spark" aria-hidden>
        {bars.map((b, i) => (
          <i key={i} className={b} />
        ))}
      </span>
      {last && <span className="sr-only">{w.runsSr(last.conclusion === "success" ? true : last.conclusion === "failure" ? false : null, agoText(last.at, new Date()) ?? "")}</span>}
    </>
  );
};

const Fila = ({ r, cambios, path, text, stage, open, onToggle }: { r: CaminoRead; cambios: Cambios; path: string; text: string; stage: Stage; open: boolean; onToggle: () => void }) => {
  const pw = pruebasWords();
  const w = pw.ficha;
  const g = r.discovery?.github.ok ? r.discovery.github : null;
  const wf: Workflow = readWorkflow(path, text);
  const hl = healthOf(r, path, wf);
  const req = requiredWhere(r, wf.checkNames);
  const pub = r.config.branches.published;
  const reqAll = [...new Set([...Object.values(r.config.required_checks).flat(), ...(g?.rules.list.filter((x) => x.enforcement === "active").flatMap((x) => x.required_checks) ?? [])])];
  const lastCommit = g?.commits[0]?.date;
  const quietDays = lastCommit ? Math.floor((Date.now() - new Date(lastCommit).getTime()) / 86_400_000) : null;
  const warns = wf.error ? [] : warnings(wf, { required: reqAll, publicRepo: !!g && !g.repo.private, quietDays });
  const now = new Date();
  const live = warns.filter((x) => !riskOf(r, path, wf, x, now)?.live);
  const accepted = warns.length - live.length;
  const quiet = hl.unused || hl.kept;
  const meanings = useConfigEntry<StepMeaning>(r, cambios, "meanings");
  const readOnly = wf.permissions === "read" || wf.permissions === "none";
  const timed = wf.jobs.length > 0 && wf.jobs.every((j) => j.timeout);
  const id = panelId(path);
  return (
    <div className={cls("cpr-row", open && "open")} data-ficha={path}>
      <button type="button" className="cpr-grid cpr-btn" aria-expanded={open} aria-controls={id} onClick={onToggle} data-fila={path}>
        <span className="cpr-name">
          <b>
            {wf.name}
            {hl.unused && !hl.kept && <span className="cam-chip warn">{w.unusedChip}</span>}
          </b>
          <span className="cor-mono">{path}</span>
        </span>
        <span className="cpr-when">
          <span className="sr-only">{w.cols.when}: </span>
          {wf.error ? "—" : whenOf(wf)}
        </span>
        <span className={cls("cpr-req", req.includes(pub) ? "ok-t" : "cam-hint")} data-exigida={req.length ? req.join(",") : "ninguna"}>
          <span className="sr-only">{w.cols.req}: </span>
          {req.includes(pub) ? w.reqYes : req.length ? w.reqElse(req) : w.reqNo}
        </span>
        <span className="cpr-runs">
          <Bars r={r} path={path} last={hl.h?.last} />
        </span>
        <span className={cls("cpr-warn", live.length && !quiet ? "warn-t" : "cam-hint")} data-avisos={live.length}>
          <span className="sr-only">{w.cols.warns}: </span>
          {live.length}
        </span>
        <span className="cpr-arrow" aria-hidden>
          ›
        </span>
      </button>
      {open && (
        <div className="cpr-open" id={id}>
          {wf.error ? (
            <p className="cam-hint bad-t">{wf.error}</p>
          ) : (
            <>
              <p className="cpr-sentence" data-frase>
                {sentenceOf(wf)}
              </p>
              <div className="cpr-facts" data-tira>
                <span className={readOnly ? "" : "warn-t"} title={readOnly ? w.lock : undefined}>
                  {readOnly ? w.facts.read : w.facts.write}
                </span>
                <span className={wf.secrets.length && !quiet ? "bad-t" : ""}>{wf.secrets.length ? w.facts.secrets(wf.secrets.join(", ")) : w.facts.noSecrets}</span>
                <span className={timed ? "" : "warn-t"}>{w.facts.timeout(timed ? Math.max(...wf.jobs.map((j) => j.timeout ?? 0)) : null)}</span>
                {wf.cancels && <span>{w.facts.cancels}</span>}
                {wf.actions.length > 0 && <span className={wf.actions.every((a) => a.pinned) ? "" : "warn-t"}>{wf.actions.every((a) => a.pinned) ? w.facts.pinned : w.facts.tags}</span>}
              </div>
              <UnusedBox hl={hl} path={path} r={r} cambios={cambios} stage={stage} original={text} />
              {(live.length > 0 || accepted > 0) && (
                <div className="cpr-warns">
                  <span className="cpr-job-h">{w.warnsTitle}</span>
                  <ul>
                    {live.map((x) => (
                      <li key={x.id} className={quiet ? "cam-hint" : "warn-t"} data-aviso={x.id}>
                        {x.text}
                        <PinLink r={r} warn={x} />
                      </li>
                    ))}
                  </ul>
                  <span className="cam-hint">
                    {accepted > 0 ? w.accepted(accepted) + " · " : ""}
                    {w.warnsFix}
                  </span>
                </div>
              )}
              <AskMeanings r={r} path={path} wf={wf} />
              <div className="cpr-jobs">
                {wf.jobs.map((j) => {
                  const setup = j.steps.filter(isSetup);
                  const rest = j.steps.filter((s) => !isSetup(s));
                  return (
                    <div key={j.id} className="cpr-job" data-trabajo={j.id}>
                      <span className="cpr-job-h">
                        {j.name} · {w.steps(j.steps.length)}
                      </span>
                      {setup.length > 0 && (
                        <details className="cam-why">
                          <summary>{w.prepare(setup.length + (j.services?.length ?? 0))}</summary>
                          <ul className="cam-list">
                            {(j.services ?? []).map((sv) => (
                              <li key={sv} className="cor-mono cam-hint">
                                services: {sv}
                              </li>
                            ))}
                            {setup.map((s) => (
                              <li key={s.i} className="cor-mono cam-hint">
                                {s.uses ?? s.run}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      <ol className="cpr-steps" aria-label={w.meaningsLabel}>
                        {rest.map((s, k) => (
                          <Meaning key={s.i} r={r} path={path} job={j.id} s={s} n={k + 1} meanings={meanings} />
                        ))}
                      </ol>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

/** PLA-I89-5 (PLA-I78-13): under the unpinned-actions warning, while the dependency bot does not watch the actions, a
 * link straight to that switch in Actualizaciones (#ci-deps.actions opens Modo experto on it). */
export const PinLink = ({ r, warn }: { r: CaminoRead; warn: Warn }) => {
  const href = pinLinkOf(r, warn);
  if (!href) return null;
  const w = pruebasWords().ficha.pinLink;
  return (
    <span className="cam-hint" data-fijar-enlace>
      {" "}
      {w.text}{" "}
      <a
        className="cor-inline"
        href={href}
        // The same hash twice fires no hashchange: say it again so a second click still lands.
        onClick={() => window.location.hash === href && window.dispatchEvent(new HashChangeEvent("hashchange"))}
        data-control="vigilar-acciones"
      >
        {w.link}
      </a>
    </span>
  );
};

/** PLA-I89-5: steps nobody explained get one line and a button: an agent writes them once, kept in Plania. */
const AskMeanings = ({ r, path, wf }: { r: CaminoRead; path: string; wf: Workflow }) => {
  const w = pruebasWords().ficha.ask;
  const client = useQueryClient();
  const gaps = gapsOf(r, path, wf);
  const ask = useMutation({ mutationFn: () => api.caminoAskMeanings(r.slug, path, gaps), onSuccess: (read) => client.setQueryData(caminoKey(r.slug), read) });
  if (askOf(r, path, new Date()) === "asking")
    return (
      <p className="cam-hint" role="status" data-pedido-agente="escribiendo">
        {w.asking}
      </p>
    );
  if (!gaps.length) return null;
  const err = ask.error instanceof ApiError && ask.error.code === "CAMINO_NO_AGENT" ? w.noAgent : ask.error ? w.failed : null;
  return (
    <div className="cam-acts" data-pedido-agente={gaps.length}>
      <Btn kind="secondary" small disabled={ask.isPending} onClick={() => ask.mutate()} data-control="pedir-significados">
        {w.btn(gaps.length)}
      </Btn>
      <span className={err ? "cam-hint bad-t" : "cam-hint"} role={err ? "alert" : undefined}>
        {err ?? w.hint}
      </span>
    </div>
  );
};

const FilaDyn = ({ r, name, path, open, onToggle, onDeps }: { r: CaminoRead; name: string; path: string; open: boolean; onToggle: () => void; onDeps: () => void }) => {
  const w = pruebasWords().ficha;
  const g = r.discovery?.github.ok ? r.discovery.github : null;
  const id = panelId(path);
  const wid = g?.workflows.find((x) => x.path === path)?.id;
  const last = wid !== undefined ? g?.wf_health?.[String(wid)]?.last : null;
  const dependabot = /dependabot/i.test(path) || /dependabot/i.test(name);
  return (
    <div className={cls("cpr-row", open && "open")} data-flujo={path} data-flujo-dinamico>
      <button type="button" className="cpr-grid cpr-btn" aria-expanded={open} aria-controls={id} onClick={onToggle} data-fila={path}>
        <span className="cpr-name">
          <b>{name}</b>
          <span className="cor-mono">{path}</span>
        </span>
        <span className="cpr-when">
          <span className="sr-only">{w.cols.when}: </span>
          {w.dyn.when}
        </span>
        <span className="cpr-req cam-hint">
          <span className="sr-only">{w.cols.req}: </span>
          {w.reqNo}
        </span>
        <span className="cpr-runs">
          <Bars r={r} path={path} last={last} />
        </span>
        <span className="cpr-warn cam-hint">
          <span className="sr-only">{w.cols.warns}: </span>0
        </span>
        <span className="cpr-arrow" aria-hidden>
          ›
        </span>
      </button>
      {open && (
        <div className="cpr-open" id={id}>
          <p className="cpr-sentence">{dependabot ? w.dyn.text : w.dyn.other}</p>
          {dependabot && (
            <div className="cam-acts">
              <Btn kind="secondary" small onClick={onDeps} data-control="ver-actualizaciones">
                {w.dyn.see}
              </Btn>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const DynamicCard = ({ name, path, onDeps }: { name: string; path: string; onDeps: () => void }) => {
  const w = pruebasWords().ficha.dyn;
  const dependabot = /dependabot/i.test(path) || /dependabot/i.test(name);
  return (
    <div className="cam-wf" data-flujo={path} data-flujo-dinamico>
      <div className="cam-wf-h">
        <span className="cam-acts">
          <b>{name}</b>
          <span className="cam-chip dim">{w.badge}</span>
        </span>
      </div>
      <p className="cam-hint">{dependabot ? w.text : w.other}</p>
      {dependabot && (
        <div className="cam-acts">
          <Btn kind="quiet" small onClick={onDeps} data-control="ver-actualizaciones">
            {w.see}
          </Btn>
        </div>
      )}
    </div>
  );
};

export const HealthLine = ({ hl, path, r, cambios, stage, original }: { hl: Health; path: string; r: CaminoRead; cambios: Cambios; stage: Stage; original: string }) => {
  const w = pruebasWords().ficha.health;
  if (!hl.h) return null;
  const h = hl.h;
  // PLA-I91-4: no «N de M pasaron»: the bars say it.
  return (
    <div className="cam-health" data-salud={hl.unused ? (hl.kept ? "respaldo" : "sin-uso") : "en-uso"}>
      {h.last ? <span>{w.last(agoText(h.last.at, new Date()) ?? "", h.last.conclusion === "success" ? true : h.last.conclusion === "failure" ? false : null)}</span> : <span>{w.never}</span>}
      {h.recent.length > 0 && (
        <span className="cam-spark" aria-hidden>
          {h.recent
            .slice(0, 20)
            .reverse()
            .map((x, i) => (
              <i key={i} className={x.conclusion === "success" ? "ok" : x.conclusion === "failure" ? "bad" : ""} />
            ))}
        </span>
      )}
      <UnusedBox hl={hl} path={path} r={r} cambios={cambios} stage={stage} original={original} />
    </div>
  );
};

/** PLA-I78-9: a workflow that never passed: delete it, or keep it as a fallback (its warnings then stop counting). */
const UnusedBox = ({ hl, path, r, cambios, stage, original }: { hl: Health; path: string; r: CaminoRead; cambios: Cambios; stage: Stage; original: string }) => {
  const w = pruebasWords().ficha.health;
  const kept = useKept(r, cambios);
  if (!hl.unused) return null;
  const isKept = kept.has(path);
  return (
    <div className={cls("cam-box", isKept ? "info" : "warn")} style={{ flexBasis: "100%" }} data-sin-uso={isKept ? "respaldo" : "sin-uso"}>
      {isKept ? (
        <>
          {w.kept}{" "}
          <Btn kind="quiet" small onClick={() => kept.toggle(path)} data-control={`respaldo-${path}`}>
            {w.unkeep}
          </Btn>
        </>
      ) : (
        <>
          <b>{w.unused}.</b> {hl.missing.length ? w.missing(hl.missing) : ""} {w.quiet}
          <div className="cam-acts">
            {!githubStale(r) && (
              <Btn kind="secondary" small onClick={() => stage(path, original, null, pruebasWords().label.del(path))} data-control={`borrar-flujo-${path}`}>
                {w.del}
              </Btn>
            )}
            <Btn kind="quiet" small onClick={() => kept.toggle(path)} data-control={`respaldo-${path}`}>
              {w.keep}
            </Btn>
          </div>
        </>
      )}
    </div>
  );
};

// PLA-I91-4: one line per step: number, what it checks (or its command, muted, when nobody explained it yet), and
// «Explicar» where nobody explained it; «Cambiar» shows only on hover or focus. The command and where the meaning came from sit in the line's title.
const Meaning = ({ r, path, job, s, n, meanings }: { r: CaminoRead; path: string; job: string; s: Step; n: number; meanings: ReturnType<typeof useConfigEntry<StepMeaning>> }) => {
  const w = pruebasWords().ficha;
  const id = stepId(path, job, s);
  const staged = meanings.cur[id];
  const m = staged ? { text: staged.text, source: staged.by } : meaningOf(r, path, job, s);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text ?? "");
  const title = s.name ?? s.run ?? s.uses ?? "";
  const save = () => {
    meanings.set(id, draft.trim() ? { text: draft.trim(), by: "owner" } : null);
    setEditing(false);
  };
  return (
    <li className={cls("cpr-step", s.off && "off")} data-significado={m.source} title={title + " · " + w.src[m.source]}>
      <span className="cpr-step-n">{n}</span>
      {editing ? (
        <input className="cor-input" value={draft} maxLength={240} autoFocus aria-label={w.meaningLabel(title)} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      ) : m.text ? (
        <span className="cpr-step-t">{m.text}</span>
      ) : (
        <span className="cpr-step-t cor-mono cam-hint">{title}</span>
      )}
      {editing ? (
        <Btn kind="secondary" small onClick={save} data-control={`guardar-significado-${n}`}>
          {w.save}
        </Btn>
      ) : (
        <Btn kind="link" small className={m.text ? "cpr-step-edit" : undefined} onClick={() => (setDraft(m.text ?? ""), setEditing(true))} aria-label={`${m.text ? w.edit : w.write}: ${title}`} data-control={`significado-${job}-${s.i}`}>
          {m.text ? w.edit : w.write}
        </Btn>
      )}
    </li>
  );
};

/** PLA-I78-10: a warning's «Aceptar el riesgo…», its accepted line, or the line that says why it came back. */
export const RiskControl = ({ r, cambios, path, wf, warn }: { r: CaminoRead; cambios: Cambios; path: string; wf: Workflow; warn: Warn }) => {
  const w = pruebasWords().ficha.risk;
  const risks = useConfigEntry<AcceptedRisk>(r, cambios, "risks");
  const id = riskId(path, warn.id);
  const st = riskOf(r, path, wf, warn, new Date());
  const stagedNew = risks.staged && risks.cur[id] && !r.config.risks?.[id];
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<AcceptedRisk["reason"]>("github_actions");
  const [note, setNote] = useState("");
  if (stagedNew) {
    return (
      <span className="cam-find-s" data-riesgo="en-cambio">
        {w.staged}{" "}
        <Btn kind="quiet" small onClick={() => risks.set(id, null)}>
          {pruebasWords().cancel}
        </Btn>
      </span>
    );
  }
  if (st?.live) {
    return (
      <span className="cam-find-s" data-riesgo="aceptado">
        {w.line(w.reasons[st.risk.reason], fmtDay(st.risk.at), fmtDay(st.until), st.risk.note)}{" "}
        <Btn kind="quiet" small onClick={() => risks.set(id, null)} data-control={`quitar-riesgo-${warn.id}`}>
          {w.undo}
        </Btn>
      </span>
    );
  }
  return (
    <span className="cam-find-s" data-riesgo={st ? "volvio" : "abierto"}>
      {st && <span className="warn-t">{w.back(st.why === "expired" ? "expired" : "changed")} </span>}
      {!open ? (
        <Btn kind="quiet" small onClick={() => setOpen(true)} data-control={`aceptar-riesgo-${warn.id}`}>
          {w.accept}
        </Btn>
      ) : (
        <span className="cam-box info" role="group" aria-label={w.title} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 6 }}>
          <b>{w.title}</b>
          <select className="cor-input" value={reason} onChange={(e) => setReason(e.target.value as AcceptedRisk["reason"])} aria-label={w.title} data-campo={`motivo-${warn.id}`}>
            {(Object.keys(w.reasons) as AcceptedRisk["reason"][]).map((k) => (
              <option key={k} value={k}>
                {w.reasons[k]}
              </option>
            ))}
          </select>
          <input className="cor-input" value={note} maxLength={300} placeholder={w.note} aria-label={w.note} onChange={(e) => setNote(e.target.value)} />
          <Btn
            kind="primary"
            small
            disabled={reason === "other" && !note.trim()}
            onClick={() => {
              risks.set(id, { reason, note: note.trim(), fp: riskFp(wf, warn), at: new Date().toISOString(), by: "owner" });
              setOpen(false);
            }}
            data-control={`confirmar-riesgo-${warn.id}`}
          >
            {w.ok}
          </Btn>
          <Btn kind="quiet" small onClick={() => setOpen(false)}>
            {pruebasWords().cancel}
          </Btn>
        </span>
      )}
    </span>
  );
};
