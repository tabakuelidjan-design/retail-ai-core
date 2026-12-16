// Nordla E-commerce - its own server-side API inside the Core (no Growth service): the catalogue and the sales come from the Shopify rows ALREADY synced
// into Nordla (source.js), the declared inputs from the Core's own volume (inputs-store.js). The Core decides who may call it (module door 'ecommerce'
// in core-pilot/http.js) BEFORE this file runs. Missions and the Market Opportunity agent are Growth functions: they are not here, so a Growth outage
// can only make those two unavailable (the page asks Growth for them only when the person uses them).
import { createEcommerceRoutes } from './routes.js';
import { WRITER_ROLES } from '../../identity/permissions.js';

const growthNotUsed = async () => { throw Object.assign(new Error('missions are a Growth function'), { code: 'GROWTH_FUNCTION' }); };

export function createEcommerceCoreApi({ source, store, merchantId, historyScope, now = () => new Date() }) {
  const routes = createEcommerceRoutes({ source, store, missions: { list: growthNotUsed, create: growthNotUsed }, merchantId, historyScope, writers: new Set(WRITER_ROLES), now });
  return Object.freeze({
    /** The declared inputs of this merchant without any cost: signed by the Core and relayed to Croissance for Market Opportunity (inputs-relay.js). */
    agentInputs: () => routes.agentInputs(),
    /** Derived unit economics (no raw cost) for the experts that may use them: signed with the inputs, same door, same lifetime. */
    economics: () => routes.economics(),
    /** pathname = '/api/growth/ecommerce' (read) or '/api/growth/ecommerce/inputs' (declare): the route names the shared handler already uses. */
    async handle(req, res, { pathname, actor, json, growthLinked = false }) {
      const access = { role: actor?.role ?? null, userId: actor?.userId ?? null };
      return routes(req, res, { pathname, access, canSeeCosts: undefined, json: (r, status, body) => json(r, status, status === 200 && body?.state === 'OK' ? { ...body, role: access.role, growthLinked } : body) });
    },
  });
}
