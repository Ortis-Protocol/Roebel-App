jest.mock('../signed-request', () => ({ postSigned: jest.fn(), ORG_FUND_SCOPE: 'roebel-orgfund-v1' }));
import { formatEuro, fundCsv, parseEuroInput, type FundEntry } from '../org-fund';

describe('formatEuro', () => {
  it('formats German style with two decimals', () => {
    expect(formatEuro(0)).toBe('0,00 €');
    expect(formatEuro(1234567)).toBe('12.345,67 €');
    expect(formatEuro(-505)).toBe('−5,05 €');
  });
});

describe('parseEuroInput', () => {
  it('reads common ways of typing an amount', () => {
    expect(parseEuroInput('12,50')).toBe(1250);
    expect(parseEuroInput('12.5')).toBe(1250);
    expect(parseEuroInput('1.234,50 €')).toBe(123450);
    expect(parseEuroInput('1.234')).toBe(123400);
    expect(parseEuroInput('40')).toBe(4000);
  });
  it('rejects nonsense', () => {
    expect(parseEuroInput('')).toBeNull();
    expect(parseEuroInput('0')).toBeNull();
    expect(parseEuroInput('abc')).toBeNull();
    expect(parseEuroInput('12,345')).toBeNull();
    expect(parseEuroInput('-5')).toBeNull();
  });
});

describe('fundCsv', () => {
  const entry = (p: Partial<FundEntry>): FundEntry => ({
    id: '1', source: 'manual', kind: 'income', amount_cents: 1000, gross_cents: null, fee_cents: null,
    category: 'Sonstiges', title: 'Kuchen', date: '2026-12-01', note: null, editable: true, ...p,
  });
  it('writes a BOM, German dates, negative expenses and escapes', () => {
    const csv = fundCsv([
      entry({}),
      entry({ kind: 'expense', amount_cents: 250, title: 'Kabel; Stecker', note: 'sagt "hallo"' }),
      entry({ source: 'tickets', gross_cents: 1000, fee_cents: 30, amount_cents: 970, title: 'Ticket' }),
    ]);
    const lines = csv.split('\r\n');
    expect(lines[0].startsWith('\uFEFFDatum;Art;')).toBe(true);
    expect(lines[1]).toBe('01.12.2026;Einnahme;Selbst erfasst;Sonstiges;Kuchen;10,00;;;');
    expect(lines[2]).toBe('01.12.2026;Ausgabe;Selbst erfasst;Sonstiges;"Kabel; Stecker";-2,50;;;"sagt ""hallo"""');
    expect(lines[3]).toBe('01.12.2026;Einnahme;Tickets;Sonstiges;Ticket;9,70;10,00;0,30;');
  });
});
