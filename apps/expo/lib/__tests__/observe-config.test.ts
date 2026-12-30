import { readFileSync } from 'fs';
import { join } from 'path';

const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8');

describe('EAS Observe startup configuration', () => {
  // A bare import has no binding, so Metro evaluates it in place even with
  // EXPO_INLINE_REQUIRES=1. `import { x } from` would be deferred to first use.
  it('is loaded by the root layout with a bare import, ahead of all others', () => {
    const imports = read('app/_layout.tsx').match(/^import .*$/gm) ?? [];
    expect(imports[0]).toBe("import '@/lib/observe-config';");
  });

  it('is the only place that calls configure()', () => {
    expect(read('components/consent/ObserveConsentGate.tsx')).not.toMatch(/Observe\.configure\(/);
    expect(read('app/_layout.tsx')).not.toMatch(/Observe\.configure\(/);
  });

  it('keeps the router integration on for every consent value', () => {
    const configure = jest.fn();
    jest.doMock('expo-observe', () => ({ Observe: { configure } }));
    jest.isolateModules(() => {
      const { configureObserve } = require('../observe-config');
      configureObserve(true);
      configureObserve(false);
    });
    expect(configure.mock.calls.map(([c]) => c.dispatchingEnabled)).toEqual([false, true, false]);
    for (const [c] of configure.mock.calls) expect(c.integrations).toEqual({ 'expo-router': true });
  });
});
