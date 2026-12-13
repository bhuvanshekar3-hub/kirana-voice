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
  ArrowRight,
  BarChart3,
  Languages,
  Mic,
  Package,
  Receipt,
  Search,
  Users,
  X,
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
import { INITIAL_VOICE_SESSION, voiceReducer } from './state/voiceMachine';
import type { BillItem, BillRecord, ClarificationPrompt, LanguageMode } from './types/billing';
import { calculateLineTotalPaise, formatPaise, rupeesToPaise } from './utils/money';
import { VoiceBillingCounter } from './VoiceBillingCounter';
import { KiranaLogo } from './KiranaLogo';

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
      onEnd: () => {},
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

  // ================= VIEW 1: UNIFIED LANDING SCREEN =================
  if (activeView === 'landing') {
    return (
      <div
        style={{
          minHeight: '100vh',
          width: '100%',
          backgroundColor: '#F3F4F6',
          color: '#111318',
          fontFamily: '"Inter", "Noto Sans Kannada", system-ui, sans-serif',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <main
          style={{
            width: '100%',
            maxWidth: '480px',
            minHeight: '100vh',
            backgroundColor: '#FFFFFF',
            boxShadow: '0 0 0 1px #E5E7EB',
            padding: '20px 24px 28px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 12px',
                borderRadius: '9999px',
                backgroundColor: '#111318',
                color: '#C1EC64',
                fontSize: '11px',
                fontWeight: 700,
                letterSpacing: '0.04em',
              }}
            >
              <span
                style={{
                  width: '7px',
                  height: '7px',
                  borderRadius: '50%',
                  backgroundColor: '#C1EC64',
                }}
              />
              <span>ಬೆಂಗಳೂರು ಕಿರಾಣಿ • VOICE READY</span>
            </span>

            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'kn' ? 'en' : 'kn'))}
              style={{
                padding: '6px 12px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: '#F3F4F6',
                color: '#111318',
                fontSize: '12px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              <Languages size={14} />
              <span>{lang === 'kn' ? 'ಕನ್ನಡ / EN' : 'EN / ಕನ್ನಡ'}</span>
            </button>
          </header>

          <section
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '18px',
              padding: '24px 0',
            }}
          >
            <button
              type="button"
              onClick={enterBillingScreen}
              aria-label="Enter Kirana Voice Billing"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div
                style={{
                  padding: '14px',
                  borderRadius: '28px',
                  backgroundColor: '#F3F4F6',
                  border: '1px solid #E5E7EB',
                }}
              >
                <KiranaLogo size={72} />
              </div>
            </button>

            <div>
              <h1
                style={{
                  margin: 0,
                  fontFamily: '"Space Grotesk", "Inter", sans-serif',
                  fontSize: '30px',
                  fontWeight: 800,
                  letterSpacing: '-0.5px',
                  color: '#111318',
                }}
              >
                KIRANA VOICE
              </h1>
              <p
                style={{
                  margin: '4px 0 0',
                  fontSize: '15px',
                  fontWeight: 700,
                  color: '#4B5563',
                }}
              >
                ಕನ್ನಡ ಧ್ವನಿ ಬಿಲ್ಲಿಂಗ್ ಸಹಾಯಕ
              </p>
            </div>

            <p
              style={{
                margin: 0,
                maxWidth: '340px',
                fontSize: '14px',
                lineHeight: '21px',
                color: '#4B5563',
              }}
            >
              {lang === 'kn'
                ? 'ಕೌಂಟರ್‌ನಲ್ಲಿ ವಸ್ತುಗಳು, ಬೆಲೆ ಮತ್ತು ಸಂಖ್ಯೆ ಮಾತನಾಡಿ. ಸೆಕೆಂಡುಗಳಲ್ಲಿ ಡಿಜಿಟಲ್ ಖಾತಾ ಬಿಲ್ ಪಡೆಯಿರಿ.'
                : 'Speak items, prices & quantities at your counter. Instant Khata bills in seconds.'}
            </p>
          </section>

          <footer style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={enterBillingScreen}
              style={{
                width: '100%',
                minHeight: '52px',
                borderRadius: '14px',
                border: 'none',
                backgroundColor: '#C1EC64',
                color: '#111318',
                fontSize: '15px',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
            >
              <Mic size={18} />
              <span>{lang === 'kn' ? 'ಬಿಲ್ಲಿಂಗ್ ತೆರೆಯಿರಿ / Open Billing' : 'Open Voice Billing'}</span>
              <ArrowRight size={17} />
            </button>

            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              style={{
                width: '100%',
                minHeight: '46px',
                borderRadius: '14px',
                border: 'none',
                backgroundColor: '#F3F4F6',
                color: '#111318',
                fontSize: '13px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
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

  // ================= VIEW 2: UNIFIED VOICE BILLING COUNTER =================
  if (activeView === 'billing') {
    return (
      <VoiceBillingCounter
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'kn' ? 'en' : 'kn'))}
        onBackToLanding={() => {
          adapter.stop(true);
          setActiveView('landing');
        }}
        onSwitchToDashboard={() => {
          adapter.stop(true);
          setActiveView('dashboard');
        }}
        session={session}
        speechStatus={speechStatus}
        engine={engine}
        speechSupported={speechSupported}
        providerName={adapter.providerName}
        onStart={startVoiceBilling}
        onPause={pauseVoiceBilling}
        onResume={resumeVoiceBilling}
        onStop={stopVoiceBilling}
        onChip={runDemo}
        onGenerateBill={() => triggerBillReviewAnnouncement(items, lang)}
        items={items}
        totalPaise={totalPaise}
        formError={formError}
        editingItemId={editingItemId}
        editPriceRs={editPriceRs}
        editQty={editQty}
        onEditPriceChange={setEditPriceRs}
        onEditQtyChange={setEditQty}
        onStartEdit={startEditingItem}
        onSaveEdit={saveEditedItem}
        onCancelEdit={() => setEditingItemId(null)}
        onRemoveItem={removeItem}
        confirmingSave={confirmingSave}
        isSaving={isSaving}
        onConfirmSave={() => void handleConfirmAndSaveBill()}
        onCancelConfirmSave={() => setConfirmingSave(false)}
        activeReceipt={activeReceipt}
        onStartFreshAfterReceipt={handleStartFreshAfterReceipt}
        manualName={manualName}
        manualPriceRs={manualPriceRs}
        manualQty={manualQty}
        onManualNameChange={setManualName}
        onManualPriceChange={setManualPriceRs}
        onManualQtyChange={setManualQty}
        onManualSubmit={handleManualAddItem}
      />
    );
  }

  // ================= VIEW 3: UNIFIED HISTORY & DASHBOARD =================
  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        backgroundColor: '#F3F4F6',
        color: '#111318',
        fontFamily: '"Inter", "Noto Sans Kannada", system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '480px',
          minHeight: '100vh',
          backgroundColor: '#FFFFFF',
          boxShadow: '0 0 0 1px #E5E7EB',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <header
          style={{
            padding: '16px 24px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveView('landing')}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <KiranaLogo size={36} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <h1
                style={{
                  margin: 0,
                  fontFamily: '"Space Grotesk", "Inter", sans-serif',
                  fontSize: '19px',
                  lineHeight: '22px',
                  letterSpacing: '-0.3px',
                  fontWeight: 800,
                  color: '#111318',
                }}
              >
                KIRANA VOICE
              </h1>
              <span style={{ fontSize: '12px', lineHeight: '16px', color: '#4B5563' }}>
                {lang === 'kn' ? 'ಕನ್ನಡ ಧ್ವನಿ ಬಿಲ್ಲಿಂಗ್' : 'Kannada Voice Billing'}
              </span>
            </div>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'kn' ? 'en' : 'kn'))}
              style={{
                padding: '6px 11px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: '#F3F4F6',
                color: '#111318',
                fontSize: '12px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Languages size={14} />
              <span>{lang === 'kn' ? 'ಕನ್ನಡ / EN' : 'EN / ಕನ್ನಡ'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView('billing')}
              style={{
                padding: '6px 12px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: '#C1EC64',
                color: '#111318',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Billing
            </button>
          </div>
        </header>

        <main
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            padding: '4px 24px 28px',
          }}
        >
          <section style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div
              style={{
                backgroundColor: '#111318',
                color: '#FFFFFF',
                borderRadius: '16px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <span style={{ fontSize: '12px', color: '#9CA3AF', fontWeight: 600 }}>
                {lang === 'kn' ? 'ಇಂದಿನ ಮಾರಾಟ' : "Today's Sales"}
              </span>
              <strong
                style={{
                  fontFamily: '"Space Grotesk", "Inter", sans-serif',
                  fontSize: '24px',
                  fontWeight: 800,
                  color: '#C1EC64',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatPaise(todaySalesPaise)}
              </strong>
            </div>

            <div
              style={{
                backgroundColor: '#F3F4F6',
                color: '#111318',
                borderRadius: '16px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <span style={{ fontSize: '12px', color: '#4B5563', fontWeight: 600 }}>
                {lang === 'kn' ? 'ಇಂದಿನ ಬಿಲ್‌ಗಳು' : "Today's Bills"}
              </span>
              <strong
                style={{
                  fontFamily: '"Space Grotesk", "Inter", sans-serif',
                  fontSize: '24px',
                  fontWeight: 800,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {todayBillsCount}
              </strong>
            </div>
          </section>

          <section
            style={{
              backgroundColor: '#F3F4F6',
              borderRadius: '16px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontFamily: '"Space Grotesk", "Inter", sans-serif',
                fontSize: '16px',
                fontWeight: 700,
              }}
            >
              {lang === 'kn' ? 'ಉಳಿಸಿದ ಬಿಲ್‌ಗಳು' : 'Saved Billing History'}
            </h2>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: '#FFFFFF',
                borderRadius: '10px',
                padding: '8px 12px',
              }}
            >
              <Search size={16} color="#4B5563" />
              <input
                type="text"
                placeholder={
                  lang === 'kn'
                    ? 'ಬಿಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ವಸ್ತು ಹುಡುಕಿ...'
                    : 'Search bill number or item...'
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  outline: 'none',
                  width: '100%',
                  fontSize: '13px',
                  backgroundColor: 'transparent',
                }}
              />
            </div>

            {filteredBills.length === 0 ? (
              <p
                style={{
                  margin: 0,
                  fontSize: '13px',
                  color: '#4B5563',
                  textAlign: 'center',
                  padding: '12px',
                }}
              >
                {lang === 'kn' ? 'ಯಾವುದೇ ಉಳಿಸಿದ ಬಿಲ್‌ಗಳಿಲ್ಲ.' : 'No saved bills match yet.'}
              </p>
            ) : (
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '12px',
                  overflow: 'hidden',
                }}
              >
                {filteredBills.map((bill, idx) => (
                  <button
                    key={bill.id}
                    type="button"
                    onClick={() => setSelectedHistoryBill(bill)}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      border: 'none',
                      borderBottom: idx < filteredBills.length - 1 ? '1px solid #E5E7EB' : 'none',
                      backgroundColor: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <span
                        style={{
                          fontFamily: '"JetBrains Mono", monospace',
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 7px',
                          borderRadius: '5px',
                          backgroundColor: '#C1EC64',
                          color: '#111318',
                        }}
                      >
                        {bill.billNumber}
                      </span>
                      <div
                        style={{
                          fontSize: '13px',
                          color: '#4B5563',
                          marginTop: '4px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {bill.items.map((i) => i.productName).join(', ')}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <strong
                        style={{
                          display: 'block',
                          fontSize: '15px',
                          fontWeight: 800,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatPaise(bill.totalPaise)}
                      </strong>
                      <small style={{ fontSize: '11px', color: '#6B7280' }}>
                        {new Date(bill.completedAt ?? bill.createdAt).toLocaleTimeString()}
                      </small>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {selectedHistoryBill && (
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '12px',
                  padding: '14px',
                  border: '1.5px solid #111318',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: '14px' }}>
                    {selectedHistoryBill.billNumber} Details
                  </strong>
                  <button
                    type="button"
                    onClick={() => setSelectedHistoryBill(null)}
                    style={{
                      border: 'none',
                      backgroundColor: '#F3F4F6',
                      borderRadius: '8px',
                      padding: '4px 8px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  >
                    <X size={14} />
                    <span>Close</span>
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                  {selectedHistoryBill.items.map((it) => (
                    <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>
                        {it.productName} × {it.quantity}
                      </span>
                      <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatPaise(it.lineTotalPaise)}
                      </strong>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    borderTop: '1px solid #E5E7EB',
                    paddingTop: '8px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontWeight: 800,
                  }}
                >
                  <span>Total</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatPaise(selectedHistoryBill.totalPaise)}
                  </span>
                </div>
              </div>
            )}
          </section>

          <section
            style={{
              backgroundColor: '#F3F4F6',
              borderRadius: '16px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontFamily: '"Space Grotesk", "Inter", sans-serif',
                fontSize: '15px',
                fontWeight: 700,
              }}
            >
              {lang === 'kn' ? 'ಮುಂಬರುವ ಮಾಡ್ಯೂಲ್‌ಗಳು (Preview)' : 'Upcoming Modules (Preview)'}
            </h2>

            {[
              {
                icon: <Package size={15} />,
                title: 'Inventory Mode',
                desc: 'Voice-based stock intake & automatic deductions alongside billing.',
              },
              {
                icon: <BarChart3 size={15} />,
                title: 'Business Analytics',
                desc: 'Sales trends, peak hours & restocking insights from saved bills.',
              },
              {
                icon: <Users size={15} />,
                title: 'Customer Insights',
                desc: 'Kannada customer surveys & repeat-customer feedback.',
              },
            ].map((mod) => (
              <div
                key={mod.title}
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '12px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontWeight: 700,
                      fontSize: '13px',
                    }}
                  >
                    {mod.icon}
                    <span>{mod.title}</span>
                  </div>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: '4px',
                      backgroundColor: '#F3F4F6',
                      color: '#6B7280',
                    }}
                  >
                    PREVIEW
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: '#4B5563' }}>{mod.desc}</p>
              </div>
            ))}
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;