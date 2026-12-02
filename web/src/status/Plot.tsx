import { useState } from 'preact/hooks';
import { bytes } from '../format';
import { Segmented } from '../parts/Segmented';

/** Use over a span, oldest first (internal/usage): processor already a share of all cores, memory in bytes. */
export interface Span { at: string[]; cpu: number[]; mem: number[] }

/** "7.5%", "12%", "under 0.1%". */
export const share = (v: number) => (v >= 10 ? `${Math.round(v)}%` : v >= 0.1 || v === 0 ? `${v.toFixed(1)}%` : 'under 0.1%');

/** A filled line, left to right; nothing for fewer than 2 points. */
export function Line({ values, kind, w, h, top, label }: { values: number[]; kind: string; w: number; h: number; top?: number; label?: string }) {
  if (values.length < 2) return null;
  const max = top || Math.max(...values) * 1.15 || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 1 - (Math.min(v, max) / max) * (h - 2)).toFixed(1)}`).join(' ');
  return (
    <svg class={'machineline ' + kind} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
      <polygon class="area" points={`0,${h} ${pts} ${w},${h}`} />
      <polyline class="line" points={pts} vector-effect="non-scaling-stroke" />
    </svg>
  );
}

export const useSpan = () => useState('day');
export const Spans = ({ span, pick }: { span: string; pick: (s: string) => void }) => <Segmented label="How far back" value={span} options={[['day', '24 hours'], ['week', '7 days']]} pick={pick} />;

/** One line over a span with the most it was, or the sample under the pointer, said above it. */
export function Plot({ kind, h, title }: { kind: 'cpu' | 'memory'; h: Span | null; title?: string }) {
  const values = (kind === 'cpu' ? h?.cpu : h?.mem) || [];
  const text = (v: number) => (kind === 'cpu' ? share(v) : bytes(v));
  const [at, setAt] = useState<number | null>(null);
  const on = at !== null && at < values.length ? at : null;
  const move = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setAt(Math.max(0, Math.min(values.length - 1, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1)))));
  };
  const when = (t: string) => new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  if (values.length < 2) return <p class="muted">{title ? `${title}: nothing` : 'Nothing'} recorded yet.</p>;
  return (
    <>
      <p class="machinepeak">{title && <span>{title} </span>}<strong>{text(on === null ? Math.max(...values) : values[on])}</strong> <span class="muted">{on === null ? 'at most' : when(h!.at[on])}</span></p>
      <div class="machineplot" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        <Line values={values} kind={kind} w={420} h={80} label={`${title ? title + ': ' : ''}${text(values[values.length - 1])} last, ${text(Math.max(...values))} at most`} />
        {on !== null && <span class="machinehair" style={{ left: `${(on / (values.length - 1)) * 100}%` }} />}
      </div>
    </>
  );
}
