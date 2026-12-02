import { render } from 'preact';
import { useState } from 'preact/hooks';
import { Card, CardHead } from '../parts/Card';
import { Row, Rows } from '../parts/Row';

export interface Fact {
  label: string;
  value: string;
  /** Under the label, smaller. */
  sub?: string;
  /** Opens where it is changed. */
  open?: () => void;
  /** What opening does, for a screen reader; "change" when left out. */
  does?: string;
  /** A switch in place of the value; resolves to whether it was done. */
  toggle?: { on: boolean; set: (on: boolean) => Promise<boolean> };
}

function Toggle({ label, on, set }: { label: string } & NonNullable<Fact['toggle']>) {
  const [busy, setBusy] = useState(false);
  const change = async (el: HTMLInputElement) => {
    const want = el.checked;
    setBusy(true);
    if (!(await set(want))) el.checked = !want;
    setBusy(false);
  };
  return <input type="checkbox" class="switch" role="switch" aria-label={label} checked={on} disabled={busy} onChange={(e) => change(e.currentTarget)} />;
}
export interface FactSection { id: string; title: string; facts: Fact[] }

/** The web page's General: what this machine is and does, a section each; one with nothing to say isn't drawn. */
function MachineSettings({ name, sections }: { name: string; sections: FactSection[] }) {
  return (
    <div class="factboard">
      <h2 id="factName">{name}</h2>
      {sections.filter((s) => s.facts.length).map((s) => (
        <Card key={s.id} kind="gencard" id={s.id}>
          <CardHead title={s.title} />
          <Rows kind="genrows">{s.facts.map((f) => <Row key={f.label} title={f.label} sub={f.sub} end={f.toggle ? <Toggle label={`Watch ${f.label}`} {...f.toggle} /> : <span class="muted factvalue">{f.value}</span>} onOpen={f.open} openLabel={f.open && (f.does || 'change')} />)}</Rows>
        </Card>
      ))}
    </div>
  );
}

export const mountMachineSettings = (el: Element, props: { name: string; sections: FactSection[] } | null) => render(props && <MachineSettings {...props} />, el);

/** The machine's own name in the top row: opens Settings. Anywhere but Home it is Back. */
export function mountMachinePill(el: HTMLElement, name: string, open: () => void, back?: () => void) {
  el.hidden = !name;
  render(!name ? null : back ? <button type="button" class="machinepill" onClick={back}>‹ Back</button>
    : <button type="button" class="machinepill" aria-label={name === 'Settings' ? name : `${name}: Settings`} onClick={open}>{name}</button>, el);
}
