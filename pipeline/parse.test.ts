import { describe, expect, it } from 'vitest';
import fixture from './fixtures/match.json';
import { parseMatch } from './parse';

const clone = () => structuredClone(fixture);

describe('parseMatch', () => {
  it('parses ranked game', () => {
    const m = parseMatch(clone());
    expect(m).toEqual({
      patch: '16.24',
      blue: { TOP: '266', JUNGLE: '64', MIDDLE: '103', BOTTOM: '22', UTILITY: '412' },
      red: { TOP: '122', JUNGLE: '254', MIDDLE: '238', BOTTOM: '81', UTILITY: '555' },
      blueWin: true,
      bans: expect.any(Array),
      jungle: {
        blue: { clear: 62.5, ganks: 2, duels: 1, presence: 0.55, objectives: 6, invade: 8 },
        red: { clear: 58, ganks: 1, duels: 0, presence: 0.4, objectives: 2, invade: 12.5 },
      },
    });
  });

  it('keeps the match without jungle stats when any is missing', () => {
    const d: Record<string, any> = clone();
    delete d.info.participants.find((p: any) => p.teamPosition === 'JUNGLE').challenges.soloKills;
    expect(parseMatch(d)).not.toBeNull();
    expect(parseMatch(d)).not.toHaveProperty('jungle');
  });

  it('takes blueWin from team 100', () => {
    const d = clone();
    d.info.participants.forEach((p) => (p.win = p.teamId === 200));
    expect(parseMatch(d)?.blueWin).toBe(false);
  });

  it('rejects non-420 queue', () => {
    const d = clone();
    d.info.queueId = 440;
    expect(parseMatch(d)).toBeNull();
  });

  it('rejects games under 900 s', () => {
    const d = clone();
    d.info.gameDuration = 899;
    expect(parseMatch(d)).toBeNull();
    d.info.gameDuration = 900;
    expect(parseMatch(d)).not.toBeNull();
  });

  it('reads gameDuration as milliseconds without gameEndTimestamp', () => {
    const d: Record<string, any> = clone();
    delete d.info.gameEndTimestamp;
    d.info.gameDuration = 1_800_000;
    expect(parseMatch(d)).not.toBeNull();
    d.info.gameDuration = 899_000;
    expect(parseMatch(d)).toBeNull();
  });

  it('rejects early surrender', () => {
    const d = clone();
    d.info.participants[3]!.gameEndedInEarlySurrender = true;
    expect(parseMatch(d)).toBeNull();
  });

  it('rejects empty or duplicated teamPosition', () => {
    const empty = clone();
    empty.info.participants[2]!.teamPosition = '';
    expect(parseMatch(empty)).toBeNull();
    const dup = clone();
    dup.info.participants[2]!.teamPosition = 'TOP';
    expect(parseMatch(dup)).toBeNull();
  });

  it('drops -1 bans and dedupes bans', () => {
    expect(parseMatch(clone())?.bans.sort()).toEqual(['11', '157', '2', '238', '777', '84', '99']);
  });

  it('returns null for malformed input without throwing', () => {
    expect(parseMatch(null)).toBeNull();
    expect(parseMatch('x')).toBeNull();
    expect(parseMatch({})).toBeNull();
    expect(parseMatch({ info: {} })).toBeNull();
    const few = clone();
    few.info.participants.pop();
    expect(parseMatch(few)).toBeNull();
    const noVersion: Record<string, any> = clone();
    delete noVersion.info.gameVersion;
    expect(parseMatch(noVersion)).toBeNull();
    const badChamp: Record<string, any> = clone();
    badChamp.info.participants[0].championId = 'x';
    expect(parseMatch(badChamp)).toBeNull();
    const noTeams: Record<string, any> = clone();
    delete noTeams.info.teams;
    expect(parseMatch(noTeams)).toBeNull();
  });
});
