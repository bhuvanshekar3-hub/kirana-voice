import type { ClarificationPrompt, VoiceState } from '../types/billing';

export interface VoiceSessionState {
  voiceState: VoiceState;
  statusMessageKn: string;
  statusMessageEn: string;
  interimTranscript: string;
  lastRawTranscript: string;
  clarification: ClarificationPrompt | null;
  errorDetail: string | null;
}

export const INITIAL_VOICE_SESSION: VoiceSessionState = {
  voiceState: 'READY',
  statusMessageKn: 'ಹೊಸ ಬಿಲ್ ಪ್ರಾರಂಭಿಸಲು ಒತ್ತಿ',
  statusMessageEn: 'Tap New Bill to start',
  interimTranscript: '',
  lastRawTranscript: '',
  clarification: null,
  errorDetail: null,
};

export type VoiceAction =
  | { type: 'START_SESSION' }
  | { type: 'BEGIN_LISTENING' }
  | { type: 'INTERIM_SPEECH'; transcript: string }
  | { type: 'PROCESS_TRANSCRIPT'; rawTranscript: string }
  | { type: 'REQUIRE_CLARIFICATION'; prompt: ClarificationPrompt; rawTranscript: string }
  | { type: 'RESUME_LISTENING_AFTER_CLARIFICATION' }
  | { type: 'MOVE_TO_REVIEW' }
  | { type: 'COMPLETE_BILL' }
  | { type: 'SET_ERROR'; errorDetail: string }
  | { type: 'CLEAR_ERROR_TO_READY' };

export function voiceReducer(
  state: VoiceSessionState,
  action: VoiceAction
): VoiceSessionState {
  switch (action.type) {
    case 'START_SESSION':
      return {
        ...state,
        voiceState: 'LISTENING',
        statusMessageKn: 'ನಮಸ್ಕಾರ! ವಸ್ತುಗಳು, ಬೆಲೆ ಮತ್ತು ಸಂಖ್ಯೆ ಹೇಳಿ...',
        statusMessageEn: 'Namaskara! Speak items, prices & quantities...',
        interimTranscript: '',
        clarification: null,
        errorDetail: null,
      };

    case 'BEGIN_LISTENING':
      return {
        ...state,
        voiceState: 'LISTENING',
        statusMessageKn: 'ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದೆ...',
        statusMessageEn: 'Listening continuously...',
        errorDetail: null,
      };

    case 'INTERIM_SPEECH':
      return {
        ...state,
        interimTranscript: action.transcript,
      };

    case 'PROCESS_TRANSCRIPT':
      return {
        ...state,
        voiceState: 'PROCESSING',
        statusMessageKn: 'ಬಿಲ್ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ...',
        statusMessageEn: 'Processing speech...',
        lastRawTranscript: action.rawTranscript,
        interimTranscript: '',
      };

    case 'REQUIRE_CLARIFICATION':
      return {
        ...state,
        voiceState: 'CLARIFICATION',
        statusMessageKn: action.prompt.questionKn,
        statusMessageEn: action.prompt.questionEn,
        lastRawTranscript: action.rawTranscript,
        interimTranscript: '',
        clarification: action.prompt,
      };

    case 'RESUME_LISTENING_AFTER_CLARIFICATION':
      return {
        ...state,
        voiceState: 'LISTENING',
        statusMessageKn: 'ವಿವರ ಅಪ್ಡೇಟ್ ಆಗಿದೆ. ಮುಂದುವರಿಸಿ...',
        statusMessageEn: 'Updated. Keep speaking items...',
        clarification: null,
        errorDetail: null,
      };

    case 'MOVE_TO_REVIEW':
      return {
        ...state,
        voiceState: 'REVIEW',
        statusMessageKn: 'ಬಿಲ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಖಚಿತಪಡಿಸಿ',
        statusMessageEn: 'Review bill & confirm total',
        interimTranscript: '',
        clarification: null,
      };

    case 'COMPLETE_BILL':
      return {
        ...state,
        voiceState: 'COMPLETED',
        statusMessageKn: 'ಬಿಲ್ ಸಿದ್ಧವಾಗಿದೆ ಮತ್ತು ಉಳಿಸಲಾಗಿದೆ',
        statusMessageEn: 'Bill saved & receipt generated',
        interimTranscript: '',
        clarification: null,
        errorDetail: null,
      };

    case 'SET_ERROR':
      return {
        ...state,
        voiceState: 'ERROR',
        statusMessageKn: 'ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆಯಲ್ಲಿ ತೊಂದರೆ — ಕೈಯಿಂದ ಬಿಲ್ ಮಾಡಬಹುದು',
        statusMessageEn: 'Voice issue — manual billing remains available',
        interimTranscript: '',
        errorDetail: action.errorDetail,
      };

    case 'CLEAR_ERROR_TO_READY':
      return {
        ...INITIAL_VOICE_SESSION,
      };

    default:
      return state;
  }
}