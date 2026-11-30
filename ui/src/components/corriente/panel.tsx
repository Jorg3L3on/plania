// PLA-I81 (PLA-IDEA40): a project's Panel, its entry. The project drawn as a circuit (circuito.tsx), the card of
// what is picked on the right, and the same Pedir bar at the foot as every other door. The list (Todo) is one door to
// the right and is not changed by this.
import { useRef, type ReactNode } from "react";
import type { OrgProject } from "@/lib/api";
import { words } from "@/lib/i18n";
import { PANEL } from "@/lib/panel-words";
import { Circuito, geoFor, useBox } from "./circuito";

export const Panel = ({ p, bottom }: { p: OrgProject; bottom?: ReactNode }) => {
  const w = words(PANEL);
  const boxRef = useRef<HTMLElement | null>(null);
  const box = useBox(boxRef);
  const geo = geoFor(box);
  const { inner } = geo;
  return (
    <div className="pn" data-panel={p.slug} aria-label={w.aria(p.title)}>
      <div className="pn-mid">
        <Circuito geo={geo} boxRef={boxRef} paused={p.paused}>
          <div className="pn-blk" style={{ left: inner.left + 22, top: geo.tu[1] - 22, padding: "2px 4px", gap: 0 }}>
            <b>{w.tu}</b>
            <span className="pn-mu">{w.tuLine}</span>
          </div>
          <div className="pn-blk" style={{ left: inner.left + 18, top: geo.at.hecho[1] - 60 }}>
            <span className="cor-label green">{w.done}</span>
          </div>
        </Circuito>
        <aside className="pn-side" aria-label={w.card} />
      </div>
      {bottom}
    </div>
  );
};
