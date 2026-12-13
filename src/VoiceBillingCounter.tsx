import type { FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Edit2,
  Languages,
  Mic,
  Pause,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { Engine, SpeechStatus } from './speech/SarvamSpeechAdapter';
import type { BillItem, BillRecord, LanguageMode } from './types/billing';
import type { VoiceSessionState } from './state/voiceMachine';
import { formatPaise } from './utils/money';
import { KiranaLogo } from './KiranaLogo';

const DEMO_CHIPS = [
  { label: '2kg akki 120', text: '2 kilo akki 120 rupees' },
  { label: '5 Parle-G 50', text: '5 packet Parle-G 50' },
  { label: '-1kg akki', text: 'remove 1 kilo akki' },
];

export interface VoiceBillingCounterProps {
  lang: LanguageMode;
  onToggleLang: () => void;
  onBackToLanding: () => void;
  onSwitchToDashboard: () => void;

  session: VoiceSessionState;
  speechStatus: SpeechStatus;
  engine: Engine | null;
  speechSupported: boolean;
  providerName: string;

  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onChip: (text: string) => void;
  onGenerateBill: () => void;

  items: BillItem[];
  totalPaise: number;
  formError: string | null;

  editingItemId: string | null;
  editPriceRs: string;
  editQty: string;
  onEditPriceChange: (val: string) => void;
  onEditQtyChange: (val: string) => void;
  onStartEdit: (item: BillItem) => void;
  onSaveEdit: (itemId: string) => void;
  onCancelEdit: () => void;
  onRemoveItem: (itemId: string) => void;

  confirmingSave: boolean;
  isSaving: boolean;
  onConfirmSave: () => void;
  onCancelConfirmSave: () => void;

  activeReceipt: BillRecord | null;
  onStartFreshAfterReceipt: () => void;

  manualName: string;
  manualPriceRs: string;
  manualQty: string;
  onManualNameChange: (val: string) => void;
  onManualPriceChange: (val: string) => void;
  onManualQtyChange: (val: string) => void;
  onManualSubmit: (e: FormEvent<HTMLFormElement>) => void;
}

export function VoiceBillingCounter(props: VoiceBillingCounterProps) {
  const { lang, speechStatus, session, items, totalPaise } = props;

  const isIdle = speechStatus === 'idle';
  const isPaused = speechStatus === 'paused';

  const statusText =
    speechStatus === 'listening'
      ? session.interimTranscript
        ? `Listening: "${session.interimTranscript}"`
        : lang === 'kn'
          ? 'ಕೇಳುತ್ತಿದೆ... ಮಾತನಾಡಿ • Listening...'
          : 'Listening... speak items now'
      : speechStatus === 'paused'
        ? lang === 'kn'
          ? 'ವಿರಾಮ • Paused — tap Resume or Stop'
          : 'Paused — tap Resume or Stop'
        : speechStatus === 'transcribing'
          ? 'Transcribing via Sarvam AI...'
          : speechStatus === 'fallback'
            ? session.interimTranscript
              ? `Fallback: "${session.interimTranscript}"`
              : 'Browser Fallback Listening...'
            : session.lastRawTranscript
              ? `Last: "${session.lastRawTranscript}"`
              : lang === 'kn'
                ? 'ಮೈಕ್ ಆಫ್ • Start Recording ಒತ್ತಿ'
                : 'Mic Off — tap Start Recording';

  return (
    <div className="kv-calm-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600&family=Noto+Sans+Kannada:wght@500;700&display=swap');

        .kv-calm-root {
          min-height: 100vh;
          width: 100%;
          background-color: #F3F4F6;
          color: #111318;
          font-family: "Inter", "Noto Sans Kannada", system-ui, sans-serif;
          display: flex;
          flex-direction: column;
          align-items: center;
          -webkit-font-smoothing: antialiased;
        }
        .kv-calm-shell {
          width: 100%;
          max-width: 480px;
          min-height: 100vh;
          background-color: #FFFFFF;
          display: flex;
          flex-direction: column;
          box-shadow: 0 0 0 1px #E5E7EB;
        }
        .kv-calm-header {
          padding: 16px 24px 12px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .kv-brand-btn {
          background: none;
          border: none;
          padding: 0;
          text-align: left;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .kv-brand-title {
          margin: 0;
          font-family: "Space Grotesk", "Inter", sans-serif;
          font-size: 19px;
          line-height: 22px;
          letter-spacing: -0.3px;
          font-weight: 800;
          color: #111318;
        }
        .kv-brand-sub {
          font-size: 12px;
          line-height: 16px;
          color: #4B5563;
          display: block;
        }
        .kv-pill-group {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .kv-pill-btn {
          padding: 6px 11px;
          border-radius: 9999px;
          border: none;
          background-color: #F3F4F6;
          color: #111318;
          font-size: 12px;
          line-height: 16px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          transition: background-color 120ms ease;
        }
        .kv-pill-btn:hover {
          background-color: #E5E7EB;
        }
        .kv-pill-active {
          background-color: #C1EC64;
          color: #111318;
          font-weight: 700;
        }
        .kv-pill-active:hover {
          background-color: #b5e352;
        }
        .kv-main {
          flex: 1;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 16px;
          padding: 4px 24px 24px;
        }
        .kv-stack {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .kv-voice-dock {
          background-color: #111318;
          color: #FFFFFF;
          border-radius: 16px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .kv-btn-primary {
          width: 100%;
          min-height: 48px;
          padding: 8px 16px;
          border-radius: 12px;
          border: none;
          background-color: #C1EC64;
          color: #111318;
          font-size: 14px;
          line-height: 18px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          cursor: pointer;
          transition: transform 100ms ease-out, opacity 120ms ease;
        }
        .kv-btn-primary:active {
          transform: scale(0.97);
        }
        .kv-btn-primary:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .kv-active-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .kv-btn-warn {
          min-height: 48px;
          border-radius: 12px;
          border: none;
          background-color: #F59E0B;
          color: #111318;
          font-size: 14px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          cursor: pointer;
        }
        .kv-btn-stop {
          min-height: 48px;
          border-radius: 12px;
          border: none;
          background-color: #DC2626;
          color: #FFFFFF;
          font-size: 14px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          cursor: pointer;
        }
        .kv-speech-strip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 9px 12px;
          border-radius: 8px;
          background-color: #1E222B;
        }
        .kv-speech-text {
          font-size: 13px;
          line-height: 18px;
          color: #F3F4F6;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .kv-engine-tag {
          font-family: "JetBrains Mono", monospace;
          font-size: 11px;
          line-height: 16px;
          letter-spacing: 0.3px;
          font-weight: 600;
          color: #C1EC64;
          flex-shrink: 0;
        }
        .kv-chip-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
        }
        .kv-chip {
          flex: 1;
          padding: 5px 6px;
          border-radius: 9999px;
          border: none;
          background-color: #1E222B;
          color: #9CA3AF;
          font-size: 12px;
          line-height: 16px;
          font-weight: 600;
          text-align: center;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          cursor: pointer;
          transition: color 120ms ease, background-color 120ms ease;
        }
        .kv-chip:hover {
          color: #C1EC64;
          background-color: #282D39;
        }
        .kv-alert-warn {
          padding: 10px 12px;
          border-radius: 10px;
          background-color: #FEF3C7;
          color: #78350F;
          font-size: 13px;
          display: flex;
          align-items: flex-start;
          gap: 8px;
        }
        .kv-alert-err {
          padding: 10px 12px;
          border-radius: 10px;
          background-color: #FEE2E2;
          color: #7F1D1D;
          font-size: 13px;
          font-weight: 500;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .kv-bill-card {
          background-color: #F3F4F6;
          border-radius: 16px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .kv-bill-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          padding-bottom: 12px;
          border-bottom: 1px solid #E5E7EB;
        }
        .kv-section-title {
          margin: 0;
          font-family: "Space Grotesk", "Inter", sans-serif;
          font-size: 16px;
          line-height: 22px;
          font-weight: 700;
          color: #111318;
        }
        .kv-count-pill {
          font-size: 12px;
          font-weight: 600;
          color: #4B5563;
          font-variant-numeric: tabular-nums;
          margin-left: 8px;
        }
        .kv-display-total {
          font-family: "Space Grotesk", "Inter", sans-serif;
          font-size: 28px;
          line-height: 32px;
          letter-spacing: -0.5px;
          font-weight: 800;
          color: #111318;
          font-variant-numeric: tabular-nums;
        }
        .kv-items-list {
          background-color: #FFFFFF;
          border-radius: 12px;
          overflow: hidden;
        }
        .kv-item-row {
          padding: 12px 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          border-bottom: 1px solid #E5E7EB;
        }
        .kv-item-row:last-child {
          border-bottom: none;
        }
        .kv-icon-btn {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          border: none;
          background: transparent;
          color: #4B5563;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }
        .kv-icon-btn:hover {
          background-color: #F3F4F6;
          color: #111318;
        }
        .kv-icon-btn-del:hover {
          background-color: #FEE2E2;
          color: #7F1D1D;
        }
        .kv-footer {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding-top: 12px;
          border-top: 1px solid #E5E7EB;
        }
        .kv-manual-form {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .kv-input {
          min-height: 40px;
          padding: 6px 10px;
          border-radius: 8px;
          border: 1px solid transparent;
          background-color: #F3F4F6;
          color: #111318;
          font-size: 13px;
          outline: none;
        }
        .kv-input:focus {
          border-color: #111318;
          background-color: #FFFFFF;
        }
        .kv-add-btn {
          flex-shrink: 0;
          min-height: 40px;
          padding: 6px 12px;
          border-radius: 8px;
          border: none;
          background-color: #111318;
          color: #FFFFFF;
          font-size: 12px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          cursor: pointer;
        }
        .kv-tabular {
          font-variant-numeric: tabular-nums;
        }
      `}</style>

      <div className="kv-calm-shell">
        {/* TOP BAR */}
        <header className="kv-calm-header">
          <button
            type="button"
            onClick={props.onBackToLanding}
            className="kv-brand-btn"
            title="Back to Launch Screen"
          >
            <KiranaLogo size={38} />
            <div>
              <h1 className="kv-brand-title">KIRANA VOICE</h1>
              <span className="kv-brand-sub">
                {lang === 'kn' ? 'ಕನ್ನಡ ಧ್ವನಿ ಬಿಲ್ಲಿಂಗ್' : 'Kannada Voice Billing'}
              </span>
            </div>
          </button>

          <div className="kv-pill-group">
            <button type="button" onClick={props.onToggleLang} className="kv-pill-btn">
              <Languages size={14} />
              <span>{lang === 'kn' ? 'ಕನ್ನಡ / EN' : 'EN / ಕನ್ನಡ'}</span>
            </button>
            <button
              type="button"
              onClick={props.onSwitchToDashboard}
              className="kv-pill-btn"
            >
              <span>{lang === 'kn' ? 'History' : 'History'}</span>
            </button>
          </div>
        </header>

        {/* MAIN COUNTER WORKSPACE */}
        <main className="kv-main">
          <div className="kv-stack">
            {/* 1. COMPACT STREAMLINED DARK VOICE DOCK */}
            <section aria-label="Voice Capture" className="kv-voice-dock">
              {isIdle ? (
                <button type="button" onClick={props.onStart} className="kv-btn-primary">
                  <Mic size={19} />
                  <span>{lang === 'kn' ? 'Start Recording • ಶುರುಮಾಡಿ' : 'Start Recording'}</span>
                </button>
              ) : (
                <div className="kv-active-grid">
                  {isPaused ? (
                    <button type="button" onClick={props.onResume} className="kv-btn-primary">
                      <Play size={18} />
                      <span>{lang === 'kn' ? 'Resume' : 'Resume'}</span>
                    </button>
                  ) : (
                    <button type="button" onClick={props.onPause} className="kv-btn-warn">
                      <Pause size={18} />
                      <span>{lang === 'kn' ? 'Pause' : 'Pause'}</span>
                    </button>
                  )}
                  <button type="button" onClick={props.onStop} className="kv-btn-stop">
                    <Square size={16} />
                    <span>{lang === 'kn' ? 'Stop' : 'Stop'}</span>
                  </button>
                </div>
              )}

              {/* Single-Line Live Speech Bar */}
              <div className="kv-speech-strip" aria-live="polite">
                <span className="kv-speech-text">{statusText}</span>
                <span className="kv-engine-tag">
                  {props.engine === 'Browser Fallback' ? 'Fallback' : 'Sarvam v4'}
                </span>
              </div>

              {/* Tiny Single-Row Quick-Test Pill Strip */}
              <div className="kv-chip-row">
                {DEMO_CHIPS.map((chip) => (
                  <button
                    key={chip.text}
                    type="button"
                    onClick={() => props.onChip(chip.text)}
                    className="kv-chip"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Clarification & Error Alerts */}
            {session.voiceState === 'CLARIFICATION' && session.clarification && (
              <div className="kv-alert-warn" role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <strong>{session.clarification.questionKn}</strong>
                  <div>{session.clarification.questionEn}</div>
                </div>
              </div>
            )}

            {(session.errorDetail || props.formError || !props.speechSupported) && (
              <div className="kv-alert-err" role="alert">
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>
                  {props.formError ??
                    session.errorDetail ??
                    'Browser speech unsupported — use manual entry below.'}
                </span>
              </div>
            )}

            {/* 2. AIRY RECEIPT CENTERPIECE (OR SAVED DIGITAL RECEIPT) */}
            {props.activeReceipt ? (
              <section className="kv-bill-card" style={{ padding: '24px', gap: '16px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    style={{
                      fontFamily: '"JetBrains Mono", monospace',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '4px 8px',
                      borderRadius: '6px',
                      backgroundColor: '#C1EC64',
                      color: '#111318',
                    }}
                    className="kv-tabular"
                  >
                    {props.activeReceipt.billNumber}
                  </span>
                  <span className="kv-display-total">
                    {formatPaise(props.activeReceipt.totalPaise)}
                  </span>
                </div>

                <div className="kv-items-list">
                  {props.activeReceipt.items.map((it) => (
                    <div key={it.id} className="kv-item-row" style={{ padding: '10px 14px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>
                        {it.productName} × {it.quantity}
                      </span>
                      <span style={{ fontSize: '13px', fontWeight: 700 }} className="kv-tabular">
                        {formatPaise(it.lineTotalPaise)}
                      </span>
                    </div>
                  ))}
                </div>

                <p style={{ margin: 0, fontSize: '13px', color: '#4B5563' }}>
                  {lang === 'kn'
                    ? 'ಡಿಜಿಟಲ್ ರಶೀದಿ ಇತಿಹಾಸದಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ.'
                    : 'Digital receipt saved to counter history.'}
                </p>

                <button
                  type="button"
                  onClick={props.onStartFreshAfterReceipt}
                  className="kv-btn-primary"
                >
                  <RotateCcw size={17} />
                  <span>{lang === 'kn' ? 'Start Next Bill • ಹೊಸ ಬಿಲ್' : 'Start Next Bill'}</span>
                </button>
              </section>
            ) : (
              <section aria-label="Current Bill" className="kv-bill-card">
                <header className="kv-bill-head">
                  <div>
                    <h2 className="kv-section-title" style={{ display: 'inline' }}>
                      {lang === 'kn' ? 'ಪ್ರಸ್ತುತ ಬಿಲ್' : 'Current Bill'}
                    </h2>
                    <span className="kv-count-pill">
                      {items.length} {items.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                  <span className="kv-display-total">{formatPaise(totalPaise)}</span>
                </header>

                {items.length === 0 ? (
                  <div
                    style={{
                      padding: '24px 12px',
                      textAlign: 'center',
                      fontSize: '13px',
                      color: '#4B5563',
                      backgroundColor: '#FFFFFF',
                      borderRadius: '12px',
                    }}
                  >
                    {lang === 'kn'
                      ? 'ಇನ್ನೂ ವಸ್ತುಗಳಿಲ್ಲ — Start Recording ಒತ್ತಿ ಮಾತನಾಡಿ ಅಥವಾ ಕೆಳಗೆ ಸೇರಿಸಿ.'
                      : 'No items yet — tap Start Recording or add manually below.'}
                  </div>
                ) : (
                  <div className="kv-items-list">
                    {items.map((item) => {
                      const isEditing = props.editingItemId === item.id;
                      return (
                        <div key={item.id} className="kv-item-row">
                          {isEditing ? (
                            <div
                              style={{
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                              }}
                            >
                              <span
                                style={{
                                  flex: 1,
                                  fontSize: '13px',
                                  fontWeight: 700,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.productName}
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={props.editPriceRs}
                                onChange={(e) => props.onEditPriceChange(e.target.value)}
                                aria-label="Edit price"
                                className="kv-input kv-tabular"
                                style={{ width: '72px', minHeight: '34px' }}
                              />
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={props.editQty}
                                onChange={(e) => props.onEditQtyChange(e.target.value)}
                                aria-label="Edit quantity"
                                className="kv-input kv-tabular"
                                style={{ width: '54px', minHeight: '34px', textAlign: 'center' }}
                              />
                              <button
                                type="button"
                                onClick={() => props.onSaveEdit(item.id)}
                                aria-label="Save item"
                                className="kv-icon-btn"
                                style={{ backgroundColor: '#C1EC64', color: '#111318' }}
                              >
                                <Check size={16} />
                              </button>
                              <button
                                type="button"
                                onClick={props.onCancelEdit}
                                aria-label="Cancel edit"
                                className="kv-icon-btn"
                              >
                                <X size={16} />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  minWidth: 0,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: '14px',
                                    lineHeight: '18px',
                                    fontWeight: 700,
                                    color: '#111318',
                                  }}
                                >
                                  {item.productName}
                                </span>
                                <span
                                  className="kv-tabular"
                                  style={{
                                    fontSize: '13px',
                                    lineHeight: '18px',
                                    color: '#4B5563',
                                  }}
                                >
                                  {formatPaise(item.unitPricePaise)} × {item.quantity}
                                </span>
                              </div>

                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  flexShrink: 0,
                                }}
                              >
                                <span
                                  className="kv-tabular"
                                  style={{
                                    fontFamily: '"Space Grotesk", "Inter", sans-serif',
                                    fontSize: '16px',
                                    fontWeight: 700,
                                    color: '#111318',
                                    marginRight: '4px',
                                  }}
                                >
                                  {formatPaise(item.lineTotalPaise)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => props.onStartEdit(item)}
                                  aria-label={`Edit ${item.productName}`}
                                  className="kv-icon-btn"
                                >
                                  <Edit2 size={15} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => props.onRemoveItem(item.id)}
                                  aria-label={`Delete ${item.productName}`}
                                  className="kv-icon-btn kv-icon-btn-del"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Confirm-Save Banner */}
                {items.length > 0 && props.confirmingSave && (
                  <div
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      backgroundColor: '#FFFFFF',
                      border: '1.5px solid #111318',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: 700 }}>
                      {lang === 'kn'
                        ? `ಒಟ್ಟು ${formatPaise(totalPaise)} — ಬಿಲ್ ಉಳಿಸಲು ಖಚಿತಪಡಿಸಿ.`
                        : `Confirm final total ${formatPaise(totalPaise)} to save receipt?`}
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        type="button"
                        disabled={props.isSaving}
                        onClick={props.onConfirmSave}
                        className="kv-btn-primary"
                        style={{ minHeight: '40px' }}
                      >
                        {props.isSaving ? 'Saving...' : 'Confirm & Save'}
                      </button>
                      <button
                        type="button"
                        disabled={props.isSaving}
                        onClick={props.onCancelConfirmSave}
                        className="kv-pill-btn"
                        style={{
                          minHeight: '40px',
                          borderRadius: '12px',
                          justifyContent: 'center',
                        }}
                      >
                        Keep Editing
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* 3. CLEAN BOTTOM BAR: MANUAL ADD + GENERATE BILL */}
          <footer className="kv-footer">
            <form onSubmit={props.onManualSubmit} className="kv-manual-form">
              <input
                type="text"
                placeholder={lang === 'kn' ? 'ವಸ್ತು (Item)' : 'Item'}
                value={props.manualName}
                onChange={(e) => props.onManualNameChange(e.target.value)}
                className="kv-input"
                style={{ flex: 1, minWidth: 0 }}
              />
              <input
                type="number"
                min="0"
                step="any"
                placeholder="₹"
                value={props.manualPriceRs}
                onChange={(e) => props.onManualPriceChange(e.target.value)}
                className="kv-input kv-tabular"
                style={{ width: '68px', flexShrink: 0 }}
              />
              <input
                type="number"
                min="1"
                step="1"
                value={props.manualQty}
                onChange={(e) => props.onManualQtyChange(e.target.value)}
                className="kv-input kv-tabular"
                style={{ width: '50px', flexShrink: 0, textAlign: 'center' }}
              />
              <button type="submit" className="kv-add-btn">
                <Plus size={14} />
                <span>Add</span>
              </button>
            </form>

            {items.length > 0 && !props.activeReceipt && (
              <button type="button" onClick={props.onGenerateBill} className="kv-btn-primary">
                <Receipt size={18} />
                <span>{lang === 'kn' ? 'Generate Bill • ಬಿಲ್ ಮಾಡಿ' : 'Generate Bill'}</span>
              </button>
            )}
          </footer>
        </main>
      </div>
    </div>
  );
}