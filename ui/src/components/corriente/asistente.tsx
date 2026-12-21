// PLA-I62-5: Asistente as a page (board A4), the building's side panel (ThreadPanel) redrawn. The thread, newest at
// the bottom: each answer of Asistente says what it understood and the work it made (a request or a paso, with its
// link); a message that waits on the owner is marked; its actions (Aceptar, Pedir ajuste, Responder) are the
// thread's own. One box to write. The data and calls are useThread's (GET /threads/:id, POST messages and actions).
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useThread } from "@/components/compania/use-thread";
import type { ThreadAction, ThreadMessage } from "@/lib/api";
import { seatName } from "@/lib/corriente";
import { actionStateText, messageEffect, visibleMessages, waitsOnOwner } from "@/lib/org";
import { plainWords } from "@/lib/plain-words";
import { Btn, Label, Live } from "./parts";
import { CnIcon, CnRh } from "./cn-icons";
import { CnState } from "./cn-states";
import { PARTS } from "@/lib/corriente-parts-words";
import { LOCALE } from "@/lib/locale";
import { words } from "@/lib/i18n";
import { ASISTENTE_WORDS } from "@/lib/asistente-words";

const needsText = (a: ThreadAction) => a === "cambios" || a === "responder";
const clockOf = (iso: string, timeZone?: string) => new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(iso)).toUpperCase();

const Message = ({ m, timeZone, busy, error, onAction, workTo, last }: { m: ThreadMessage; timeZone?: string; busy: { id: string; action: ThreadAction } | null; error: string | null; onAction: (m: ThreadMessage, a: ThreadAction, text?: string) => void; workTo: (kind: string, ref: string) => string | null; last: boolean }) => {
  const w = words(ASISTENTE_WORDS);
  const [open, setOpen] = useState<ThreadAction | null>(null);
  const [text, setText] = useState("");
  const [full, setFull] = useState(false);
  const mine = m.author.role === "owner" || m.author.agent === "owner";
  const waiting = !mine && waitsOnOwner(m);
  const here = busy?.id === m.id;
  const long = m.body.length > 320;
  const work = m.links.filter((l) => l.kind === "ticket" || l.kind === "idea");
  const effect = messageEffect(m);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!open || text.trim().length < 2) return;
    onAction(m, open, text.trim());
    setText("");
    setOpen(null);
  };
  return (
    <li className={`cor-msg ${mine ? "mine" : ""} ${waiting ? "you" : ""}`} data-message={m.id} data-waiting={waiting || undefined}>
      <div className="cor-msg-head">
        <b>{mine ? w.you : seatName(m.author.role)}</b>
        {waiting && last ? <span className="cor-state amber">{w.unreadAsks}</span> : <time className="cor-cap">{clockOf(m.at, timeZone)}</time>}
      </div>
      <p className={`cor-msg-body ${long && !full ? "cor-clamp4" : ""}`}>{mine ? m.body : plainWords(m.body)}</p>
      {long && (
        <Btn kind="link" onClick={() => setFull((x) => !x)}>
          {full ? w.seeLess : w.seeAll}
        </Btn>
      )}
      {work.map((l) => {
        const to = workTo(l.kind, l.ref);
        return (
          <div key={`${l.kind}-${l.ref}`} className="cor-msg-work" data-work={l.ref}>
            <span className="cor-label">{w.madeWork}</span>
            <span className="cor-ellipsis">
              <span className="cor-key">{l.ref}</span> {l.title}
            </span>
            {to && (
              <Link className="cor-btn link" to={to}>
                {l.kind === "idea" ? w.seeRequest : w.seeStep}
              </Link>
            )}
          </div>
        );
      })}
      {m.action_state ? (
        <p className="cor-state ok" data-action-state={m.action_state.action}>
          {actionStateText(m.action_state)}
        </p>
      ) : (
        m.actions.length > 0 && (
          <>
            <div className="cor-acts" data-actions={m.actions.join(" ")}>
              {m.actions.map((a) => (
                <Btn key={a} kind={a === "aceptar" || a === "fusionar" ? "primary" : "secondary"} disabled={here} aria-expanded={needsText(a) ? open === a : undefined} onClick={() => (needsText(a) ? setOpen(open === a ? null : a) : onAction(m, a))} data-action={a}>
                  {here && busy?.action === a ? "…" : w.actions[a]}
                </Btn>
              ))}
            </div>
            {effect && <p className="cor-cap">{effect}</p>}
            {open && (
              <form className="cor-ajuste-row" onSubmit={submit}>
                <input className="cor-input" value={text} maxLength={4000} aria-label={open === "responder" ? w.yourAnswer : w.whatToChange} placeholder={open === "responder" ? w.yourAnswer : w.whatToChangeHint} onChange={(e) => setText(e.target.value)} autoFocus />
                <Btn kind="secondary" type="submit" disabled={text.trim().length < 2}>
                  {w.send}
                </Btn>
              </form>
            )}
          </>
        )
      )}
      {error && (
        <p className="cor-state bad" role="alert">
          {error}
        </p>
      )}
    </li>
  );
};

/** The side column: what the Asistente is for, and the way to Pedir when the project is known. */
const AsistenteSide = ({ pedirTo }: { pedirTo: string }) => {
  const w = words(ASISTENTE_WORDS);
  return (
    <aside className="cor-tetoca-side cn-asist-side">
      <section aria-label={w.whatFor}>
        <Label as="h2">{w.whatFor}</Label>
        <ul className="cor-brief">
          <li>
            <span>
              <b>{w.work}</b> {w.workHint}
            </span>
          </li>
          <li>
            <span>
              <b>{w.brief}</b> {w.briefHint}
            </span>
          </li>
          <li>
            <span>
              <b>{w.links}</b> {w.linksHint}
            </span>
          </li>
        </ul>
      </section>
      <section aria-label={w.knowProject}>
        <Label as="h2">{w.knowProject}</Label>
        <p className="cor-text cn-side-note">
          {w.askHint}
        </p>
        <Link className="cor-btn secondary" to={pedirTo} data-control="abrir-pedir">
          {w.openAsk}
        </Link>
      </section>
    </aside>
  );
};

/** AsistenteLeyendo: while the company is still read, the view keeps its head, side and composer around two skeleton bubbles. */
export const AsistenteLeyendo = ({ pedirTo }: { pedirTo: string }) => {
  const w = words(ASISTENTE_WORDS);
  return (
    <div className="cor-asist" data-asistente data-asist-loading>
      <section className="cor-asist-main" aria-label={w.conversation}>
        <div className="cor-asist-head">
          <h1 className="cor-h2">
            <Live /> Asistente
          </h1>
        </div>
        <ol className="cor-msgs" aria-busy tabIndex={0} aria-label={w.messages}>
          <li className="cn-asist-load" role="status" aria-label={w.messages}>
            <span className="cn-skel" style={{ width: 520, height: 120, borderRadius: 18 }} />
            <span className="cn-skel mine" style={{ width: 400, height: 80, borderRadius: 18 }} />
          </li>
        </ol>
        <form className="cor-composer" onSubmit={(e) => e.preventDefault()} aria-disabled>
          <label className="cor-label" htmlFor="asist-texto">
            {w.yourMessage}
          </label>
          <textarea id="asist-texto" className="cor-pedir-area" rows={2} placeholder={w.placeholder} disabled />
          <div className="cor-composer-foot">
            <span className="cor-cap" data-send="idle">{w.linkHint}</span>
            <span className="cor-cap cn-kbd" aria-hidden>
              ⌘ ↵
            </span>
            <Btn kind="primary" type="submit" disabled data-control="enviar-asistente">
              {w.send}
            </Btn>
          </div>
        </form>
      </section>
      <AsistenteSide pedirTo={pedirTo} />
    </div>
  );
};

export const Asistente = ({ threadId, unread, waiting, timeZone, workTo, pedirTo, invalidate }: { threadId: string; unread: number; waiting: boolean; timeZone?: string; workTo: (kind: string, ref: string) => string | null; pedirTo: string; invalidate: string[][] }) => {
  const w = words(ASISTENTE_WORDS);
  const p = words(PARTS);
  const t = useThread(threadId, { who: "Asistente", invalidate });
  const [text, setText] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const { messages, hidden } = visibleMessages(t.thread?.messages ?? [], t.shown);
  useEffect(() => {
    list.current?.scrollTo?.({ top: list.current.scrollHeight });
  }, [messages.length]);
  useEffect(() => {
    if (t.send.kind === "done") setText("");
  }, [t.send]);
  const lastTheirs = [...messages].reverse().find((m) => m.author.role !== "owner" && m.author.agent !== "owner")?.id;
  return (
    <div className="cor-asist" data-asistente>
      <section className="cor-asist-main" aria-label={w.conversation}>
        <div className="cor-asist-head">
          <h1 className="cor-h2">
            <Live /> Asistente
          </h1>
          {(unread > 0 || waiting) && (
            <span className="cor-label amber" data-unread={unread}>
              <CnRh /> {unread > 0 ? w.unread(unread) : w.waits}
              {unread > 0 && waiting ? w.alsoWaits : ""}
            </span>
          )}
        </div>
        {t.error && !t.thread ? (
          // AsistenteError: the red state in the middle of the thread, Reintentar as a ghost (the composer stays).
          <div className="cn-asist-state" role="alert" data-error={w.theConversation}>
            <CnState
              tone="red"
              icon="warn"
              title={`${p.readError(w.theConversation).split(". ")[0]}.`}
              text={p.readError(w.theConversation).split(". ").slice(1).join(". ") || undefined}
              actions={
                <Btn kind="secondary" onClick={t.onRetry}>
                  <CnIcon name="refresh" size={15} />
                  {p.retry}
                </Btn>
              }
            />
          </div>
        ) : !t.loading && messages.length === 0 && hidden === 0 ? (
          // AsistenteVacio: nothing written yet; the sentence splits at its colon into the title and the line.
          <div className="cn-asist-state" data-asist-empty>
            <CnState icon="chat" title={`${w.empty.split(". ")[0]}.`} text={w.empty.split(". ").slice(1).join(". ")} />
          </div>
        ) : (
          <ol className="cor-msgs" ref={list} aria-busy={t.loading || undefined} tabIndex={0} aria-label={w.messages}>
            {hidden > 0 && (
              <li>
                <Btn kind="link" onClick={t.onMore}>
                  {w.earlier(hidden)}
                </Btn>
              </li>
            )}
            {t.loading && (
              <li className="cn-asist-load" role="status" aria-label={w.messages}>
                <span className="cn-skel" style={{ width: 520, height: 120, borderRadius: 18 }} />
                <span className="cn-skel mine" style={{ width: 400, height: 80, borderRadius: 18 }} />
              </li>
            )}
            {messages.map((m) => (
              <Message key={m.id} m={m} timeZone={timeZone} busy={t.busy} error={t.actionError?.id === m.id ? t.actionError.message : null} onAction={t.onAction} workTo={workTo} last={m.id === lastTheirs} />
            ))}
          </ol>
        )}
        <form
          className="cor-composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim().length < 1 || t.send.kind === "busy") return;
            t.onSend(text.trim());
          }}
        >
          <label className="cor-label" htmlFor="asist-texto">
            {w.yourMessage}
          </label>
          <textarea
            id="asist-texto"
            className="cor-pedir-area"
            rows={2}
            value={text}
            maxLength={4000}
            placeholder={w.placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                if (text.trim()) t.onSend(text.trim());
              }
            }}
            data-asist-text
          />
          <div className="cor-composer-foot">
            <span className="cor-cap" role="status" aria-live="polite" data-send={t.send.kind}>
              {t.send.kind === "done" ? `✓ ${t.send.text}` : t.send.kind === "error" ? <span className="cor-state bad">{t.send.message}</span> : w.linkHint}
            </span>
            <span className="cor-cap cn-kbd" aria-hidden>
              ⌘ ↵
            </span>
            <Btn kind="primary" type="submit" disabled={!text.trim() || t.send.kind === "busy"} data-control="enviar-asistente">
              {t.send.kind === "busy" ? w.sending : w.send}
            </Btn>
          </div>
        </form>
      </section>
      <AsistenteSide pedirTo={pedirTo} />
    </div>
  );
};
