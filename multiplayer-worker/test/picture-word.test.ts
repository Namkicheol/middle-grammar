import { runInDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { parsePictureWordDeck, pictureWordSettings } from "../src/picture-word-room";
import deck from "./fixtures/picture-word-deck.json";
import type { Env } from "../src/types";

const base = "/api/picture-word/rooms";
const host = { "x-dev-teacher-email": "teacher@example.com" };
const fixtureSecrets = {
  ASSETS: undefined,
  PICTURE_WORD_DECK_JSON: JSON.stringify(deck),
  PICTURE_WORD_DECK_EXTRA_JSON: undefined,
  PICTURE_WORD_DECK_PART_3_JSON: undefined,
  PICTURE_WORD_DECK_PART_4_JSON: undefined,
  PICTURE_WORD_DECK_PART_5_JSON: undefined,
  PICTURE_WORD_DECK_PART_6_JSON: undefined,
};

async function request(path: string, headers: HeadersInit = {}, body?: object, settings: Partial<Env> = {}) {
  const response = await worker.fetch(new Request(`http://127.0.0.1${base}${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body && JSON.stringify(body),
  }), { ...env, ...fixtureSecrets, ...settings } as Env);
  return { status: response.status, data: await response.json<any>() };
}

async function makeRoom(settings: Record<string, unknown> = {}) {
  const created = await request("", host, { rounds: 2, ...settings });
  expect(created.status).toBe(201);
  return `/${created.data.code}`;
}

async function join(room: string, name: string) {
  const result = await request(`${room}/join`, {}, { name });
  expect(result.status).toBe(201);
  return { authorization: `Bearer ${result.data.playerToken}` };
}

const leveledDeck = Array.from({ length: 30 }, (_, index) => {
  const answer = `TEST${String.fromCharCode(65 + Math.floor(index / 26), 65 + index % 26)}`;
  return {
    ...deck[index % deck.length],
    id: `leveled_${index}`,
    level: Math.floor(index / 3) + 1,
    sheet: `assets/leveled_${index}.webp`,
    answer,
    letters: `X${answer}Y`,
  };
});
const leveledSecrets = {
  PICTURE_WORD_DECK_JSON: JSON.stringify(leveledDeck.slice(0, 15)),
  PICTURE_WORD_DECK_EXTRA_JSON: JSON.stringify(leveledDeck.slice(15)),
};

describe("picture word classrooms", () => {
  it("allows up to 20 rounds while limiting rounds to the private deck size", () => {
    expect(pictureWordSettings({}, 20)?.rounds).toBe(5);
    for (const rounds of [3, 5, 8, 12, 16, 20]) {
      expect(pictureWordSettings({ rounds }, 20)?.rounds).toBe(rounds);
    }
    expect(pictureWordSettings({ rounds: 21 }, 20)).toBeNull();
    expect(pictureWordSettings({ rounds: 20 }, 19)).toBeNull();
    expect(pictureWordSettings({ rounds: 3 }, 2)).toBeNull();
  });

  it("validates levels and rejects duplicate IDs, answers or sheets across secrets", () => {
    expect(parsePictureWordDeck(leveledSecrets.PICTURE_WORD_DECK_JSON, leveledSecrets.PICTURE_WORD_DECK_EXTRA_JSON)).toEqual(leveledDeck);
    expect(parsePictureWordDeck(JSON.stringify(deck))).toEqual(deck);
    const parts = Array.from({ length: 6 }, (_, i) => JSON.stringify(leveledDeck.slice(i * 5, i * 5 + 5)));
    expect(parsePictureWordDeck(parts[0], ...parts.slice(1))).toEqual(leveledDeck);
    expect(parsePictureWordDeck(parts[0], ...parts.slice(1), parts[0])).toBeNull();
    for (const field of ["id", "answer", "sheet"] as const) {
      const duplicate = { ...leveledDeck[15], [field]: leveledDeck[0][field] };
      if (field === "answer") duplicate.letters = leveledDeck[0].letters;
      expect(parsePictureWordDeck(leveledSecrets.PICTURE_WORD_DECK_JSON, JSON.stringify([duplicate]))).toBeNull();
    }
    expect(parsePictureWordDeck(JSON.stringify([{ ...deck[0], level: 11 }]))).toBeNull();
    expect(parsePictureWordDeck(JSON.stringify(deck), "not json")).toBeNull();
  });

  it("draws up to three unique puzzles only from the selected level", async () => {
    for (const body of [{ level: 7, rounds: 4 }, { level: 11 }, { level: 7, lesson: true }, { lesson: "true" }]) {
      expect((await request("", host, body, leveledSecrets)).data.error).toBe("INVALID_SETTINGS");
    }
    expect((await request("", host, { level: 7 })).data.error).toBe("DECK_UNAVAILABLE");
    expect((await request("", host, { lesson: true })).data.error).toBe("DECK_UNAVAILABLE");
    const created = await request("", host, { level: 7 }, leveledSecrets);
    expect(created).toMatchObject({ status: 201, data: { settings: { level: 7, rounds: 3, lesson: false }, puzzle: null } });
    const room = `/${created.data.code}`;
    await join(room, "Ray");
    let current = (await request(`${room}/start`, host, {})).data;
    const drawn = [];
    for (let roundNumber = 1; roundNumber <= 3; roundNumber++) {
      expect(current).toMatchObject({ phase: "round", roundNumber, puzzle: { level: 7 } });
      drawn.push(current.puzzle.id);
      expect((await request(`${room}/end-round`, host, { roundNumber })).data.phase).toBe("results");
      current = (await request(`${room}/next`, host, { roundNumber })).data;
    }
    expect(drawn.sort()).toEqual(leveledDeck.filter(({ level }) => level === 7).map(({ id }) => id).sort());
    expect(current.phase).toBe("finished");
  });

  it("runs the five-minute lesson in level order and preserves every 30-second deadline", async () => {
    expect((await request("", host, { lesson: true, hintMode: "auto", hintIntervalSeconds: 30 }, leveledSecrets)).data.error)
      .toBe("INVALID_SETTINGS");
    expect((await request("", host, { lesson: true }, { PICTURE_WORD_DECK_JSON: JSON.stringify(leveledDeck.slice(0, -3)) })).data.error)
      .toBe("DECK_UNAVAILABLE");
    const created = await request("", host, { lesson: true, rounds: 2, roundSeconds: 15, hintMode: "auto", hintIntervalSeconds: 5 }, leveledSecrets);
    expect(created).toMatchObject({
      status: 201,
      data: { settings: { lesson: true, rounds: 10, roundSeconds: 30, hintMode: "auto", hintIntervalSeconds: 5 }, puzzle: null },
    });
    expect(created.data).not.toHaveProperty("puzzles");
    const code = created.data.code;
    const room = `/${code}`;
    const player = await join(room, "Ray");
    const stub = env.PICTURE_WORD_ROOMS.getByName(code);
    let current = (await request(`${room}/start`, host, {})).data;
    let totalRoundTime = 0;
    for (let roundNumber = 1; roundNumber <= 10; roundNumber++) {
      expect(current).toMatchObject({ phase: "round", roundNumber, puzzle: { level: roundNumber } });
      expect(current.deadline - current.serverNow).toBe(30_000);
      totalRoundTime += current.deadline - current.serverNow;
      const guess = await request(`${room}/guess`, player, { answer: current.solution.answer, roundNumber });
      expect(guess.data).toMatchObject({
        phase: "round", deadline: current.deadline, solvedCount: 1, me: { solved: true }, solution: null, leaderboard: null,
      });
      expect(guess.data).not.toHaveProperty("puzzles");
      expect(await request(`${room}/end-round`, host, { roundNumber }))
        .toMatchObject({ status: 409, data: { error: "LESSON_ROUND_TIMED" } });
      expect((await request(`${room}/next`, host, { roundNumber })).data.error).toBe("RESULTS_NOT_READY");

      await runInDurableObject(stub, async (_instance, state) => {
        const record = (await state.storage.get<Record<string, unknown>>("room"))!;
        record.startedAt = Date.now() - 30_001;
        record.deadline = (record.startedAt as number) + 30_000;
        await state.storage.put("room", record);
      });
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      expect((await request(room, player)).data).toMatchObject({
        phase: "results", roundNumber, deadline: null, solution: { answer: current.solution.answer },
      });
      current = (await request(`${room}/next`, host, { roundNumber })).data;
    }
    expect(totalRoundTime).toBe(300_000);
    expect(current).toMatchObject({ phase: "finished", roundNumber: 10 });
  });

  it("avoids already shown puzzles and uses the selected lesson duration", async () => {
    const unseen = leveledDeck.filter((_, i) => i % 3 === 2);
    const history = leveledDeck.filter((_, i) => i % 3 !== 2).map(({ id }) => id);
    for (const duration of [60, 90, 120]) {
      const created = await request("", host, {
        lesson: true, lessonRoundSeconds: duration, seenPuzzleIds: history,
      }, leveledSecrets);
      expect(created).toMatchObject({
        status: 201, data: { settings: { rounds: 10, roundSeconds: duration, lesson: true } },
      });
      const room = `/${created.data.code}`;
      await join(room, "Test");
      const started = await request(`${room}/start`, host, {});
      expect(started.data.puzzle.id).toBe(unseen[0].id);
      expect(started.data.deadline - started.data.serverNow).toBe(duration * 1000);
    }
    expect(pictureWordSettings({ lesson: true, lessonRoundSeconds: 121 }, 30)).toBeNull();
    expect(pictureWordSettings({ lesson: true, lessonRoundSeconds: 29 }, 30)).toBeNull();
  });

  it("can draw a shared solo puzzle at its matching classroom level", async () => {
    const solo = [{ ...deck[0], id: "solo-cover", sheet: "assets/solo-cover.webp", level: 30, answer: "COVER", letters: "XCEVRQO" }];
    const assets = {
      fetch: async (request: Request) => {
        expect(new URL(request.url).pathname).toBe("/picture-word/solo-deck.json");
        return Response.json(solo);
      },
    } as Fetcher;
    const created = await request("", host, {
      level: 10, rounds: 1, seenPuzzleIds: leveledDeck.map(({ id }) => id),
    }, { ...leveledSecrets, ASSETS: assets });
    expect(created.status).toBe(201);
    const room = `/${created.data.code}`;
    const player = await join(room, "Test");
    await request(`${room}/start`, host, {});
    const student = await request(room, player);
    expect(student.data).toMatchObject({
      puzzle: { id: "solo-cover", level: 10, length: 5 },
      solution: null,
    });
    expect(student.data.puzzle).not.toHaveProperty("answer");
  });

  it("handles an absent or invalid classroom secret without providing an answer bank", async () => {
    for (const invalid of [undefined, "not json", "[]", JSON.stringify([{ ...deck[0], letters: "ABCD" }])]) {
      const result = await request("", host, { rounds: 1 }, { PICTURE_WORD_DECK_JSON: invalid });
      expect(result).toMatchObject({ status: 503, data: { error: "DECK_UNAVAILABLE" } });
    }
  });

  it("authorizes controls, gives each player their own progress, and ranks completed rounds", async () => {
    expect((await request("", {}, {})).status).toBe(401);
    expect((await request("", host, { rounds: 500 })).data.error).toBe("INVALID_SETTINGS");
    const room = await makeRoom();
    // Rooms persisted before leveled play have no lesson setting.
    const stub = env.PICTURE_WORD_ROOMS.getByName(room.slice(1));
    await runInDurableObject(stub, async (_instance, state) => {
      const record = (await state.storage.get<{ settings: { lesson?: boolean } }>("room"))!;
      delete record.settings.lesson;
      await state.storage.put("room", record);
    });
    const min = await join(room, "민");
    const ami = await join(room, "Ami");
    expect((await request(`${room}/join`, {}, { name: "Ａｍｉ" })).data.error).toBe("NAME_TAKEN");
    expect((await request(`${room}/start`, { "x-picture-teacher": host["x-dev-teacher-email"] }, {})).status).toBe(401);
    expect((await request(`${room}/start`, { "x-dev-teacher-email": "other@example.com" }, {})).status).toBe(403);

    const first = (await request(`${room}/start`, host, {})).data;
    expect(first).toMatchObject({ role: "teacher", phase: "round", roundNumber: 1, leaderboard: null, me: null, solution: { answer: expect.any(String) } });
    expect(first.settings).not.toHaveProperty("lesson");
    expect(first.puzzle).not.toHaveProperty("level");
    expect(first.puzzle).not.toHaveProperty("answer");
    expect(first.puzzle).not.toHaveProperty("meaning");
    expect((await request(room)).data).toMatchObject({ role: "guest", puzzle: null, players: [], solvedCount: null, solution: null, me: null });
    expect((await request(`${room}/join`, {}, { name: "새 학생" })).data.error).toBe("GAME_STARTED");
    const answer = deck.find((puzzle) => puzzle.id === first.puzzle.id)!.answer.toUpperCase();
    const hint = (await request(`${room}/hint`, host, { roundNumber: 1 })).data;
    expect(hint.puzzle.hint).toBe(answer.slice(0, 1));

    const wrong = (await request(`${room}/guess`, min, { answer: "X".repeat(answer.length), roundNumber: 1 })).data;
    expect(wrong.me).toMatchObject({ solved: false, attempts: 1, score: 0 });
    const correct = (await request(`${room}/guess`, min, { answer: answer.toLowerCase(), roundNumber: 1 })).data;
    expect(correct.me).toMatchObject({ solved: true, attempts: 2, score: 85 });
    expect((await request(`${room}/guess`, min, { answer, roundNumber: 1 })).data.me.score).toBe(85);
    const secondPlayer = (await request(room, ami)).data;
    expect(secondPlayer.me).toEqual({ name: "Ami", score: 0, solved: false, attempts: 0 });
    expect(secondPlayer.leaderboard).toBeNull();
    expect(secondPlayer.solvedCount).toBe(1);
    expect(secondPlayer.solution).toBeNull();
    const result = (await request(`${room}/guess`, ami, { answer, roundNumber: 1 })).data;
    expect(result).toMatchObject({
      phase: "results",
      solution: { answer },
      leaderboard: [{ name: "Ami", score: 90, rank: 1 }, { name: "민", score: 85, rank: 2 }],
    });
    const second = (await request(`${room}/next`, host, { roundNumber: 1 })).data;
    expect(second).toMatchObject({ phase: "round", roundNumber: 2, puzzle: { hint: "" } });
    expect(second.puzzle.id).not.toBe(first.puzzle.id);
    expect((await request(`${room}/guess`, min, { answer, roundNumber: 1 })).data.error).toBe("STALE_ROUND");
    expect((await request(room, min)).data.me).toMatchObject({ solved: false, attempts: 0, score: 85 });
    expect((await request(`${room}/end-round`, min, { roundNumber: 2 })).status).toBe(401);
    expect((await request(`${room}/end-round`, host, { roundNumber: 2 })).data.phase).toBe("results");
  });

  it("calculates scheduled hint steps, closes the timed round, and erases expired state", async () => {
    const room = await makeRoom({ rounds: 1, roundSeconds: 30, hintMode: "auto", hintIntervalSeconds: 5 });
    const player = await join(room, "Sol");
    const initial = (await request(`${room}/start`, host, {})).data;
    expect(initial.puzzle.hint).toBe("");
    expect(initial.deadline - initial.serverNow).toBe(30_000);
    const answer = deck.find((puzzle) => puzzle.id === initial.puzzle.id)!.answer.toUpperCase();
    expect((await request(`${room}/hint`, host, {})).data.error).toBe("MANUAL_HINT_DISABLED");

    const stub = env.PICTURE_WORD_ROOMS.getByName(room.slice(1));
    const readState = (callback: (storage: DurableObjectStorage) => Promise<void>) =>
      runInDurableObject(stub, async (_instance, state) => callback(state.storage));
    await readState(async (storage) => {
      const record = (await storage.get<Record<string, unknown>>("room"))!;
      record.startedAt = Date.now() - 11_000;
      await storage.put("room", record);
    });
    expect((await request(room, player)).data.puzzle.hint).toBe(answer.slice(0, 2));

    await readState(async (storage) => {
      const record = (await storage.get<Record<string, unknown>>("room"))!;
      record.startedAt = Date.now() - 31_000;
      record.deadline = Date.now() - 1_000;
      await storage.put("room", record);
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const results = (await request(room, player)).data;
    expect(results).toMatchObject({ phase: "results", deadline: null, solution: { answer } });
    expect(results.puzzle.hint).toBe(answer.slice(0, -1));
    expect((await request(`${room}/guess`, player, { answer })).data.error).toBe("ROUND_NOT_ACTIVE");
    expect((await request(`${room}/next`, host, { roundNumber: 1 })).data.phase).toBe("finished");

    await readState(async (storage) => {
      const record = (await storage.get<Record<string, unknown>>("room"))!;
      record.expiresAt = Date.now() - 1;
      await storage.put("room", record);
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await request(room, player)).status).toBe(404);
    await readState(async (storage) => expect(await storage.get("room")).toBeUndefined());
  });
});
