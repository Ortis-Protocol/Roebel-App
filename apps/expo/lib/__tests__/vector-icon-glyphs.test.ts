import { execFileSync } from 'child_process';
import path from 'path';

describe('vector icon glyphs', () => {
  it('has an SVG path for every icon name the app uses', () => {
    const script = path.join(__dirname, '../../scripts/gen-vector-icons.cjs');
    expect(() => execFileSync('node', [script, '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
