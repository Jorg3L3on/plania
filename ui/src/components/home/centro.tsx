// PLA-I123-2 (canvas «Inicio», approved 2026-12-22): Inicio's one card. The greeting, the state of things in one line,
// and the two places he goes on to: Te toca and Brief, each with its count (the top bar's own numbers) and its sentence.
// At zero a row is dimmed and shows no number; while a count is unknown the row says nothing about it. Presentational:
// the page passes the counts in (test/inicio-lista.test.ts renders it). Styles: barra-inicio.css (in-).
import { Link } from "react-router";
import { Ico, type IcoName } from "@/components/noche-ico";
import { HOME_PAGE } from "@/lib/home-words";
import { words } from "@/lib/i18n";
import { fraseBrief, fraseTeToca } from "@/lib/inicio-lista";
import { SCREEN_PATHS } from "@/lib/pantalla";
import { cn } from "@/lib/utils";
import { Cifra } from "./cifra";

const Via = ({ to, icon, name, count, frase, via }: { to: string; icon: IcoName; name: string; count: number | null; frase: (n: number) => string; via: string }) => (
  <Link to={to} className={cn("in-via", count === 0 && "nada")} data-via={via}>
    <span className="in-via-i">
      <Ico name={icon} size={18} />
    </span>
    <span className="in-via-t">
      <b>{name}</b>
      {count === null ? null : <span>{frase(count)}</span>}
    </span>
    {/* The sentence already says the number. */}
    {count ? (
      <span className="in-via-n" aria-hidden data-n={count}>
        <Cifra value={count} />
      </span>
    ) : null}
    <Ico name="next" size={15} />
  </Link>
);

/** linea: null while it cannot be told yet. teToca and brief: null while unknown.
 * briefLineas: today's brief has something in it, though nothing waits. */
export function Centro({ linea, teToca, brief, briefLineas }: { linea: string | null; teToca: number | null; brief: number | null; briefLineas: boolean }) {
  const w = words(HOME_PAGE);
  return (
    <article className="in-centro" data-centro>
      <header className="in-cabeza">
        <p className="in-kicker">{w.kicker}</p>
        <h1>{w.greeting}</h1>
        {linea ? <p className="in-resumen" data-linea>{linea}</p> : null}
      </header>
      <div className="in-vias">
        <Via to={SCREEN_PATHS.teToca} icon="inbox" name={w.teToca} count={teToca} frase={fraseTeToca} via="te-toca" />
        <Via to="/brief" icon="sun" name={w.brief} count={brief} frase={(n) => fraseBrief(n, briefLineas)} via="brief" />
      </div>
    </article>
  );
}
