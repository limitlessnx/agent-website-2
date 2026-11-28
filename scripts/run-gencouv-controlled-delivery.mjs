import { build } from 'esbuild';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

if (process.env.GENCOUV_CONTROLLED_DELIVERY === '1') {
  assert.equal(process.env.VERCEL_ENV, 'production');
  assert.equal(process.env.VERCEL_PROJECT_ID, 'prj_FrGwJ3CASajEO9GKOqbrE5QDDA3T');
  await build({
    entryPoints: ['scripts/gencouv-controlled-delivery.ts'],
    outfile: '.next/gencouv-controlled-delivery.cjs',
    bundle: true, platform: 'node', format: 'cjs', packages: 'external',
    plugins: [{
      name: 'server-script',
      setup(builder) {
        builder.onResolve({ filter: /^server-only$/ }, () => ({ path: 'server-only', namespace: 'server-script' }));
        builder.onLoad({ filter: /.*/, namespace: 'server-script' }, () => ({ contents: '', loader: 'js' }));
      },
    }],
  });
  const { runControlledDelivery } = createRequire(import.meta.url)('../.next/gencouv-controlled-delivery.cjs');
  await runControlledDelivery();
}
