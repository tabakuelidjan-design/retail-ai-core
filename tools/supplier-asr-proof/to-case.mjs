// Transcript segments -> the EXISTING case reducer (SPEECH_SEGMENT events). This is the hand-off the server would perform after a batch transcription: every segment is stored immutably
// (text, engine timing, provider/version), the turn logic and the extractor run exactly as for live speech, and every fact comes out PROPOSED (never confirmed here).
// Pure: no network, no file. Nothing in this module can confirm a candidate (it never dispatches CANDIDATE_CONFIRM).
import { dispatch } from '../../src/sourcing/core/case.js';
import { segmentsToEvents } from '../../src/sourcing/core/supplier-audio.js';

export { segmentsToEvents };

/** Ingests a whole transcript into a case state; returns the new state. Facts are proposals: `state: PROPOSED`, to be decided by the owner. */
export function ingestTranscript(state, segs, opts = {}) {
  const convId = state.conversations.at(-1)?.id;
  if (!convId) throw new Error('start a conversation first (CONVERSATION_START)');
  let s = state;
  for (const ev of segmentsToEvents(segs, { convId, ...opts })) s = dispatch(s, ev);
  return dispatch(s, { type: 'TURN_CLOSE', convId, by: 'BATCH_END' });
}
