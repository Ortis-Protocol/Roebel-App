const mockCall = jest.fn();
jest.mock('@/lib/private-api', () => {
  class PrivateApiError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return { callPrivate: (...a: unknown[]) => mockCall(...a), PrivateApiError };
});

import { PrivateApiError } from '@/lib/private-api';
import { formatCouncilDay, loadTownCouncil } from '@/lib/town-council';

const paper = { id: 'p', title: 'T', date: '2026-12-01', url: 'https://x.de' };
const council = { ags: '01053020', next_meeting: null, last_meeting: null, papers: [paper] };

it('loads the council of the given place from its own route', async () => {
  mockCall.mockResolvedValue(council);
  expect(await loadTownCouncil('01053020')).toEqual({ kind: 'ready', data: council });
  expect(mockCall).toHaveBeenCalledWith('council', { ags: '01053020' }, { path: '/api/town-council' });
});

it('shows nothing when the feature is off, nobody is signed in or there is no data', async () => {
  for (const code of ['FEATURE_OFF', 'not_signed_in', 'http_404']) {
    mockCall.mockRejectedValueOnce(new PrivateApiError(code, ''));
    expect(await loadTownCouncil('x')).toEqual({ kind: 'hidden' });
  }
  mockCall.mockResolvedValue({ ...council, papers: [] });
  expect(await loadTownCouncil('x')).toEqual({ kind: 'hidden' });
});

it('offers a retry when the data is busy or the network fails', async () => {
  for (const code of ['BUSY', 'UNAVAILABLE', 'network']) {
    mockCall.mockRejectedValueOnce(new PrivateApiError(code, ''));
    expect(await loadTownCouncil('x')).toEqual({ kind: 'error' });
  }
});

it('names the weekday of the calendar day', () => {
  expect(formatCouncilDay('2026-12-01')).toBe('Di., 01.12.2026');
});
