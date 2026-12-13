import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileText,
  Languages,
  Mic,
  MicOff,
  Package,
  Pause,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Store,
  Trash2,
  Users,
} from 'lucide-react';
import {
  clearDraftSession,
  listCompletedBills,
  loadDraftSession,
  saveCompletedBill,
  saveDraftSession,
} from './db/kiranaDb';
import {
  buildBillItem,
  normalizeProductKey,
  parseUtteranceBatch,
  type ParsedCorrection,
} from './parser/kiranaParser';
import { SarvamSpeechAdapter, type Engine, type SpeechStatus } from './speech/SarvamSpeechAdapter';
import { DemoBar } from './DemoBar';
import { INITIAL_VOICE_SESSION, voiceReducer } from './state/voiceMachine';
import type { BillItem, BillRecord, ClarificationPrompt, LanguageMode } from './types/billing';
import { calculateLineTotalPaise, formatPaise, rupeesToPaise } from './utils/money';

type ActiveView = 'landing' | 'billing' | 'dashboard';

interface PendingClarificationItem {
  productName: string;
  normalizedKey: string;
  unitPricePaise: number | null;
  quantity: number | null;
  rawTranscript: string;
}

function makeBillNumber(count: number): string {
  return `KV-${String(count + 1).padStart(3, '0')}`;
}

function applyCorrectionToItems(
  prev: BillItem[],
  targetIndex: number,
  parsed: ParsedCorrection,
  rawTranscript: string
): BillItem[] {
  return prev
    .map((it, idx) => {
      if (idx !== targetIndex) return it;
      if (parsed.kind === 'REMOVE_ITEM') {
        return null;
      }
      if (parsed.kind === 'SET_QUANTITY') {
        const nextQty = parsed.value ?? it.quantity;
        if (nextQty <= 0) return null;
        return {
          ...it,
          quantity: nextQty,
          lineTotalPaise: calculateLineTotalPaise(it.unitPricePaise, nextQty),
          rawTranscript: `${it.rawTranscript} -> ${rawTranscript}`,
          updatedAt: Date.now(),
        };
      }
      if (parsed.kind === 'ADD_QUANTITY') {
        const nextQty = it.quantity + (parsed.value ?? 0);
        if (nextQty <= 0) return null;
        return {
          ...it,
          quantity: nextQty,
          lineTotalPaise: calculateLineTotalPaise(it.unitPricePaise, nextQty),
          rawTranscript: `${it.rawTranscript} -> ${rawTranscript}`,
          updatedAt: Date.now(),
        };
      }
      const nextPrice = parsed.pricePaise ?? it.unitPricePaise;
      return {
        ...it,
        unitPricePaise: nextPrice,
        lineTotalPaise: calculateLineTotalPaise(nextPrice, it.quantity),
        rawTranscript: `${it.rawTranscript} -> ${rawTranscript}`,
        updatedAt: Date.now(),
      };
    })
    .filter((it): it is BillItem => it !== null);
}

export function App() {
  const [lang, setLang] = useState<LanguageMode>('kn');
  const [activeView, setActiveView] = useState<ActiveView>('landing');
  const [session, dispatch] = useReducer(voiceReducer, INITIAL_VOICE_SESSION);

  const [items, setItemsState] = useState<BillItem[]>([]);
  const [pendingItem, setPendingItemState] = useState<PendingClarificationItem | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<BillRecord | null>(null);
  const [confirmingSave, setConfirmingSave] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [manualName, setManualName] = useState('');
  const [manualPriceRs, setManualPriceRs] = useState('');
  const [manualQty, setManualQty] = useState('1');
  const [formError, setFormError] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editPriceRs, setEditPriceRs] = useState('');
  const [editQty, setEditQty] = useState('1');

  const adapter = useMemo(() => new SarvamSpeechAdapter(), []);
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>('idle');
  const [engine, setEngine] = useState<Engine | null>(null);
  useEffect(() => {
    adapter.onStatus = (status, used) => {
      setSpeechStatus(status);
      if (used) setEngine(used);
    };
  }, [adapter]);

  const [savedBills, setSavedBills] = useState<BillRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedHistoryBill, setSelectedHistoryBill] = useState<BillRecord | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Synchronous refs so rapid back-to-back voice utterances never read stale state
  const itemsRef = useRef<BillItem[]>(items);
  const setItems = useCallback((updater: BillItem[] | ((prev: BillItem[]) => BillItem[])) => {
    const next = typeof updater === 'function' ? updater(itemsRef.current) : updater;
    itemsRef.current = next;
    setItemsState(next);
  }, []);

  const pendingItemRef = useRef<PendingClarificationItem | null>(pendingItem);
  const setPendingItem = useCallback((next: PendingClarificationItem | null) => {
    pendingItemRef.current = next;
    setPendingItemState(next);
  }, []);

  const clarificationRef = useRef<ClarificationPrompt | null>(session.clarification);
  useEffect(() => {
    clarificationRef.current = session.clarification;
  }, [session.clarification]);

  const langRef = useRef<LanguageMode>(lang);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const refreshBills = useCallback(async () => {
    const bills = await listCompletedBills();
    setSavedBills(bills);
  }, []);

  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      try {
        const [draft, bills] = await Promise.all([loadDraftSession(), listCompletedBills()]);
        if (!mounted) return;
        setSavedBills(bills);
        if (draft && draft.items.length > 0) {
          setItems(draft.items);
          setLang(draft.language);
          setActiveView('billing');
          dispatch({ type: 'MOVE_TO_REVIEW' });
        }
      } catch (err) {
        console.error('Failed to hydrate IndexedDB:', err);
      } finally {
        if (mounted) setHydrated(true);
      }
    };
    void hydrate();
    return () => {
      mounted = false;
    };
  }, [setItems]);

  useEffect(() => {
    if (!hydrated) return;
    const syncDraft = async () => {
      try {
        if (items.length === 0) {
          await clearDraftSession();
        } else {
          await saveDraftSession({
            id: 'current',
            items,
            language: lang,
            lastTranscript: session.lastRawTranscript,
            updatedAt: Date.now(),
          });
        }
      } catch (err) {
        console.error('Failed to sync draft session:', err);
      }
    };
    void syncDraft();
  }, [items, lang, session.lastRawTranscript, hydrated]);

  const totalPaise = useMemo(
    () => items.reduce((sum, item) => sum + item.lineTotalPaise, 0),
    [items]
  );

  const { todaySalesPaise, todayBillsCount } = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const cutoff = startOfDay.getTime();
    const todayBills = savedBills.filter((b) => (b.completedAt ?? b.createdAt) >= cutoff);
    return {
      todayBillsCount: todayBills.length,
      todaySalesPaise: todayBills.reduce((sum, b) => sum + b.totalPaise, 0),
    };
  }, [savedBills]);

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedBills;
    return savedBills.filter(
      (b) =>
        b.billNumber.toLowerCase().includes(q) ||
        b.items.some((it) => it.productName.toLowerCase().includes(q))
    );
  }, [savedBills, searchQuery]);

  const triggerBillReviewAnnouncement = useCallback(
    (currentItems: BillItem[], currentLang: LanguageMode) => {
      const sumPaise = currentItems.reduce((acc, it) => acc + it.lineTotalPaise, 0);
      const formatted = formatPaise(sumPaise);
      setConfirmingSave(true);
      clarificationRef.current = null;
      dispatch({ type: 'MOVE_TO_REVIEW' });
      const msg =
        currentLang === 'kn'
          ? `ಒಟ್ಟು ಮೊತ್ತ ${formatted}. ಬಿಲ್ ಖಚಿತಪಡಿಸಲು ಒತ್ತಿ.`
          : `Total amount is ${formatted}. Confirm to save bill.`;
      adapter.speak(msg, currentLang);
    },
    [adapter]
  );

  const askClarificationForDraft = useCallback(
    (draft: PendingClarificationItem) => {
      const field = draft.unitPricePaise === null ? 'price' : 'quantity';
      setPendingItem(draft);

      const prompt: ClarificationPrompt =
        field === 'price'
          ? {
              field: 'price',
              questionKn: `${draft.productName} ಬೆಲೆ ಎಷ್ಟು?`,
              questionEn: `What is the price of ${draft.productName}?`,
              rawContext: draft.rawTranscript,
            }
          : {
              field: 'quantity',
              questionKn: `${draft.productName} ಎಷ್ಟು ಬೇಕು?`,
              questionEn: `How many ${draft.productName} items?`,
              rawContext: draft.rawTranscript,
            };

      clarificationRef.current = prompt;
      adapter.speak(
        langRef.current === 'kn' ? prompt.questionKn : prompt.questionEn,
        langRef.current
      );
      dispatch({
        type: 'REQUIRE_CLARIFICATION',
        prompt,
        rawTranscript: draft.rawTranscript,
      });
    },
    [adapter, setPendingItem]
  );

  const handleFinalTranscript = useCallback(
    (rawTranscript: string) => {
      dispatch({ type: 'PROCESS_TRANSCRIPT', rawTranscript });
      setFormError(null);

      const batch = parseUtteranceBatch(rawTranscript, clarificationRef.current);
      let workingItems = [...itemsRef.current];
      let itemsMutated = false;

      for (const parsed of batch) {
        if (parsed.kind === 'UNCLEAR') {
          setFormError('Tap to edit or repeat: "' + parsed.rawTranscript + '"');
          setManualName(parsed.rawTranscript);
          continue;
        }

        if (parsed.kind === 'GENERATE_BILL') {
          if (itemsMutated) {
            setItems(workingItems);
          }
          adapter.stop();
          triggerBillReviewAnnouncement(workingItems, langRef.current);
          return;
        }

        if (parsed.kind === 'CLARIFICATION_REPLY') {
          if (parsed.validationError || pendingItemRef.current === null) {
            setFormError(parsed.validationError ?? 'Please provide a valid value.');
            return;
          }
          const draft = pendingItemRef.current;
          const finalPrice = parsed.pricePaise ?? draft.unitPricePaise;
          const finalQty = parsed.quantity ?? draft.quantity;
          const combinedTranscript = `${draft.rawTranscript} | ${parsed.rawTranscript}`;

          if (finalPrice === null || finalQty === null || finalQty <= 0) {
            askClarificationForDraft({
              productName: draft.productName,
              normalizedKey: draft.normalizedKey,
              unitPricePaise: finalPrice,
              quantity: finalQty,
              rawTranscript: combinedTranscript,
            });
            return;
          }

          const newItem = buildBillItem({
            id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            productName: draft.productName,
            normalizedKey: draft.normalizedKey,
            unitPricePaise: finalPrice,
            quantity: finalQty,
            rawTranscript: combinedTranscript,
          });

          setItems([...workingItems, newItem]);
          setPendingItem(null);
          clarificationRef.current = null;
          dispatch({ type: 'RESUME_LISTENING_AFTER_CLARIFICATION' });
          return;
        }

        if (
          parsed.kind === 'SET_QUANTITY' ||
          parsed.kind === 'ADD_QUANTITY' ||
          parsed.kind === 'SET_PRICE' ||
          parsed.kind === 'REMOVE_ITEM'
        ) {
          if (parsed.validationError) {
            setFormError(parsed.validationError);
            continue;
          }

          const targetIndex = workingItems.findIndex(
            (it) => it.normalizedKey === parsed.targetKey
          );

          if (targetIndex === -1) {
            setFormError(
              langRef.current === 'kn'
                ? `"${parsed.targetKey}" ಪಟ್ಟಿಯಲ್ಲಿ ಕಂಡುಬಂದಿಲ್ಲ.`
                : `Item "${parsed.targetKey}" not found in current bill.`
            );
            continue;
          }

          workingItems = applyCorrectionToItems(
            workingItems,
            targetIndex,
            parsed,
            parsed.rawTranscript
          );
          itemsMutated = true;
          continue;
        }

        if (parsed.kind !== 'ADD_ITEM') {
          continue;
        }

        if (parsed.validationError) {
          setFormError(parsed.validationError);
          continue;
        }

        if (parsed.unitPricePaise === null || parsed.quantity === null || parsed.quantity <= 0) {
          if (itemsMutated) {
            setItems(workingItems);
          }

          askClarificationForDraft({
            productName: parsed.productName,
            normalizedKey: parsed.normalizedKey,
            unitPricePaise: parsed.unitPricePaise,
            quantity: parsed.quantity,
            rawTranscript: parsed.rawTranscript,
          });
          return;
        }

        const added = buildBillItem({
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          productName: parsed.productName,
          normalizedKey: parsed.normalizedKey,
          unitPricePaise: parsed.unitPricePaise,
          quantity: parsed.quantity,
          rawTranscript: parsed.rawTranscript,
        });

        workingItems = [...workingItems, added];
        itemsMutated = true;
      }

      if (itemsMutated) {
        setItems(workingItems);
      }
      dispatch({ type: 'BEGIN_LISTENING' });
    },
    [adapter, askClarificationForDraft, setItems, setPendingItem, triggerBillReviewAnnouncement]
  );

  // Opens billing screen in Mic-Off state so recording never starts unexpectedly on entry
  const enterBillingScreen = useCallback(() => {
    setActiveView('billing');
    setActiveReceipt(null);
    setConfirmingSave(false);
    setFormError(null);
    setPendingItem(null);
    clarificationRef.current = null;
    dispatch({ type: 'CLEAR_ERROR_TO_READY' });
  }, [setPendingItem]);

  const startVoiceBilling = useCallback(() => {
    setActiveView('billing');
    setActiveReceipt(null);
    setConfirmingSave(false);
    setFormError(null);
    setPendingItem(null);
    clarificationRef.current = null;

    dispatch({ type: 'START_SESSION' });

    adapter.startContinuous(lang, {
      onStart: () => {
        dispatch({ type: 'BEGIN_LISTENING' });
      },
      onInterim: (transcript) => {
        dispatch({ type: 'INTERIM_SPEECH', transcript });
      },
      onFinal: (transcript) => {
        handleFinalTranscript(transcript);
      },
      onError: (message, isPermissionDenied) => {
        dispatch({
          type: 'SET_ERROR',
          errorDetail: isPermissionDenied
            ? `${message} Manual entry below works anytime.`
            : message,
        });
      },
      onEnd: () => {
        // Accepted items remain intact in state and IndexedDB
      },
    });
  }, [adapter, handleFinalTranscript, lang, setPendingItem]);

  const pauseVoiceBilling = useCallback(() => {
    adapter.pause();
    dispatch({ type: itemsRef.current.length > 0 ? 'MOVE_TO_REVIEW' : 'CLEAR_ERROR_TO_READY' });
  }, [adapter]);

  const resumeVoiceBilling = useCallback(() => {
    adapter.resume();
    dispatch({ type: 'BEGIN_LISTENING' });
  }, [adapter]);

  const stopVoiceBilling = useCallback(() => {
    adapter.finish(() => {
      if (pendingItemRef.current) return;
      dispatch({ type: itemsRef.current.length > 0 ? 'MOVE_TO_REVIEW' : 'CLEAR_ERROR_TO_READY' });
    });
  }, [adapter]);

  const runDemo = (text: string) => {
    adapter.stop(true);
    setEngine(null);
    setPendingItem(null);
    clarificationRef.current = null;
    setConfirmingSave(false);
    setActiveReceipt(null);
    dispatch({ type: 'START_SESSION' });
    handleFinalTranscript(text);
    if (!pendingItemRef.current && itemsRef.current.length > 0) dispatch({ type: 'MOVE_TO_REVIEW' });
  };

  useEffect(() => {
    return () => {
      adapter.stop(true);
    };
  }, [adapter]);

  const handleManualAddItem = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = manualName.trim();
    const paise = rupeesToPaise(manualPriceRs);
    const qty = Number(manualQty);

    if (!cleanName) {
      setFormError(lang === 'kn' ? 'ವಸ್ತುವಿನ ಹೆಸರು ನಮೂದಿಸಿ.' : 'Please enter a product name.');
      return;
    }
    if (paise === null || paise < 0) {
      setFormError(
        lang === 'kn' ? 'ಸರಿಯಾದ ಬೆಲೆ ನಮೂದಿಸಿ (ಋಣಾತ್ಮಕ ಬೆಲೆ ಬೇಡ).' : 'Enter a valid non-negative price.'
      );
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      setFormError(
        lang === 'kn' ? 'ಸಂಖ್ಯೆ ಕನಿಷ್ಠ 1 ಇರಬೇಕು.' : 'Quantity must be a whole number of 1 or more.'
      );
      return;
    }

    const newItem = buildBillItem({
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productName: cleanName,
      normalizedKey: normalizeProductKey(cleanName),
      unitPricePaise: paise,
      quantity: qty,
      rawTranscript: `Manual: ${cleanName} x${qty} @ ₹${manualPriceRs}`,
    });

    setItems((prev) => [...prev, newItem]);
    setManualName('');
    setManualPriceRs('');
    setManualQty('1');
  };

  const startEditingItem = (item: BillItem) => {
    setEditingItemId(item.id);
    setEditPriceRs((item.unitPricePaise / 100).toFixed(item.unitPricePaise % 100 === 0 ? 0 : 2));
    setEditQty(String(item.quantity));
    setFormError(null);
  };

  const saveEditedItem = (itemId: string) => {
    const nextPaise = rupeesToPaise(editPriceRs);
    const nextQty = Number(editQty);
    if (nextPaise === null || nextPaise < 0 || !Number.isInteger(nextQty) || nextQty <= 0) {
      setFormError(
        lang === 'kn'
          ? 'ತಪ್ಪಾದ ಬೆಲೆ ಅಥವಾ ಸಂಖ್ಯೆ. 0ಕ್ಕಿಂತ ಹೆಚ್ಚಿನ ಸಂಖ್ಯೆ ಬಳಸಿ.'
          : 'Invalid price or quantity. Quantity must be >= 1.'
      );
      return;
    }

    setItems((prev) =>
      prev.map((it) =>
        it.id === itemId
          ? {
              ...it,
              unitPricePaise: nextPaise,
              quantity: nextQty,
              lineTotalPaise: calculateLineTotalPaise(nextPaise, nextQty),
              updatedAt: Date.now(),
            }
          : it
      )
    );
    setEditingItemId(null);
  };

  const removeItem = (itemId: string) => {
    setItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  const handleConfirmAndSaveBill = async () => {
    if (itemsRef.current.length === 0 || isSaving) return;
    setIsSaving(true);
    setFormError(null);
    adapter.stop();

    const now = Date.now();
    const completed: BillRecord = {
      id: `bill-${now}-${Math.random().toString(36).slice(2, 6)}`,
      billNumber: makeBillNumber(savedBills.length),
      items: [...itemsRef.current],
      totalPaise,
      status: 'COMPLETED',
      language: lang,
      createdAt: now,
      completedAt: now,
    };

    try {
      await saveCompletedBill(completed);
      await clearDraftSession();
      await refreshBills();

      setActiveReceipt(completed);
      setConfirmingSave(false);
      setItems([]);
      setPendingItem(null);
      clarificationRef.current = null;
      dispatch({ type: 'COMPLETE_BILL' });
    } catch (err) {
      console.error('Failed to save bill:', err);
      setFormError(
        lang === 'kn'
          ? 'ಬಿಲ್ ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
          : 'Could not save bill to local storage. Please try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartFreshAfterReceipt = () => {
    setActiveReceipt(null);
    dispatch({ type: 'CLEAR_ERROR_TO_READY' });
  };

  const speechSupported = adapter.isSupported();

  // ================= VIEW 1: LANDING SCREEN =================
  if (activeView === 'landing') {
    return (
      <div className="app-viewport">
        <main className="app-shell landing-shell">
          <div className="landing-pattern" aria-hidden="true" />

          <header className="landing-header">
            <span className="ready-pill" role="status">
              <span className="pulse-dot" aria-hidden="true" />
              <span className="kn-text">ಬೆಂಗಳೂರು ಕಿರಾಣಿ • VOICE READY</span>
            </span>

            <button
              type="button"
              className="chip-btn"
              onClick={() => setLang((prev) => (prev === 'kn' ? 'en' : 'kn'))}
              aria-label="Toggle language"
            >
              <Languages size={15} />
              <span>{lang === 'kn' ? 'ಕನ್ನಡ / EN' : 'EN / ಕನ್ನಡ'}</span>
            </button>
          </header>

          <section className="landing-center" aria-label="Kirana Voice Launch">
            <button
              type="button"
              className="logo-orbit-btn"
              onClick={enterBillingScreen}
              aria-label="Enter Kirana Voice Billing"
            >
              <span className="orbit-ring-outer" aria-hidden="true" />
              <span className="orbit-ring-inner" aria-hidden="true" />
              <div className="logo-medallion">
                <Store size={34} strokeWidth={2.2} />
                <span className="logo-rupee-tag">₹ VOICE</span>
              </div>
            </button>

            <div>
              <h1 className="landing-title">KIRANA VOICE</h1>
              <p className="landing-subtitle-kn">ಕನ್ನಡ ಧ್ವನಿ ಬಿಲ್ಲಿಂಗ್ ಸಹಾಯಕ</p>
            </div>

            <p className="landing-desc">
              {lang === 'kn'
                ? 'ಕೌಂಟರ್‌ನಲ್ಲಿ ವಸ್ತುಗಳು, ಬೆಲೆ ಮತ್ತು ಸಂಖ್ಯೆ ಮಾತನಾಡಿ. ಸೆಕೆಂಡುಗಳಲ್ಲಿ ಡಿಜಿಟಲ್ ಖಾತಾ ಬಿಲ್ ಪಡೆಯಿರಿ.'
                : 'Speak items, prices & quantities at your counter. Instant Khata bills in seconds.'}
            </p>
          </section>

          <footer className="landing-footer">
            <button type="button" className="btn-primary full-width" onClick={enterBillingScreen}>
              <Mic size={18} />
              <span>{lang === 'kn' ? 'ಬಿಲ್ಲಿಂಗ್ ತೆರೆಯಿರಿ / Open Billing' : 'Open Voice Billing'}</span>
              <ArrowRight size={17} />
            </button>

            <button
              type="button"
              className="landing-secondary-link"
              onClick={() => setActiveView('dashboard')}
            >
              <Receipt size={16} />
              <span>
                {lang === 'kn'
                  ? `ಇಂದಿನ ಬಿಲ್‌ಗಳು (${savedBills.length}) & ಡ್ಯಾಶ್‌ಬೋರ್ಡ್`
                  : `Saved Bills (${savedBills.length}) & Dashboard`}
              </span>
            </button>
          </footer>
        </main>
      </div>
    );
  }

  // ================= VIEWS 2 & 3: BILLING & DASHBOARD =================
  const badgeVariantClass =
    session.voiceState === 'LISTENING'
      ? 'is-listening'
      : session.voiceState === 'CLARIFICATION'
        ? 'is-clarification'
        : session.voiceState === 'ERROR'
          ? 'is-error'
          : '';

  const isMicIdle = speechStatus === 'idle';
  const isMicPaused = speechStatus === 'paused';

  return (
    <div className="app-viewport">
      <div className="app-shell">
        <div className="ledger-backdrop" aria-hidden="true" />

        {/* Sticky App Shell */}
        <div className="sticky-shell">
          <header className="top-bar">
            <button
              type="button"
              className="brand-btn"
              onClick={() => {
                adapter.stop(true);
                setActiveView('landing');
              }}
              title="Back to Launch Screen"
            >
              <h1 className="brand-title">KIRANA VOICE</h1>
              <p className="brand-sub">
                {lang === 'kn'
                  ? 'ಕನ್ನಡ ಧ್ವನಿ ಬಿಲ್ಲಿಂಗ್ • ಬೆಂಗಳೂರು ಕಿರಾಣಿ'
                  : 'Multilingual Voice Billing • Bengaluru Kirana'}
              </p>
            </button>

            <button
              type="button"
              className="chip-btn"
              onClick={() => setLang((prev) => (prev === 'kn' ? 'en' : 'kn'))}
              aria-label="Toggle language"
            >
              <Languages size={15} />
              <span>{lang === 'kn' ? 'ಕನ್ನಡ / EN' : 'EN / ಕನ್ನಡ'}</span>
            </button>
          </header>

          <nav className="nav-tabs" aria-label="Kirana Voice views">
            <button
              type="button"
              className={`nav-tab ${activeView === 'billing' ? 'active' : ''}`}
              onClick={() => setActiveView('billing')}
            >
              <Mic size={17} />
              <span>{lang === 'kn' ? 'ಬಿಲ್ಲಿಂಗ್ (Billing)' : 'Billing'}</span>
            </button>
            <button
              type="button"
              className={`nav-tab ${activeView === 'dashboard' ? 'active' : ''}`}
              onClick={() => {
                adapter.stop(true);
                setActiveView('dashboard');
              }}
            >
              <Receipt size={17} />
              <span>{lang === 'kn' ? 'ಇತಿಹಾಸ & ಡ್ಯಾಶ್‌ಬೋರ್ಡ್' : 'Dashboard & Bills'}</span>
            </button>
          </nav>
        </div>

        {activeView === 'billing' ? (
          <main className="main-content">
            {/* Connection & State Strip */}
            <section className="status-strip" aria-live="polite">
              <div className={`state-badge ${badgeVariantClass}`}>
                <span className={`dot state-${session.voiceState.toLowerCase()}`} />
                <span>{session.voiceState}</span>
              </div>

              <div className="provider-meta">
                <span>{adapter.providerName}</span>
                {!speechSupported && (
                  <span className="warn-text">
                    {lang === 'kn'
                      ? 'ಬ್ರೌಸರ್ ಧ್ವನಿ ಬೆಂಬಲವಿಲ್ಲ — ಕೈಯಿಂದ ಬಿಲ್ ಮಾಡಿ'
                      : 'Browser speech unsupported — use manual billing'}
                  </span>
                )}
              </div>
            </section>

            <DemoBar
              status={speechStatus}
              engine={engine}
              onChip={runDemo}
              onStart={startVoiceBilling}
              onPause={pauseVoiceBilling}
              onResume={resumeVoiceBilling}
              onStop={stopVoiceBilling}
            />

            {/* Hero Voice Command Card */}
            <section className="card voice-card">
              <p className="status-headline">
                {lang === 'kn' ? session.statusMessageKn : session.statusMessageEn}
              </p>
              <p className="status-secondary">
                {lang === 'kn' ? session.statusMessageEn : session.statusMessageKn}
              </p>

              <div className="voice-buttons">
                {isMicIdle ? (
                  <button type="button" className="btn-primary" onClick={startVoiceBilling}>
                    <Mic size={18} />
                    <span>{lang === 'kn' ? 'ರೆಕಾರ್ಡಿಂಗ್ ಶುರು / Start Mic' : 'Start Recording'}</span>
                  </button>
                ) : isMicPaused ? (
                  <>
                    <button type="button" className="btn-primary" onClick={resumeVoiceBilling}>
                      <Play size={18} />
                      <span>{lang === 'kn' ? 'ಮುಂದುವರಿಸಿ / Resume' : 'Resume Mic'}</span>
                    </button>
                    <button type="button" className="btn-danger" onClick={stopVoiceBilling}>
                      <MicOff size={18} />
                      <span>{lang === 'kn' ? 'ನಿಲ್ಲಿಸಿ / Stop' : 'Stop'}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn-secondary" onClick={pauseVoiceBilling}>
                      <Pause size={18} />
                      <span>{lang === 'kn' ? 'ವಿರಾಮ / Pause' : 'Pause'}</span>
                    </button>
                    <button type="button" className="btn-danger" onClick={stopVoiceBilling}>
                      <MicOff size={18} />
                      <span>{lang === 'kn' ? 'ನಿಲ್ಲಿಸಿ / Stop' : 'Stop'}</span>
                    </button>
                  </>
                )}

                {items.length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => triggerBillReviewAnnouncement(items, lang)}
                  >
                    <FileText size={17} />
                    <span>{lang === 'kn' ? 'ಬಿಲ್ ಜನರೇಟ್ ಮಾಡು' : 'Bill Generate Maadu'}</span>
                  </button>
                )}
              </div>

              {session.voiceState === 'CLARIFICATION' && session.clarification && (
                <div className="clarification-box" role="alert">
                  <AlertTriangle size={18} />
                  <div>
                    <strong className="kn-text">{session.clarification.questionKn}</strong>
                    <div>{session.clarification.questionEn}</div>
                  </div>
                </div>
              )}

              <div className="transcript-box">
                <div className="transcript-row">
                  <span className="label">
                    {lang === 'kn' ? 'ನೇರ ಮಾತು (Live):' : 'Live Speech:'}
                  </span>
                  <span>{session.interimTranscript || '—'}</span>
                </div>
                <div className="transcript-row">
                  <span className="label">
                    {lang === 'kn' ? 'ಮೂಲ ಪಠ್ಯ (Raw):' : 'Last Raw:'}
                  </span>
                  <span>{session.lastRawTranscript || '—'}</span>
                </div>
              </div>

              {session.errorDetail && (
                <div className="error-banner" role="alert">
                  <AlertTriangle size={17} />
                  <span>{session.errorDetail}</span>
                </div>
              )}
              {formError && (
                <div className="error-banner" role="alert">
                  <AlertTriangle size={17} />
                  <span>{formError}</span>
                </div>
              )}
            </section>

            {/* Perforated Digital Receipt Preview */}
            {activeReceipt && (
              <div className="receipt-wrapper">
                <div className="receipt-edge-top" aria-hidden="true" />
                <section className="card receipt-card">
                  <div className="receipt-header">
                    <CheckCircle2 size={20} />
                    <div>
                      <h2>
                        {lang === 'kn' ? 'ಡಿಜಿಟಲ್ ರಶೀದಿ' : 'Digital Receipt'} •{' '}
                        <span className="mono-num">{activeReceipt.billNumber}</span>
                      </h2>
                      <small>
                        {new Date(activeReceipt.completedAt ?? activeReceipt.createdAt).toLocaleString()}
                      </small>
                    </div>
                  </div>

                  <ul className="receipt-list">
                    {activeReceipt.items.map((it) => (
                      <li key={it.id} className="receipt-line">
                        <span>
                          {it.productName} × <span className="mono-num">{it.quantity}</span> (
                          <span className="mono-num">{formatPaise(it.unitPricePaise)}</span>)
                        </span>
                        <strong className="mono-num">{formatPaise(it.lineTotalPaise)}</strong>
                      </li>
                    ))}
                  </ul>

                  <div className="total-row">
                    <span>{lang === 'kn' ? 'ಒಟ್ಟು ಮೊತ್ತ' : 'Grand Total'}</span>
                    <strong>{formatPaise(activeReceipt.totalPaise)}</strong>
                  </div>

                  <button
                    type="button"
                    className="btn-primary full-width"
                    onClick={handleStartFreshAfterReceipt}
                  >
                    <RotateCcw size={17} />
                    <span>{lang === 'kn' ? 'ಮುಂದಿನ ಹೊಸ ಬಿಲ್' : 'Start Next Bill'}</span>
                  </button>
                </section>
                <div className="receipt-edge-bottom" aria-hidden="true" />
              </div>
            )}

            {/* Current Bill Items Ledger */}
            <section className="card">
              <div className="section-head">
                <h2>
                  {lang === 'kn' ? 'ಪ್ರಸ್ತುತ ಬಿಲ್ ಪಟ್ಟಿ' : 'Current Bill Items'} (
                  <span className="mono-num">{items.length}</span>)
                </h2>
                <strong className="grand-total">{formatPaise(totalPaise)}</strong>
              </div>

              {items.length === 0 ? (
                <p className="muted-empty">
                  {lang === 'kn'
                    ? 'ಇನ್ನೂ ಯಾವುದೇ ವಸ್ತು ಸೇರಿಸಿಲ್ಲ. ಧ್ವನಿ ಮೂಲಕ ಅಥವಾ ಕೆಳಗಿನ ಫಾರ್ಮ್ ಬಳಸಿ ಸೇರಿಸಿ.'
                    : 'No items yet. Speak items continuously or add manually below.'}
                </p>
              ) : (
                <div className="item-list">
                  {items.map((item) => {
                    const isEditing = editingItemId === item.id;
                    return (
                      <div key={item.id} className="bill-item-row">
                        {isEditing ? (
                          <div className="edit-grid">
                            <input
                              type="text"
                              value={item.productName}
                              disabled
                              aria-label="Product name"
                            />
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={editPriceRs}
                              onChange={(e) => setEditPriceRs(e.target.value)}
                              placeholder="Price ₹"
                              aria-label="Unit price in rupees"
                            />
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={editQty}
                              onChange={(e) => setEditQty(e.target.value)}
                              placeholder="Qty"
                              aria-label="Quantity"
                            />
                            <div className="row-actions">
                              <button
                                type="button"
                                className="btn-small-primary"
                                onClick={() => saveEditedItem(item.id)}
                              >
                                {lang === 'kn' ? 'ಉಳಿಸಿ' : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="btn-small-ghost"
                                onClick={() => setEditingItemId(null)}
                              >
                                {lang === 'kn' ? 'ರದ್ದು' : 'Cancel'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="item-main">
                              <div className="item-title">{item.productName}</div>
                              <div className="item-meta">
                                {formatPaise(item.unitPricePaise)} × {item.quantity}
                              </div>
                              <div className="item-raw">“{item.rawTranscript}”</div>
                            </div>
                            <div className="item-right">
                              <strong className="line-total">
                                {formatPaise(item.lineTotalPaise)}
                              </strong>
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="btn-small-ghost"
                                  onClick={() => startEditingItem(item)}
                                >
                                  {lang === 'kn' ? 'ತಿದ್ದು' : 'Edit'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon-danger"
                                  onClick={() => removeItem(item.id)}
                                  aria-label={`Remove ${item.productName}`}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {items.length > 0 && confirmingSave && (
                <div className="confirm-box">
                  <p>
                    {lang === 'kn'
                      ? `ಒಟ್ಟು ಮೊತ್ತ ${formatPaise(totalPaise)} — ಬಿಲ್ ಉಳಿಸಲು ಖಚಿತಪಡಿಸಿ.`
                      : `Final amount ${formatPaise(totalPaise)} — confirm to save bill.`}
                  </p>
                  <div className="voice-buttons">
                    <button
                      type="button"
                      className="btn-emerald"
                      disabled={isSaving}
                      onClick={() => void handleConfirmAndSaveBill()}
                    >
                      <CheckCircle2 size={18} />
                      <span>
                        {isSaving
                          ? lang === 'kn'
                            ? 'ಉಳಿಸಲಾಗುತ್ತಿದೆ...'
                            : 'Saving...'
                          : lang === 'kn'
                            ? 'ಖಚಿತಪಡಿಸಿ & ಉಳಿಸಿ'
                            : 'Confirm & Save Bill'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={isSaving}
                      onClick={() => setConfirmingSave(false)}
                    >
                      {lang === 'kn' ? 'ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ' : 'Keep Editing'}
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Manual Fallback Entry Card */}
            <section className="card">
              <h2>{lang === 'kn' ? 'ಕೈಯಿಂದ ವಸ್ತು ಸೇರಿಸಿ (Manual Entry)' : 'Manual Item Entry'}</h2>
              <form className="manual-form" onSubmit={handleManualAddItem}>
                <input
                  type="text"
                  placeholder={lang === 'kn' ? 'ವಸ್ತು (ಉದಾ: Maggi)' : 'Product (e.g., Maggi)'}
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={lang === 'kn' ? 'ಬೆಲೆ ₹' : 'Price ₹'}
                  value={manualPriceRs}
                  onChange={(e) => setManualPriceRs(e.target.value)}
                />
                <input
                  type="number"
                  min="1"
                  step="1"
                  placeholder={lang === 'kn' ? 'ಸಂಖ್ಯೆ' : 'Qty'}
                  value={manualQty}
                  onChange={(e) => setManualQty(e.target.value)}
                />
                <button type="submit" className="btn-secondary">
                  <Plus size={16} />
                  <span>{lang === 'kn' ? 'ಸೇರಿಸಿ' : 'Add'}</span>
                </button>
              </form>
            </section>
          </main>
        ) : (
          <main className="main-content">
            {/* Two Side-by-Side KPI Cards */}
            <section className="kpi-grid">
              <div className="card kpi-card">
                <span>{lang === 'kn' ? 'ಇಂದಿನ ಮಾರಾಟ' : "Today's Sales"}</span>
                <strong>{formatPaise(todaySalesPaise)}</strong>
              </div>
              <div className="card kpi-card">
                <span>{lang === 'kn' ? 'ಇಂದಿನ ಬಿಲ್‌ಗಳು' : "Today's Bills"}</span>
                <strong>{todayBillsCount}</strong>
              </div>
            </section>

            {/* Saved Billing History */}
            <section className="card">
              <div className="section-head">
                <h2>{lang === 'kn' ? 'ಉಳಿಸಿದ ಬಿಲ್‌ಗಳು' : 'Saved Billing History'}</h2>
              </div>

              <div className="search-box">
                <Search size={17} />
                <input
                  type="text"
                  placeholder={
                    lang === 'kn'
                      ? 'ಬಿಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ವಸ್ತುವಿನ ಹೆಸರು ಹುಡುಕಿ...'
                      : 'Search bill number or item name...'
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {filteredBills.length === 0 ? (
                <p className="muted-empty">
                  {lang === 'kn' ? 'ಯಾವುದೇ ಉಳಿಸಿದ ಬಿಲ್‌ಗಳಿಲ್ಲ.' : 'No saved bills match yet.'}
                </p>
              ) : (
                <div className="history-list">
                  {filteredBills.map((bill) => (
                    <button
                      key={bill.id}
                      type="button"
                      className="history-row"
                      onClick={() => setSelectedHistoryBill(bill)}
                    >
                      <div>
                        <strong>{bill.billNumber}</strong>
                        <div className="item-meta">
                          {bill.items.map((i) => i.productName).join(', ')}
                        </div>
                      </div>
                      <div className="history-right">
                        <strong className="mono-num">{formatPaise(bill.totalPaise)}</strong>
                        <small>
                          {new Date(bill.completedAt ?? bill.createdAt).toLocaleTimeString()}
                        </small>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {selectedHistoryBill && (
                <div className="detail-drawer">
                  <div className="section-head">
                    <h3>
                      <span className="mono-num">{selectedHistoryBill.billNumber}</span> Details
                    </h3>
                    <button
                      type="button"
                      className="btn-small-ghost"
                      onClick={() => setSelectedHistoryBill(null)}
                    >
                      {lang === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                    </button>
                  </div>
                  <ul className="receipt-list">
                    {selectedHistoryBill.items.map((it) => (
                      <li key={it.id} className="receipt-line">
                        <span>
                          {it.productName} × <span className="mono-num">{it.quantity}</span>
                        </span>
                        <strong className="mono-num">{formatPaise(it.lineTotalPaise)}</strong>
                      </li>
                    ))}
                  </ul>
                  <div className="total-row">
                    <span>{lang === 'kn' ? 'ಒಟ್ಟು' : 'Total'}</span>
                    <strong>{formatPaise(selectedHistoryBill.totalPaise)}</strong>
                  </div>
                </div>
              )}
            </section>

            {/* Preview Only Future Modules */}
            <section className="card">
              <h2>
                {lang === 'kn'
                  ? 'ಮುಂಬರುವ ಮಾಡ್ಯೂಲ್‌ಗಳು (Preview Only)'
                  : 'Upcoming Modules (Preview Only)'}
              </h2>
              <div className="preview-grid">
                <div className="preview-card" aria-disabled="true">
                  <span className="preview-tag">PREVIEW — NOT ACTIVE</span>
                  <div className="preview-title">
                    <Package size={17} />
                    <strong>Inventory Mode</strong>
                  </div>
                  <p>Voice-based stock intake and automatic deductions alongside billing.</p>
                </div>

                <div className="preview-card" aria-disabled="true">
                  <span className="preview-tag">PREVIEW — NOT ACTIVE</span>
                  <div className="preview-title">
                    <BarChart3 size={17} />
                    <strong>Business Analytics</strong>
                  </div>
                  <p>Sales trends, peak hours, and restocking suggestions from saved bills.</p>
                </div>

                <div className="preview-card" aria-disabled="true">
                  <span className="preview-tag">PREVIEW — NOT ACTIVE</span>
                  <div className="preview-title">
                    <Users size={17} />
                    <strong>Customer Insights</strong>
                  </div>
                  <p>Kannada customer surveys and repeat-customer feedback collection.</p>
                </div>
              </div>
            </section>
          </main>
        )}
      </div>
    </div>
  );
}

export default App;