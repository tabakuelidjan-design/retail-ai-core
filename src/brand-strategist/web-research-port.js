// Brand & Marketing strategist: interface to a future Web research connector. NO provider is wired here.
// Without an injected provider the port reports NOT_CONNECTED and returns no results. It never fabricates a source.
//
// Contract for a provider (to be implemented later, behind its own cost decision):
//   provider.search(query: string, options: { maxResults: number }) => Promise<Array<{
//     url, title, publisher, date (YYYY-MM-DD), country, proof_type, snippet?
//   }>>
// Results missing any required field are dropped here, not passed to the model.

export const WEB_PORT_STATUS = Object.freeze({ NOT_CONNECTED: 'NOT_CONNECTED', CONNECTED: 'CONNECTED' });
export const WEB_RESULT_REQUIRED = Object.freeze(['url', 'title', 'publisher', 'date', 'country', 'proof_type']);

const isHttps = (s) => typeof s === 'string' && /^https:\/\/\S+$/.test(s);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** True when a result carries every field a source needs. */
export function isCompleteWebResult(r) {
  if (!r || typeof r !== 'object') return false;
  if (!isHttps(r.url) || !isDate(r.date)) return false;
  return WEB_RESULT_REQUIRED.filter((k) => k !== 'url' && k !== 'date').every((k) => typeof r[k] === 'string' && r[k].trim().length > 0);
}

/**
 * @param {{ provider?: null | { search: Function }, maxResults?: number }} opts
 */
export function createWebResearchPort({ provider = null, maxResults = 10 } = {}) {
  return Object.freeze({
    status() {
      return provider ? WEB_PORT_STATUS.CONNECTED : WEB_PORT_STATUS.NOT_CONNECTED;
    },
    /**
     * @returns {Promise<{ status: string, results: object[], dropped: number, note: string }>}
     */
    async search(query) {
      if (!provider) {
        return { status: WEB_PORT_STATUS.NOT_CONNECTED, results: [], dropped: 0, note: 'Aucun connecteur de recherche Web : aucune source ajoutée.' };
      }
      if (typeof query !== 'string' || query.trim().length < 2) {
        return { status: WEB_PORT_STATUS.CONNECTED, results: [], dropped: 0, note: 'Requête vide refusée.' };
      }
      const raw = await provider.search(query.trim(), { maxResults });
      const list = Array.isArray(raw) ? raw : [];
      const results = list.filter(isCompleteWebResult).slice(0, maxResults);
      return { status: WEB_PORT_STATUS.CONNECTED, results, dropped: list.length - results.length, note: '' };
    },
  });
}
