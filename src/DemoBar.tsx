import type { Engine, SpeechStatus } from './speech/SarvamSpeechAdapter';

const LABELS: Record<SpeechStatus, string> = {
  idle: 'Mic off',
  listening: 'Listening...',
  transcribing: 'Transcribing via Sarvam AI...',
  fallback: 'Fallback Mode',
};
const CHIPS = ['2 kilo akki 120 rupees', '5 packet Parle-G 50', 'remove 1 kilo akki'];

export function DemoBar(props: {
  status: SpeechStatus;
  engine: Engine | null;
  onChip: (text: string) => void;
}) {
  return (
    <section className="card" aria-live="polite">
      <strong>{LABELS[props.status]}</strong>
      {props.engine && <small style={{ marginLeft: 8, opacity: 0.7 }}>● {props.engine}</small>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {CHIPS.map((chip) => (
          <button key={chip} type="button" className="btn-small-ghost" onClick={() => props.onChip(chip)}>
            {chip}
          </button>
        ))}
      </div>
    </section>
  );
}