import { ArrowLeftRight, X } from 'lucide-preact';
import type { App } from '../app';
import { AXES, type Axis } from '../geom/transform';
import { fmt } from './expr';

const AXIS_LABEL: Record<Axis, string> = { x: 'X', y: 'Y', z: 'Z' };

/** Section view controls: axis, where the plane is, which side is kept. */
export function SectionPanel({ app }: { app: App }) {
  const s = app.section.value;
  if (!s) return null;
  const [min, max] = app.sectionRange(s.axis);
  return (
    <section class="section-panel" aria-label="Section">
      <header>
        <strong>Section</strong>
        <button class="icon" aria-label="Close section" onClick={() => app.toggleSection()}>
          <X size={18} />
        </button>
      </header>
      <div class="row">
        {/* biome-ignore lint/a11y/useSemanticElements: a three-button switch, not a form fieldset */}
        <div class="segmented" role="group" aria-label="Cut across">
          {AXES.map((a) => (
            <button key={a} class={s.axis === a ? 'on' : ''} onClick={() => app.setSection({ axis: a })}>
              {AXIS_LABEL[a]}
            </button>
          ))}
        </div>
        <button class="chip" aria-label="Keep the other side" title="Keep the other side" onClick={() => app.setSection({ flip: !s.flip })}>
          <ArrowLeftRight size={16} />
        </button>
      </div>
      <div class="row">
        <input
          type="range"
          aria-label="Section position"
          min={Math.min(min, s.at)}
          max={Math.max(max, s.at)}
          step={0.5}
          value={s.at}
          onInput={(e) => app.setSection({ at: Number((e.currentTarget as HTMLInputElement).value) })}
        />
        <button
          class="chip at"
          aria-label={`Section at ${AXIS_LABEL[s.axis]} ${fmt(s.at)} mm`}
          onClick={() =>
            app.openKeypad({ title: `Section at ${AXIS_LABEL[s.axis]}`, value: s.at, unit: 'mm', onOk: (v) => app.setSection({ at: v }) })
          }
        >
          {AXIS_LABEL[s.axis]} {fmt(s.at)}
        </button>
      </div>
    </section>
  );
}
