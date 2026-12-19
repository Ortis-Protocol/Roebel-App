import { canStillRemind, pickSurvey, pickupDays, pickupTiming, surveyResult, type SurveyRow } from '../assistant/live-cards';

const now = new Date(2026, 11, 19, 14, 0);
const survey = (id: string, state: number, votes = '0'): SurveyRow => ({
  proposal_id: id, blockchain_proposal_id: '1', title: id, summary: null, state,
  for_votes: votes, against_votes: '0', abstain_votes: '0',
});

describe('waste collection', () => {
  it('groups the bins of one day and drops past days', () => {
    expect(
      pickupDays(
        [
          { pickup_date: '2026-12-30', fraction: 'gelbe_tonne' },
          { pickup_date: '2026-12-16', fraction: 'gelbe_tonne' },
          { pickup_date: '2026-12-30', fraction: 'papier' },
        ],
        now,
      ),
    ).toEqual([{ date: '2026-12-30', fractions: ['gelbe_tonne', 'papier'] }]);
  });
  it('says what to do about the date', () => {
    expect(pickupTiming('2026-12-30', now)).toEqual({ headline: 'Abholung in 11 Tagen', detail: 'Mittwoch, 30. Dezember', urgent: false });
    expect(pickupTiming('2026-12-20', now).headline).toBe('Heute Abend rausstellen');
    expect(pickupTiming('2026-12-19', now).headline).toBe('Heute ist Abholung');
  });
  it('offers the reminder only until 19:00 the evening before', () => {
    expect(canStillRemind('2026-12-20', now)).toBe(true);
    expect(canStillRemind('2026-12-20', new Date(2026, 11, 19, 19, 30))).toBe(false);
  });
});

describe('Bürgerumfrage', () => {
  it('prefers an open survey over a newer closed one', () => {
    expect(pickSurvey([survey('new', 4), survey('old', 0)], { new: 4, old: 1 })).toMatchObject({ open: true, row: { proposal_id: 'old' } });
  });
  it('shows the newest when none is open, and never trusts a stored open state', () => {
    expect(pickSurvey([survey('new', 4), survey('old', 1)], {})).toMatchObject({ open: false, state: 4, row: { proposal_id: 'new' } });
    expect(pickSurvey([], {})).toBeNull();
  });
  it('has no result until votes are counted', () => {
    expect(surveyResult(survey('a', 1))).toBeNull();
    expect(surveyResult(survey('a', 4, '8'))).toEqual({ yes: 8, no: 0, abstain: 0, total: 8 });
  });
});
