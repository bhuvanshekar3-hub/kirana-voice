KIRANA VOICE — Multilingual Voice Billing & Khata Ledger for Bengaluru Kirana Stores

Built for the Wispr Flow × Scaler Hackathon

A mobile-first, offline-resilient, zero-key-default voice billing assistant engineered for independent Kirana (neighborhood grocery) counter owners in Bengaluru and across Karnataka.

1. Problem Statement & Real-World Context

Independent Kirana store owners in Bengaluru serve dozens of walk-in customers simultaneously during peak morning and evening hours. Customers naturally dictate multi-item orders in rapid Kannada, English, and Kanglish (code-switched Kannada + English brand names)—for example:

"Maggi 14 rupees 2 packets, ಸಕ್ಕರೆ ನಲವತ್ತೈದು ರೂಪಾಯಿ ಒಂದು ಪ್ಯಾಕೆಟ್, Parle-G 10 rs 3"

Traditional POS systems force shopkeepers to type English product names, tap tiny screens with wet or flour-dusted hands, and pause customer queues. Existing generic speech tools fail in Indian retail counters because they:

Break when English brand names mix with Kannada numerals and grammar.

Lose draft bills if a browser refreshes or Wi-Fi drops mid-transaction.

Require paid API keys or complex cloud setups just to boot and evaluate.

KIRANA VOICE solves this with a Tactile Bengaluru Kirana Khata Ledger interface powered by continuous multilingual voice recognition, deterministic client-side NLP parsing, two-step voice clarification, and local-first IndexedDB storage—booting cleanly in Docker with zero API keys required.

2. Key Features Built

Continuous Multilingual Voice Billing (kn-IN & en-IN):

Supports Kannada script (ಮ್ಯಾಗಿ ಹದಿನಾಲ್ಕು ರೂಪಾಯಿ ಎರಡು ಪ್ಯಾಕೆಟ್), Kanglish (eradu Maggi 14 rupees), Hindi numerals, and English in a single utterance.

Automatically splits multi-item spoken sentences into individual line items.

Includes an Echo / TTS Mic Guard that pauses microphone capture while speechSynthesis speaks prompts so the app never transcribes its own voice.

Intelligent Two-Step Clarification Loop:

If a shopkeeper speaks an item without a price or quantity (e.g., "Boost" or "2 Boost"), the state machine transitions to CLARIFICATION, asks "Boost ಬೆಲೆ ಎಷ್ಟು? / What is the price of Boost?" via voice and visual alert, and resumes continuous billing immediately after the reply.

Hands-Free Voice Corrections & Bill Generation:

Supports mid-bill voice edits ("Maggi 4 maadu", "Sugar innu 2", "Parle-G price 12 maadu", "Boost remove").

Saying "Bill generate maadu" or "ಬಿಲ್ ಜನರೇಟ್ ಮಾಡು" announces the grand total and opens the inline confirmation prompt.

Offline-First IndexedDB Persistence (Dexie.js):

Active draft bills auto-sync to IndexedDB on every mutation—surviving accidental page refreshes (F5) or browser restarts.

Completed bills generate a Perforated Digital Receipt (KV-001, KV-002, ...) and persist in the Dashboard & Bills history with live search and daily KPI totals.

Integer Paise Money Arithmetic:

All prices and line totals are stored and computed in integer paise (₹14.50 → 1450 paise) to eliminate floating-point rounding bugs (0.1 + 0.2 !== 0.3).

Zero-Key Default + Optional Cloud Provider Hook:

Works 100% out-of-the-box using the Browser Web Speech API (SpeechRecognition + speechSynthesis) with an optional toggleable OptionalCloudSpeechAdapter gated by VITE_VOICE_API_KEY.

Full manual entry, inline editing, and deletion fallbacks remain accessible at all times.

3. Complete Code Stack & Architecture

Layer

Technology

Role in Kirana Voice

Frontend Framework

React 19 + TypeScript (Strict)

Component architecture, synchronous ref-backed state, type-safe billing models

Build Tooling

Vite 7

Fast ES module bundling and production static asset compilation

Styling & Design System

Custom CSS3 Design Tokens (src/index.css)

Bengaluru Kirana Khata Ledger theme (#2B1810 Tamarind, #FBF7F0 Ledger Paper, #D97706 Turmeric Gold, #15803D Cardamom Emerald), Plus Jakarta Sans, Noto Sans Kannada, and JetBrains Mono tabular numerals

Icons

lucide-react

Crisp offline SVG iconography (zero external CDN image dependencies)

Voice Input / Output

Web Speech API (SpeechAdapter.ts)

Continuous kn-IN / en-IN ASR with maxAlternatives = 3, auto-restart on mobile browsers, and TTS echo suppression

Deterministic NLP Parser

Custom TypeScript Parser (kiranaParser.ts)

Kannada digit normalization (೦–೯), regional Karnataka number lexicon (Mysuru/Bengaluru/North KA), multi-item segmentation, and intent classification

Local Database

Dexie.js (IndexedDB wrapper)

Offline persistence for active DraftSession and completed BillRecord history

Container Runtime

Multi-stage Docker + Nginx Alpine

Production build served on port 3000 with SPA fallback routing

4. Repository Structure & File-by-File Walkthrough

kirana-voice/
├── Dockerfile                 # Multi-stage Node 20 build -> Nginx Alpine runtime on port 3000
├── docker-compose.yml         # Single-command container orchestration mapping 3000:3000
├── .env.example               # Optional environment variable template (zero keys required)
├── index.html                 # Entry HTML loading Noto Sans Kannada, Plus Jakarta Sans & JetBrains Mono
├── package.json               # Dependencies (React 19, Dexie, Lucide-React, Vite, ESLint, TypeScript)
└── src/
    ├── main.tsx               # React root mount
    ├── index.css              # Complete Khata Ledger design system, Landing page & perforated receipt CSS
    ├── App.tsx                # Main application orchestrating Landing, Billing, and Dashboard views
    ├── types/
    │   └── billing.ts         # Core TypeScript interfaces (BillItem, BillRecord, VoiceState, LanguageMode)
    ├── state/
    │   └── voiceMachine.ts    # Pure finite state reducer (READY -> LISTENING -> CLARIFICATION -> REVIEW -> COMPLETED)
    ├── speech/
    │   └── SpeechAdapter.ts   # BrowserSpeechAdapter (with TTS echo guard & mobile auto-restart) + OptionalCloudSpeechAdapter
    ├── parser/
    │   └── kiranaParser.ts    # Multilingual Kannada/Kanglish/English tokenizer, number resolver & batch utterance parser
    ├── db/
    │   └── kiranaDb.ts        # Dexie IndexedDB schema & CRUD helpers for draft sessions and completed bills
    └── utils/
        └── money.ts           # Exact integer paise conversion, multiplication, and ₹ formatting utilities


How the Voice Pipeline Works (src/)

Voice Capture (src/speech/SpeechAdapter.ts):
BrowserSpeechAdapter initializes SpeechRecognition in kn-IN or en-IN mode with interimResults = true and maxAlternatives = 3. It selects the highest-scoring transcript alternative containing numeric digits or Kannada Unicode characters (\u0C80–\u0CFF) and automatically restarts recognition when mobile browsers terminate onend after pauses.

State Machine (src/state/voiceMachine.ts):
Manages deterministic transitions across READY, LISTENING, PROCESSING, CLARIFICATION, REVIEW, COMPLETED, and ERROR states with bilingual (kn + en) status headlines.

Multilingual Parser (src/parser/kiranaParser.ts):

Normalizes Kannada digits (೧೪ → 14) and regional dialect words (ಒಂದು/ಒಂದ್, ಎರಡು/ಯರಡು, ಹದಿನಾಲ್ಕು, ನಲವತ್ತೈದು).

Splits compound sentences on conjunctions (matte, ಮತ್ತೆ, and) and known product boundaries (Maggi, Parle-G, Nandini Milk, ಸಕ್ಕರೆ, ಅಕ್ಕಿ, etc.).

Classifies each segment into ADD_ITEM, SET_QUANTITY, ADD_QUANTITY, SET_PRICE, REMOVE_ITEM, CLARIFICATION_REPLY, or GENERATE_BILL.

Persistence & Receipts (src/db/kiranaDb.ts & src/utils/money.ts):
Every added or edited item updates itemsRef synchronously, recalculates exact paise totals, and persists the draft to IndexedDB. Confirming a bill saves an immutable BillRecord (KV-001, etc.) and renders a perforated digital receipt.

5. Quick Start: Docker Deployment (Zero API Keys Required)

This repository is pre-configured to build and run on port 3000 with a single command and no .env file or API keys needed.

Using Docker Compose (Recommended)

docker compose up --build


Once the build finishes, open:

http://localhost:3000


Using Docker CLI Directly

docker build -t kirana-voice .
docker run -p 3000:3000 kirana-voice


Running in GitHub Codespaces

Click <> Code → Codespaces → Create codespace on main.

Run docker compose up --build in the Codespace terminal.

Open forwarded port 3000 in Chrome or Edge (Codespaces serves over HTTPS automatically, enabling live microphone capture immediately).

6. Local Development Setup (Without Docker)

Prerequisites

Node.js >= 20 and npm

Google Chrome or Microsoft Edge (for Web Speech API support)

Install & Run

# 1. Install dependencies
npm install

# 2. Start development server
npm run dev

# 3. Run linter & production build check
npm run lint
npm run build

# 4. Preview production build on port 3000
npx vite preview --host 0.0.0.0 --port 3000


Optional Environment Variables

Copy .env.example to .env only if you wish to test the optional cloud provider toggle:

cp .env.example .env


VITE_VOICE_API_KEY (optional, leave blank for default zero-key Browser Web Speech mode)

7. Demo Voice Commands to Try

Switch between ಕನ್ನಡ / EN (kn-IN) and EN / ಕನ್ನಡ (en-IN) at any time in the top header:

Scenario

Sample Voice Input

Result

Multi-Item Kanglish

"2 Maggi 14 rupees, Parle-G 10 rupees 3 packets"

Adds Maggi (2 × ₹14.00) & Parle-G (3 × ₹10.00)

Kannada Script / Speech

"ಸಕ್ಕರೆ ನಲವತ್ತೈದು ರೂಪಾಯಿ ಒಂದು ಪ್ಯಾಕೆಟ್"

Adds Sugar (1 × ₹45.00)

Two-Step Clarification

Say "Boost" → Reply "20 rupees" → Reply "2"

Prompts for missing price & quantity, then adds Boost (2 × ₹20.00)

Voice Quantity Edit

"Maggi 4 maadu" or "Maggi innu 2"

Updates Maggi quantity to 4 and recalculates total

Voice Item Removal

"Parle-G remove" or "Boost ಬೇಡ"

Removes item from active bill

Generate & Save Bill

"Bill generate maadu" or "ಬಿಲ್ ಜನರೇಟ್ ಮಾಡು"

Announces grand total and prompts to confirm & save digital receipt

8. Hackathon Submission Artifacts

Application: Live containerized web app on http://localhost:3000

Architecture & UI: 3-screen Khata Ledger workflow (Launch Screen → Voice Billing & Perforated Receipt → Sales Dashboard & Bill History)

Future Roadmap (Previewed in Dashboard): Voice-assisted Inventory Stock Deductions, Peak-Hour Kirana Sales Analytics, and Kannada Customer Feedback Surveys.