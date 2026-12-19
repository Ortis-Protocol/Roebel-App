jest.mock('expo-audio', () => ({ useAudioRecorderState: () => ({}) }));
jest.mock('@/context/ThemeContext', () => ({ useTheme: () => ({ variant: 'light' }) }));

import { voiceStrength } from '@/components/chat/ComposerBeam';

describe('voiceStrength', () => {
  it('is a steady glow without a level', () => {
    expect(voiceStrength(undefined)).toBe(0.8);
    expect(voiceStrength(NaN)).toBe(0.8);
  });

  it('rises with the level and stays within 0.3 and 1', () => {
    expect(voiceStrength(-160)).toBeCloseTo(0.3);
    expect(voiceStrength(-55)).toBeCloseTo(0.3);
    expect(voiceStrength(-32.5)).toBeCloseTo(0.65);
    expect(voiceStrength(-10)).toBeCloseTo(1);
    expect(voiceStrength(0)).toBeCloseTo(1);
  });
});
