import { describe, expect, it } from 'vitest';
import fixture from './fixtures/match.json';
import { ECON_STATS, parseMatch, PERF_STATS } from './parse';

const clone = () => structuredClone(fixture);

describe('parseMatch', () => {
  it('parses ranked game', () => {
    const m = parseMatch(clone());
    expect(m).toEqual({
      date: '2026-12-19',
      patch: '16.24',
      blue: { TOP: '266', JUNGLE: '64', MIDDLE: '103', BOTTOM: '22', UTILITY: '412' },
      red: { TOP: '122', JUNGLE: '254', MIDDLE: '238', BOTTOM: '81', UTILITY: '555' },
      blueWin: true,
      minutes: clone().info.gameDuration / 60,
      bans: expect.any(Array),
      jungle: {
        blue: { clear: 62.5, ganks: 2, duels: 1, presence: 0.55, objectives: 6, invade: 8 },
        red: { clear: 58, ganks: 1, duels: 0, presence: 0.4, objectives: 2, invade: 12.5 },
      },
    });
  });

  it('dates the game by its creation, in UTC', () => {
    const d: Record<string, any> = clone();
    d.info.gameCreation = Date.parse('2026-12-20T23:59:59Z'); // termina el 21
    expect(parseMatch(d)!.date).toBe('2026-12-20');
    delete d.info.gameCreation;
    expect(parseMatch(d)).toBeNull();
  });

  it('reads the lane lead at 10 minutes, blue minus red, with the bot lane counted as a pair', () => {
    const d: Record<string, any> = clone();
    const cs: Record<string, number> = { TOP: 80, JUNGLE: 60, MIDDLE: 90, BOTTOM: 85, UTILITY: 10 };
    for (const p of d.info.participants) {
      const own = cs[p.teamPosition]! + (p.teamId === 100 ? 5 : 0);
      p.challenges = { ...p.challenges, [p.teamPosition === 'JUNGLE' ? 'jungleCsBefore10Minutes' : 'laneMinionsFirst10Minutes']: own };
    }
    expect(parseMatch(d)!.lead).toEqual({ TOP: 5, JUNGLE: 5, MIDDLE: 5, BOTTOM: 10, UTILITY: 10 });
    delete d.info.participants[0].challenges.laneMinionsFirst10Minutes;
    delete d.info.participants[0].challenges.jungleCsBefore10Minutes;
    expect(parseMatch(d)!.lead).toBeUndefined();
  });

  it('reads items and per-minute stats of every player', () => {
    const d: Record<string, any> = clone();
    const minutes = d.info.gameDuration / 60;
    for (const p of d.info.participants) {
      Object.assign(p, { item0: 3075, item1: 0, item2: 3075, item3: 1001, item4: 0, item5: 0, item6: 3340 });
      for (const k of PERF_STATS) {
        if (k === 'effectiveHealAndShielding') p.challenges = { ...p.challenges, [k]: minutes * 2 };
        else p[k] = minutes;
      }
    }
    const m = parseMatch(d)!;
    expect(m.players!.red.MIDDLE).toEqual({ items: [3075, 1001], perf: PERF_STATS.map((k) => (k === 'effectiveHealAndShielding' ? 2 : 1)) });
    delete d.info.participants[3].totalHeal;
    expect(parseMatch(d)).not.toHaveProperty('players');
  });

  it('reads the full rune page, the economy and the team objectives, each one optional', () => {
    const d: Record<string, any> = clone();
    for (const p of d.info.participants) {
      Object.assign(p, Object.fromEntries(ECON_STATS.map((k, i) => [k, i])), {
        summoner1Id: 4, summoner2Id: 12,
        perks: { statPerks: { defense: 5001, flex: 5008, offense: 5005 }, styles: [
          { description: 'primaryStyle', style: 8000, selections: [8010, 9111, 9104, 8299].map((perk) => ({ perk })) },
          { description: 'subStyle', style: 8400, selections: [{ perk: 8451 }, { perk: 8444 }] },
        ] },
      });
    }
    for (const t of d.info.teams) t.objectives = { dragon: { first: t.teamId === 100, kills: 3 } };
    const m = parseMatch(d)!;
    expect(m.setup!.red.TOP).toMatchObject({ page: '8010-9111-9104-8299-8444-8451', shards: '5005-5008-5001' });
    expect(m.econ!.blue.TOP).toEqual(ECON_STATS.map((_, i) => i));
    expect(m.objectives).toEqual({ blue: { dragon: { first: true, kills: 3 } }, red: { dragon: { first: false, kills: 3 } } });
    delete d.info.participants[0].goldEarned;
    delete d.info.teams[0].objectives;
    const less = parseMatch(d)!;
    expect(less).not.toHaveProperty('econ');
    expect(less).not.toHaveProperty('objectives');
    expect(less.setup).toEqual(m.setup);
  });

  it('reads the keystone, the secondary tree and the spells whatever key they are on', () => {
    const d: Record<string, any> = clone();
    for (const p of d.info.participants) {
      const blue = p.teamId === 100;
      Object.assign(p, {
        summoner1Id: blue ? 4 : 12, summoner2Id: blue ? 12 : 4,
        perks: { statPerks: {}, styles: [
          { description: 'primaryStyle', style: 8000, selections: [{ perk: 8010 }, { perk: 9111 }] },
          { description: 'subStyle', style: 8400, selections: [{ perk: 8444 }] },
        ] },
      });
    }
    const setup = { runes: '8010|8400', spells: '4|12' };
    expect(parseMatch(d)!.setup!.blue.TOP).toEqual(setup);
    expect(parseMatch(d)!.setup!.red.TOP).toEqual(setup);
    d.info.participants[0].summoner1Id = 0;
    expect(parseMatch(d)).not.toBeNull();
    expect(parseMatch(d)).not.toHaveProperty('setup');
    d.info.participants[0].summoner1Id = 4;
    delete d.info.participants[0].perks;
    expect(parseMatch(d)).not.toHaveProperty('setup');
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
