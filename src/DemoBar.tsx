import type { Engine, SpeechStatus } from './speech/SarvamSpeechAdapter';

const LABELS: Record<SpeechStatus, string> = {
  idle: 'Mic off',
  listening: 'Listening...',
  paused: 'Paused',
  transcribing: 'Transcribing via Sarvam AI...',
  fallback: 'Fallback Mode',
};

const CHIPS = ['2 kilo akki 120 rupees', '5 packet Parle-G 50', 'remove 1 kilo akki'];

export function DemoBar(props: {
  status: SpeechStatus;
  engine: Engine | null;
  onChip: (text: string) => void;
  onStart?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onStop?: () => void;
}) {
  const isIdle = props.status === 'idle';
  const isPaused = props.status === 'paused';
  const isActive =
    props.status === 'listening' ||
    props.status === 'transcribing' ||
    props.status === 'fallback';

  return (
    <section className="card" aria-live="polite">
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div>
          <strong>{LABELS[props.status]}</strong>
          {props.engine && <small style={{ marginLeft: 8, opacity: 0.7 }}>● {props.engine}</small>}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {isIdle && props.onStart && (
            <button type="button" className="btn-small-ghost" onClick={props.onStart}>
              ▶ Start
            </button>
          )}
          {isActive && props.onPause && (
            <button type="button" className="btn-small-ghost" onClick={props.onPause}>
              ⏸ Pause
            </button>
          )}
          {isPaused && props.onResume && (
            <button type="button" className="btn-small-ghost" onClick={props.onResume}>
              ▶ Resume
            </button>
          )}
          {!isIdle && props.onStop && (
            <button type="button" className="btn-small-ghost" onClick={props.onStop}>
              ⏹ Stop
            </button>
          )}
        </div>
      </div>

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