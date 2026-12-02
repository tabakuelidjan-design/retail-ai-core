// The dictionaries of the Sourcing screens (FR source -> NL / EN; group E: English-source expert screens -> NL), registered once into the Core translation layer.
import { registerRows } from '../core-i18n.js';
import * as a from './i18n-group-a.js';
import * as b from './i18n-group-b.js';
import * as c from './i18n-group-c.js';
import * as d from './i18n-group-d.js';
import * as e from './i18n-group-e.js';

for (const g of [a, b, c, d, e]) registerRows(g.ROWS, g.PATTERNS);
