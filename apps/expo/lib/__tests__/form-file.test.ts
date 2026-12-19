import { convertFormDataAsync } from 'expo/src/winter/fetch/convertFormData';
import { formFile } from '../form-file';

jest.mock('expo-file-system', () => ({
  File: class {
    constructor(private uri: string) {}
    async bytes() {
      return new TextEncoder().encode(`inhalt von ${this.uri}`);
    }
  },
}));

// Only what Expo's converter reads from React Native's FormData.
const formWith = (part: unknown) => ({ entries: () => [['audio', part]] }) as unknown as FormData;

describe('formFile', () => {
  it('is sent by the real Expo fetch converter with name, type and content', async () => {
    const { body } = await convertFormDataAsync(formWith(formFile('file:///d.wav', 'd.wav', 'audio/wav')), 'grenze');
    const text = new TextDecoder().decode(body);
    expect(text).toContain('name="audio"; filename="d.wav"');
    expect(text).toContain('content-type: audio/wav');
    expect(text).toContain('inhalt von file:///d.wav');
  });

  it('replaces the React Native shape, which that converter rejects', async () => {
    await expect(convertFormDataAsync(formWith({ uri: 'file:///d.wav', name: 'd.wav', type: 'audio/wav' }))).rejects.toThrow(
      'Unsupported FormDataPart',
    );
  });
});
