// `zod` ya configurado. Impórtalo SIEMPRE de aquí y no de 'zod' (lo vigila tests/unit/zod.test.ts).
//
// Por defecto zod prueba si puede compilar los esquemas con `new Function`. La CSP del sitio lo bloquea, como debe ser,
// pero Chrome registra cada intento como una infracción. `jitless` evita la prueba; tiene que ir antes de crear esquemas.
import { z } from 'zod';

z.config({ jitless: true });

export { z };
