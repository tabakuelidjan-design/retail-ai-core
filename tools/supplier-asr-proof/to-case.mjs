// Transcript segments -> the EXISTING case reducer (SPEECH_SEGMENT events). This is the hand-off the server would perform after a batch transcription: every segment is stored immutably
// (text, engine timing, provider/version), the turn logic and the extractor run exactly as for live speech, and every fact comes out PROPOSED (never confirmed here).
// Pure: no network, no file. Nothing in this module can confirm a candidate (it never dispatches CANDIDATE_CONFIRM).
import { dispatch } from '../../src/sourcing/core/case.js';
import { detectLang } from '../../src/sourcing/core/extract/index.js';

/** @param segs [{text,startSec,endSec}] @returns SPEECH_SEGMENT events (the language is decided PER SEGMENT, so a mixed conversation is not forced into one language) */
export function segmentsToEvents(segs, { convId, provider = 'asr', version = null, sessionId = 'batch-1', receivedAtMs = Date.now() } = {}) {
  return segs.map((s) => ({
    type: 'SPEECH_SEGMENT', convId, text: s.text, lang: detectLang(s.text), provider, ...(version ? { version } : {}),
    segment: { startTime: s.startSec, duration: Math.max(0, s.endSec - s.startSec), streamId: `${sessionId}-st1`, receivedAt: new Date(receivedAtMs + s.endSec * 1000).toISOString() },
    capture: { sessionId },
  }));
}

/** Ingests a whole transcript into a case state; returns the new state. Facts are proposals: `state: PROPOSED`, to be decided by the owner. */
export function ingestTranscript(state, segs, opts = {}) {
  const convId = state.conversations.at(-1)?.id;
  if (!convId) throw new Error('start a conversation first (CONVERSATION_START)');
  let s = state;
  for (const ev of segmentsToEvents(segs, { convId, ...opts })) s = dispatch(s, ev);
  return dispatch(s, { type: 'TURN_CLOSE', convId, by: 'BATCH_END' });
}
