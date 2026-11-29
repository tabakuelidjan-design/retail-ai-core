// TEST DOUBLE: returns the tokens of a fixture file ("transcribes" nothing). Never a candidate engine, never a network.
import { readFileSync } from 'node:fs';

export default {
  id: 'fake', simulated: true,
  async transcribe({ fixture }) {
    const j = JSON.parse(readFileSync(fixture, 'utf8'));
    return { provider: 'fake', model: 'fixture', tokens: j.tokens, simulated: true };
  },
};
