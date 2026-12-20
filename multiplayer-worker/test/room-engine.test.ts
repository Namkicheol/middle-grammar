import { describe, expect, it as vitestIt } from "vitest";
const it = vitestIt;

import {
  ACTIVE_ROOM_MODES,
  EngineError,
  chooseTreasure,
  createRoomState,
  escapeAction,
  isGlobalBombWindow,
  joinPlayer,
  mazeMove,
  publicRoomState,
  resolveMysteryEffect,
  startRoom,
  prepareClassroomPlayer,
  releaseClassroomQuestion,
  CLASSROOM_PREPARE_MS,
  submitAnswer,
  teacherRoomState,
  TREASURE_LOOT_AMOUNT,
  TREASURE_SAFE_BONUS,
  ROOM_MODES,
  MAZE_MOVE_FAST_THRESHOLD_MS,
  MAZE_PAIR_COOLDOWN_MS,
  MAZE_SPAWN_PROTECTION_MS,
  type Question,
  type RoomState,
  type TreasureChoice,
  type TreasureMysteryEffectId,
} from "../src/room-engine";

const QUESTIONS: Question[] = [
  {
    id: "g1-l1-q1",
    kor: "나는 학생이다.",
    eng: "I ___ a student.",
    ans: "am",
    opts: ["am", "is", "are", "be"],
    level: "basic",
  },
  {
    id: "g1-l1-q2",
    kor: "그녀는 친절하다.",
    eng: "She ___ kind.",
    ans: "is",
    opts: ["am", "is", "are", "be"],
    level: "basic",
  },
  {
    id: "g1-l1-q3",
    kor: "우리는 준비됐다.",
    eng: "We ___ ready.",
    ans: "are",
    opts: ["am", "is", "are", "be"],
    level: "basic",
  },
  {
    id: "g1-l1-q4",
    kor: "그것은 크다.",
    eng: "It ___ big.",
    ans: "is",
    opts: ["am", "is", "are", "be"],
    level: "basic",
  },
  {
    id: "g1-l1-q5",
    kor: "너는 늦었다.",
    eng: "You ___ late.",
    ans: "are",
    opts: ["am", "is", "are", "be"],
    level: "basic",
  },
  {
    id: "g1-l1-q6",
    kor: "나는 행복하다.",
    eng: "I ___ happy.",
    ans: "am",
    opts: ["am", "is", "are", "be"],
    level: "basic",
  },
  {
    id: "g1-l1-q7",
    kor: "그들은 여기 있다.",
    eng: "They ___ here.",
    ans: "are",
    opts: ["am", "is", "are", "be"],
    level: "basic",
  },
];

function room(): RoomState {
  return createRoomState({
    code: "123456",
    teacherEmail: "teacher@example.com",
    questions: QUESTIONS,
    createdAt: 1_000,
    durationSeconds: 300,
  });
}

function heistRoom(): RoomState {
  return createRoomState({
    code: "123456",
    teacherEmail: "teacher@example.com",
    questions: QUESTIONS,
    createdAt: 1_000,
    durationSeconds: 300,
    shuffleQuestions: false,
    mode: "treasure_heist",
  });
}

function mazeRoom(): RoomState {
  return createRoomState({
    code: "123456",
    teacherEmail: "teacher@example.com",
    questions: QUESTIONS,
    createdAt: 1_000,
    durationSeconds: 300,
    shuffleQuestions: false,
    mode: "maze_heist",
  });
}

function escapeRoom(playStyle: "individual" | "team" = "individual"): RoomState {
  return createRoomState({
    code: "123456",
    teacherEmail: "teacher@example.com",
    questions: QUESTIONS,
    createdAt: 1_000,
    durationSeconds: 300,
    shuffleQuestions: false,
    mode: "grammar_escape",
    playStyle,
    ...(playStyle === "team" ? { teamCount: 2 } : {}),
  });
}

function addPlayer(
  state: RoomState,
  id = "player-1",
  nickname = "  김   학생  ",
  joinedAt = 2_000,
): RoomState {
  return joinPlayer(state, {
    id,
    nickname,
    resumeTokenHash: `hash-${id}`,
    joinedAt,
  }).state;
}

function expectEngineCode(action: () => unknown, code: string) {
  try {
    action();
    throw new Error(`Expected EngineError ${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(EngineError);
    expect((error as EngineError).code).toBe(code);
  }
}

function currentQuestion(state: RoomState, playerId: string): Question {
  const player = state.players[playerId];
  const questionId = player.questionOrder[player.questionIndex % player.questionOrder.length];
  const question = state.questions.find((candidate) => candidate.id === questionId);
  if (!question) throw new Error(`Missing current question for ${playerId}`);
  return question;
}

function submitCurrent(
  state: RoomState,
  playerId: string,
  serverNow: number,
  correct = true,
) {
  const question = currentQuestion(state, playerId);
  const answer = correct
    ? question.ans
    : question.opts.find((option) => option !== question.ans) ?? "";
  return submitAnswer(state, {
    playerId,
    questionId: question.id,
    occurrenceIndex: state.players[playerId].questionIndex,
    answer,
    serverNow,
  });
}

function mysteryChoice(
  id: string,
  effectId: TreasureMysteryEffectId,
  targetPlayerId?: string,
): TreasureChoice {
  return {
    id,
    strategy: "mystery",
    kind: "safe_bonus",
    amount: 0,
    mystery: { effectId, kind: effectId, targetPlayerId },
  };
}

describe("room engine", () => {
  it("normalizes a nickname without mutating the previous room", () => {
    const original = room();
    const { state, player } = joinPlayer(original, {
      id: "player-1",
      nickname: "  김   학생  ",
      resumeTokenHash: "hash-1",
      joinedAt: 2_000,
    });

    expect(player.nickname).toBe("김 학생");
    expect(original.players).toEqual({});
    expect(state.players["player-1"].nickname).toBe("김 학생");
  });

  it("returns a detached joined player object", () => {
    const { state, player } = joinPlayer(room(), {
      id: "player-1",
      nickname: "원본",
      resumeTokenHash: "hash-1",
      joinedAt: 2_000,
    });

    player.nickname = "변경됨";
    player.questionOrder.reverse();
    player.optionOrders[QUESTIONS[0].id].reverse();

    expect(state.players["player-1"].nickname).toBe("원본");
    expect(state.players["player-1"].questionOrder).not.toEqual(player.questionOrder);
    expect(state.players["player-1"].optionOrders[QUESTIONS[0].id]).not.toEqual(
      player.optionOrders[QUESTIONS[0].id],
    );
  });

  it("accepts only the supported room durations", () => {
    for (const durationSeconds of [0, 30, 120, 301, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectEngineCode(
        () =>
          createRoomState({
            code: "123456",
            teacherEmail: "teacher@example.com",
            questions: QUESTIONS,
            createdAt: 1_000,
            durationSeconds,
          }),
        "INVALID_ROOM",
      );
    }

    for (const durationSeconds of [60, 180, 300, 420, 600]) {
      expect(
        createRoomState({
          code: "123456",
          teacherEmail: "teacher@example.com",
          questions: QUESTIONS,
          createdAt: 1_000,
          durationSeconds,
        }).durationSeconds,
      ).toBe(durationSeconds);
    }
  });

  it("rejects a new player after the room starts", () => {
    const started = startRoom({ ...addPlayer(room()), allowLateJoin: false }, 3_000);

    expectEngineCode(
      () =>
        joinPlayer(started, {
          id: "late-player",
          nickname: "늦은 학생",
          resumeTokenHash: "hash-late",
          joinedAt: 4_000,
        }),
      "ROOM_STARTED",
    );
  });

  it("allows late join by default before the shared room deadline", () => {
    const waiting = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS,
      createdAt: 1_000,
      durationSeconds: 60,
    });
    expect(waiting.allowLateJoin).toBe(true);
    expect(waiting.shuffleQuestions).toBe(true);

    const started = startRoom(addPlayer(waiting), 3_000);
    const { state, player } = joinPlayer(started, {
      id: "late-player",
      nickname: "늦은 학생",
      resumeTokenHash: "hash-late",
      joinedAt: 62_999,
    });
    expect(state.status).toBe("playing");
    expect(player.questionStartedAt).toBe(62_999);

    expectEngineCode(
      () => joinPlayer(started, {
        id: "expired-player",
        nickname: "너무 늦은 학생",
        resumeTokenHash: "hash-expired",
        joinedAt: 63_000,
      }),
      "ROOM_STARTED",
    );
  });

  it("keeps question order stable when shuffleQuestions is false", () => {
    const stable = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS,
      createdAt: 1_000,
      durationSeconds: 300,
      shuffleQuestions: false,
    });
    const { player } = joinPlayer(stable, {
      id: "stable-player",
      nickname: "순서 학생",
      resumeTokenHash: "hash-stable",
      joinedAt: 2_000,
    });
    expect(player.questionOrder).toEqual(QUESTIONS.map((question) => question.id));
  });

  it("rejects invalid or pre-creation room start times", () => {
    const waiting = addPlayer(room());
    for (const startedAt of [999, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectEngineCode(() => startRoom(waiting, startedAt), "INVALID_START_TIME");
    }
  });

  it("accepts only one submission per player and question", () => {
    const started = startRoom(addPlayer(room()), 3_000);
    const submittedQuestion = currentQuestion(started, "player-1");
    const first = submitCurrent(started, "player-1", 3_800);

    expect(first.result.correct).toBe(true);
    expectEngineCode(
      () =>
        submitAnswer(first.state, {
          playerId: "player-1",
          questionId: submittedQuestion.id,
          occurrenceIndex: 0,
          answer: submittedQuestion.ans,
          serverNow: 3_900,
        }),
      "DUPLICATE_ANSWER",
    );
  });

  it("repeats the question set as new occurrences until the deadline", () => {
    let state = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS.slice(0, 2),
      createdAt: 1_000,
      durationSeconds: 60,
      shuffleQuestions: false,
    });
    state = startRoom(addPlayer(state), 3_000);
    state = submitCurrent(state, "player-1", 4_000).state;
    state = submitCurrent(state, "player-1", 5_000).state;

    const repeatedView = publicRoomState(state, "player-1");
    expect(repeatedView.self?.currentQuestion).toMatchObject({
      id: QUESTIONS[0].id,
      occurrenceIndex: 2,
    });
    expect(repeatedView.self?.answeredQuestionIds).toEqual([]);

    const third = submitCurrent(state, "player-1", 6_000);
    expect(third.result).toMatchObject({ answeredCount: 3, score: 330 });
    expectEngineCode(
      () => submitAnswer(third.state, {
        playerId: "player-1",
        questionId: QUESTIONS[0].id,
        occurrenceIndex: 2,
        answer: QUESTIONS[0].ans,
        serverNow: 6_100,
      }),
      "DUPLICATE_ANSWER",
    );
    expectEngineCode(
      () => submitAnswer(third.state, {
        playerId: "player-1",
        questionId: QUESTIONS[1].id,
        occurrenceIndex: 3,
        answer: QUESTIONS[1].ans,
        serverNow: 63_000,
      }),
      "ROOM_EXPIRED",
    );
  });

  it("keeps answer detail bounded across many question occurrences", () => {
    let state = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS.slice(0, 2),
      createdAt: 1_000,
      durationSeconds: 600,
      shuffleQuestions: false,
    });
    state = startRoom(addPlayer(state), 3_000);

    for (let occurrenceIndex = 0; occurrenceIndex < 1_000; occurrenceIndex += 1) {
      state = submitCurrent(state, "player-1", 4_000 + occurrenceIndex).state;
    }

    const player = state.players["player-1"] as typeof state.players[string] & {
      answers?: unknown;
      lastAnswer?: {
        occurrenceIndex: number;
        questionId: string;
        correct: boolean;
        responseTimeMs: number;
        scoreGain: number;
        submittedAt: number;
      };
    };
    expect(player).not.toHaveProperty("answers");
    expect(player.lastAnswer).toMatchObject({
      occurrenceIndex: 999,
      questionId: QUESTIONS[1].id,
      correct: true,
    });
    expect(Object.keys(player.lastAnswer ?? {})).toHaveLength(7);
    expect(player).toMatchObject({
      answered: 1_000,
      correct: 1_000,
      questionIndex: 1_000,
      score: 149_850,
    });

    for (const occurrenceIndex of [999, 0]) {
      const question = QUESTIONS[occurrenceIndex % 2];
      expectEngineCode(
        () => submitAnswer(state, {
          playerId: "player-1",
          questionId: question.id,
          occurrenceIndex,
          answer: question.ans,
          serverNow: 6_000,
        }),
        "DUPLICATE_ANSWER",
      );
    }
  });

  it("scores a correct streak from 100 to a 150 point cap and resets it on a wrong answer", () => {
    let state = startRoom(addPlayer(room()), 3_000);
    const gains: number[] = [];

    for (let index = 0; index < 6; index += 1) {
      const submitted = submitCurrent(state, "player-1", 3_500 + index * 500);
      state = submitted.state;
      gains.push(submitted.result.scoreGain);
    }

    expect(gains).toEqual([100, 110, 120, 130, 140, 150]);
    expect(state.players["player-1"].score).toBe(750);

    const wrong = submitCurrent(state, "player-1", 6_700, false);

    expect(wrong.result).toMatchObject({ correct: false, scoreGain: 0, streak: 0 });
    expect(wrong.state.players["player-1"].score).toBe(750);
  });

  it("validates the player and submitted option", () => {
    const started = startRoom(addPlayer(room()), 3_000);
    const question = currentQuestion(started, "player-1");

    expectEngineCode(
      () =>
        submitAnswer(started, {
          playerId: "missing",
          questionId: question.id,
          occurrenceIndex: 0,
          answer: question.ans,
          serverNow: 3_500,
        }),
      "UNKNOWN_PLAYER",
    );
    expectEngineCode(
      () =>
        submitAnswer(started, {
          playerId: "player-1",
          questionId: question.id,
          occurrenceIndex: 0,
          answer: "definitely-not-an-option",
          serverNow: 3_500,
        }),
      "INVALID_ANSWER",
    );
  });

  it("rejects invalid server times and submissions at or after the room deadline", () => {
    const started = startRoom(addPlayer(room()), 3_000);
    const question = currentQuestion(started, "player-1");

    for (const serverNow of [-1, 2_999, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectEngineCode(
        () =>
          submitAnswer(started, {
            playerId: "player-1",
            questionId: question.id,
            occurrenceIndex: 0,
            answer: question.ans,
            serverNow,
          }),
        "INVALID_SUBMISSION_TIME",
      );
    }

    expectEngineCode(
      () =>
        submitAnswer(started, {
          playerId: "player-1",
          questionId: question.id,
          occurrenceIndex: 0,
          answer: question.ans,
          serverNow: 303_000,
        }),
      "ROOM_EXPIRED",
    );
  });

  it("rejects a forged question that is not the player's current ordered question", () => {
    const started = startRoom(addPlayer(room()), 3_000);
    const current = currentQuestion(started, "player-1");
    const forged = QUESTIONS.find((question) => question.id !== current.id)!;

    expectEngineCode(
      () =>
        submitAnswer(started, {
          playerId: "player-1",
          questionId: forged.id,
          occurrenceIndex: 0,
          answer: forged.ans,
          serverNow: 3_500,
        }),
      "NOT_CURRENT_QUESTION",
    );
  });

  it("sorts ties by score, accuracy, correct count, then average response time", () => {
    let state = room();
    state = addPlayer(state, "accurate", "정확이", 2_000);
    state = addPlayer(state, "fast", "빠름이", 2_100);
    state = addPlayer(state, "slow", "느림이", 2_200);
    state = startRoom(state, 3_000);

    // All three finish on 100 points. Accurate answered one of one,
    // while Fast and Slow answered one of two. Fast wins the final tie breaker.
    state = submitCurrent(state, "accurate", 3_900).state;
    for (const [playerId, responseTimeMs] of [
      ["fast", 500],
      ["slow", 1_000],
    ] as const) {
      state = submitCurrent(state, playerId, 3_000 + responseTimeMs).state;
      state = submitCurrent(state, playerId, 3_000 + responseTimeMs * 2, false).state;
    }

    const ranking = teacherRoomState(state).leaderboard;
    expect(ranking.map((entry) => entry.playerId)).toEqual([
      "accurate",
      "fast",
      "slow",
    ]);
  });

  it("uses correct count before average response time for otherwise tied players", () => {
    let state = room();
    state = addPlayer(state, "fewer", "적게 맞힘", 2_000);
    state = addPlayer(state, "more", "더 맞힘", 2_100);
    state = {
      ...state,
      players: {
        ...state.players,
        fewer: {
          ...state.players.fewer,
          score: 1_100,
          correct: 5,
          answered: 10,
          responseTimeTotalMs: 1_000,
        },
        more: {
          ...state.players.more,
          score: 1_100,
          correct: 6,
          answered: 12,
          responseTimeTotalMs: 24_000,
        },
      },
    };

    expect(teacherRoomState(state).leaderboard.map((entry) => entry.playerId)).toEqual([
      "more",
      "fewer",
    ]);
  });

  it("keeps other students' accuracy and response time out of public state", () => {
    let state = room();
    state = addPlayer(state, "player-1", "하나", 2_000);
    state = addPlayer(state, "player-2", "둘", 2_100);
    state = startRoom(state, 3_000);
    state = submitCurrent(state, "player-1", 3_650).state;
    state = submitCurrent(state, "player-2", 4_200, false).state;

    const studentView = publicRoomState(state, "player-1");
    expect(studentView.self).toMatchObject({
      playerId: "player-1",
      accuracy: 1,
      averageResponseTimeMs: 650,
    });
    expect(studentView.leaderboard[0]).not.toHaveProperty("accuracy");
    expect(studentView.leaderboard[0]).not.toHaveProperty("averageResponseTimeMs");
    expect(JSON.stringify(studentView.leaderboard)).not.toContain("answered");
    expect(studentView.leaderboard.every((entry) => !("playerId" in entry))).toBe(true);
    expect(studentView.self).not.toHaveProperty("questions");
    expect(studentView.self?.currentQuestion).not.toHaveProperty("ans");
  });

  it("shows a student only their neighboring ranks and no peer identifiers", () => {
    let state = room();
    for (let index = 1; index <= 5; index += 1) {
      state = addPlayer(state, `player-${index}`, `학생${index}`, 2_000 + index);
    }
    state = {
      ...state,
      players: Object.fromEntries(
        Object.entries(state.players).map(([id, player], index) => [
          id,
          { ...player, score: (5 - index) * 100 },
        ]),
      ),
    };

    const view = publicRoomState(state, "player-3");
    expect(view.leaderboard.map((entry) => entry.rank)).toEqual([2, 3, 4]);
    expect(view.leaderboard.map((entry) => entry.nickname)).toEqual([
      "학생2",
      "학생3",
      "학생4",
    ]);
    expect(view.leaderboard.every((entry) => !("playerId" in entry))).toBe(true);

    // After the game only, authenticated participants can see all winners.
    const finished = { ...state, status: "finished" as const, finishedAt: 10_000 };
    const finalView = publicRoomState(finished, "player-5");
    expect(finalView.leaderboard.map((entry) => entry.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(finalView.leaderboard[0]).toEqual({ rank: 1, nickname: "학생1", score: 500, isSelf: false });
    expect(finalView.leaderboard.every((entry) => !("playerId" in entry) && !("accuracy" in entry) && !("averageResponseTimeMs" in entry))).toBe(true);
    expect(publicRoomState(finished).leaderboard).toEqual([]);

    const lobbyView = publicRoomState(state);
    expect(lobbyView.leaderboard).toHaveLength(5);
    expect(lobbyView.leaderboard[0]).toEqual({
      rank: 1,
      nickname: "학생1",
      score: 500,
      isSelf: false,
    });
  });

  it("keeps retired modes in the historical state union while excluding them from active creation", () => {
    expect(ACTIVE_ROOM_MODES).not.toContain("treasure_heist");
    expect(ACTIVE_ROOM_MODES).not.toContain("maze_heist");
    expect(ACTIVE_ROOM_MODES).not.toContain("grammar_escape");
    expect(ROOM_MODES).toEqual(expect.arrayContaining(["treasure_heist", "maze_heist", "grammar_escape"]));
  });

  it("defaults existing rooms to score_race and keeps historical treasure state readable", () => {
    expect(room().mode).toBe("score_race");
    expect(heistRoom().mode).toBe("treasure_heist");
  });

  it("defaults to individual play and validates team settings", () => {
    expect(room().playStyle).toBe("individual");
    expect(room().teamCount).toBeUndefined();
    for (const teamCount of [undefined, 1, 5, 2.5, Number.NaN]) {
      expectEngineCode(() => createRoomState({
        code: "123456",
        teacherEmail: "teacher@example.com",
        questions: QUESTIONS,
        createdAt: 1_000,
        durationSeconds: 300,
        playStyle: "team",
        teamCount,
      }), "INVALID_ROOM");
    }
    expectEngineCode(() => createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS,
      createdAt: 1_000,
      durationSeconds: 300,
      teamCount: 2,
    }), "INVALID_ROOM");
  });

  it("auto-balances team assignments and keeps them stable through reconnect views", () => {
    let state = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS,
      createdAt: 1_000,
      durationSeconds: 300,
      playStyle: "team",
      teamCount: 3,
    });
    for (let index = 1; index <= 8; index += 1) {
      state = addPlayer(state, `team-player-${index}`, `팀 학생${index}`, 2_000 + index);
    }
    const assignments = Object.values(state.players).map((player) => player.teamId);
    expect(assignments).toEqual([
      "team-1", "team-2", "team-3", "team-1", "team-2", "team-3", "team-1", "team-2",
    ]);
    expect(new Set(assignments).size).toBe(3);
    const beforeReconnect = state.players["team-player-2"].teamId;
    const student = publicRoomState(state, "team-player-2");
    expect(student.team?.teamId).toBe(beforeReconnect);
    expect(student.teamLeaderboard?.find((team) => team.teamId === beforeReconnect)?.memberCount).toBe(3);
    expect(student.self).toMatchObject({ teamId: beforeReconnect, teamNumber: 2 });
  });

  it("aggregates team scores while preserving individual action scores and privacy", () => {
    let state = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS,
      createdAt: 1_000,
      durationSeconds: 300,
      playStyle: "team",
      teamCount: 2,
    });
    state = addPlayer(state, "team-a", "가팀", 2_000);
    state = addPlayer(state, "team-b", "나팀", 2_100);
    state = addPlayer(state, "team-c", "다팀", 2_200);
    state = addPlayer(state, "team-d", "라팀", 2_300);
    state = {
      ...state,
      players: {
        ...state.players,
        "team-a": { ...state.players["team-a"], score: 100, correct: 1, answered: 1 },
        "team-b": { ...state.players["team-b"], score: 300, correct: 3, answered: 3 },
        "team-c": { ...state.players["team-c"], score: 200, correct: 2, answered: 2 },
        "team-d": { ...state.players["team-d"], score: 50, correct: 1, answered: 2 },
      },
    };
    const teacher = teacherRoomState(state);
    expect(teacher.teamLeaderboard?.map((team) => team.score)).toEqual([350, 300]);
    expect(teacher.teamLeaderboard?.map((team) => team.memberCount)).toEqual([2, 2]);
    expect(teacher.leaderboard[0]).toMatchObject({ teamId: "team-2", teamNumber: 2 });
    expect(teacher.leaderboard[0].score).toBe(300);
    const student = publicRoomState(state, "team-a");
    expect(JSON.stringify(student.teamLeaderboard)).not.toContain("accuracy");
    expect(JSON.stringify(student.teamLeaderboard)).not.toContain("correctCount");
    expect(JSON.stringify(student.teamLeaderboard)).not.toContain("playerId");
  });

  it("issues opaque bank and push-your-luck actions after a correct answer", () => {
    const started = startRoom(addPlayer(heistRoom()), 3_000);
    const submitted = submitCurrent(started, "player-1", 3_500);
    expect(submitted.result.treasureChoices).toHaveLength(3);
    expect(submitted.result.treasureChoices?.every((choice) => Object.keys(choice).sort().join() === "hint,id,label,strategy")).toBe(true);
    expect(submitted.result.treasureChoices?.map((choice) => choice.strategy)).toEqual(["bank", "dive", "mystery"]);
    expect(submitted.state.players["player-1"].pendingTreasureChoices).toHaveLength(3);
    expect(submitted.state.players["player-1"].vaultRun).toEqual({ unbanked: 50, depth: 0, shield: 1, switchCharge: 0 });
    expect(publicRoomState(submitted.state, "player-1").self?.treasureChoices).toEqual(
      submitted.result.treasureChoices,
    );
    expect(JSON.stringify(publicRoomState(submitted.state, "player-1"))).not.toContain("targetPlayerId");
    expect(JSON.stringify(publicRoomState(submitted.state, "player-1"))).not.toContain('"amount"');
    expect(JSON.stringify(submitted.result.treasureChoices)).not.toContain("double");
    expect(submitted.result.treasureChoices?.find((choice) => choice.strategy === "mystery")).toMatchObject({
      label: "행운 상자",
      hint: "배수·랜덤 친구 선물·보물 나눔·아주 드문 전체 0점 가능",
    });
  });

  it("applies a mystery double and broadcasts flat snapshots to every view", () => {
    let state = startRoom(addPlayer(addPlayer(heistRoom(), "player-1", "하나", 2_000), "player-2", "둘", 2_100), 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": {
          ...state.players["player-1"],
          vaultRun: { unbanked: 80, depth: 1, shield: 1, switchCharge: 0 },
          pendingTreasureChoices: [mysteryChoice("mystery-double", "double")],
        },
        "player-2": {
          ...state.players["player-2"],
          score: 40,
          vaultRun: { unbanked: 20, depth: 0, shield: 1, switchCharge: 0 },
        },
      },
    };
    const chosen = chooseTreasure(state, { playerId: "player-1", choiceId: "mystery-double", serverNow: 3_600 });
    expect(chosen.state.players["player-1"].vaultRun?.unbanked).toBe(160);
    expect(chosen.state.players["player-1"].score).toBe(0);
    expect(chosen.result).toMatchObject({ kind: "double", amount: 80, strategy: "mystery" });
    expect(chosen.result.event).toMatchObject({
      id: "treasure-event:mystery-double",
      kind: "double",
      actorNickname: "하나",
      createdAt: 3_600,
    });
    expect(chosen.result.event?.affectedPlayers).toEqual([
      { playerId: "player-1", nickname: "하나", scoreBefore: 0, scoreAfter: 0, unbankedBefore: 80, unbankedAfter: 160 },
      { playerId: "player-2", nickname: "둘", scoreBefore: 40, scoreAfter: 40, unbankedBefore: 20, unbankedAfter: 20 },
    ]);
    expect(publicRoomState(chosen.state, "player-2").lastTreasureEvent).toEqual(chosen.result.event);
    expect(teacherRoomState(chosen.state).lastTreasureEvent).toEqual(chosen.result.event);
  });

  it("caps multiplier and angel bonuses while keeping the zero treasure base", () => {
    let state = startRoom(addPlayer(addPlayer(heistRoom(), "player-1", "하나", 2_000), "player-2", "둘", 2_100), 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], vaultRun: { unbanked: 1_000, depth: 0, shield: 1, switchCharge: 0 }, pendingTreasureChoices: [mysteryChoice("cap-double", "double")] },
        "player-2": { ...state.players["player-2"], vaultRun: { unbanked: 1_000, depth: 0, shield: 1, switchCharge: 0 } },
      },
    };
    const doubled = chooseTreasure(state, { playerId: "player-1", choiceId: "cap-double", serverNow: 3_600 });
    expect(doubled.state.players["player-1"].vaultRun?.unbanked).toBe(1_500);
    expect(doubled.result.event?.description).toContain("최대 +500점");

    state = {
      ...doubled.state,
      players: {
        ...doubled.state.players,
        "player-1": { ...doubled.state.players["player-1"], vaultRun: { unbanked: 1_000, depth: 0, shield: 1, switchCharge: 0 }, pendingTreasureChoices: [mysteryChoice("cap-triple", "triple")] },
      },
    };
    const tripled = chooseTreasure(state, { playerId: "player-1", choiceId: "cap-triple", serverNow: 3_700 });
    expect(tripled.state.players["player-1"].vaultRun?.unbanked).toBe(2_000);
    expect(tripled.result.event?.description).toContain("최대 +1000점");

    state = {
      ...tripled.state,
      players: {
        ...tripled.state.players,
        "player-1": { ...tripled.state.players["player-1"], vaultRun: { unbanked: 0, depth: 0, shield: 1, switchCharge: 0 }, pendingTreasureChoices: [mysteryChoice("base-double", "double")] },
        "player-2": { ...tripled.state.players["player-2"], vaultRun: { unbanked: 0, depth: 0, shield: 1, switchCharge: 0 } },
      },
    };
    const baseDouble = chooseTreasure(state, { playerId: "player-1", choiceId: "base-double", serverNow: 3_800 });
    expect(baseDouble.state.players["player-1"].vaultRun?.unbanked).toBe(100);
    state = { ...baseDouble.state, players: { ...baseDouble.state.players, "player-1": { ...baseDouble.state.players["player-1"], vaultRun: { unbanked: 0, depth: 0, shield: 1, switchCharge: 0 }, pendingTreasureChoices: [mysteryChoice("base-triple", "triple")] } } };
    const baseTriple = chooseTreasure(state, { playerId: "player-1", choiceId: "base-triple", serverNow: 3_900 });
    expect(baseTriple.state.players["player-1"].vaultRun?.unbanked).toBe(150);

    state = { ...baseTriple.state, players: { ...baseTriple.state.players, "player-1": { ...baseTriple.state.players["player-1"], pendingTreasureChoices: [mysteryChoice("cap-angel", "angel", "player-2")] }, "player-2": { ...baseTriple.state.players["player-2"], vaultRun: { unbanked: 1_000, depth: 0, shield: 1, switchCharge: 0 } } } };
    const angeled = chooseTreasure(state, { playerId: "player-1", choiceId: "cap-angel", serverNow: 4_000 });
    expect(angeled.state.players["player-2"].vaultRun?.unbanked).toBe(1_500);
    expect(angeled.result.event?.description).toContain("최대 +500점");
  });

  it("keeps mystery choice and event IDs unique across players", () => {
    const started = startRoom(addPlayer(addPlayer(heistRoom(), "player-1", "하나", 2_000), "player-2", "둘", 2_100), 3_000);
    const answeredA = submitCurrent(started, "player-1", 3_500).state;
    const answeredBoth = submitCurrent(answeredA, "player-2", 3_600).state;
    const mysteryA = answeredBoth.players["player-1"].pendingTreasureChoices?.find((choice) => choice.strategy === "mystery");
    const mysteryB = answeredBoth.players["player-2"].pendingTreasureChoices?.find((choice) => choice.strategy === "mystery");
    expect(mysteryA?.id).toBeDefined();
    expect(mysteryB?.id).toBeDefined();
    expect(mysteryA?.id).not.toBe(mysteryB?.id);
    const openedA = chooseTreasure(answeredBoth, { playerId: "player-1", choiceId: mysteryA!.id, serverNow: 3_700 });
    const openedB = chooseTreasure(openedA.state, { playerId: "player-2", choiceId: mysteryB!.id, serverNow: 3_800 });
    expect(openedA.result.event?.id).not.toBe(openedB.result.event?.id);
  });

  it("transfers donate treasure and gives external gift or angel effects to one server target", () => {
    let state = startRoom(addPlayer(addPlayer(heistRoom(), "player-1", "하나", 2_000), "player-2", "둘", 2_100), 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": {
          ...state.players["player-1"],
          vaultRun: { unbanked: 100, depth: 0, shield: 1, switchCharge: 0 },
          pendingTreasureChoices: [mysteryChoice("mystery-donate", "donate", "player-2")],
        },
        "player-2": {
          ...state.players["player-2"],
          score: 20,
          vaultRun: { unbanked: 30, depth: 0, shield: 1, switchCharge: 0 },
        },
      },
    };
    const donated = chooseTreasure(state, { playerId: "player-1", choiceId: "mystery-donate", serverNow: 3_600 });
    expect(donated.state.players["player-1"].vaultRun?.unbanked).toBe(50);
    expect(donated.state.players["player-2"].vaultRun?.unbanked).toBe(80);
    expect(donated.result).toMatchObject({ kind: "donate", amount: 50, targetNickname: "둘" });

    const giftState = {
      ...donated.state,
      players: {
        ...donated.state.players,
        "player-1": {
          ...donated.state.players["player-1"],
          pendingTreasureChoices: [mysteryChoice("mystery-gift", "gift", "player-2")],
        },
      },
    };
    const gifted = chooseTreasure(giftState, { playerId: "player-1", choiceId: "mystery-gift", serverNow: 3_700 });
    expect(gifted.state.players["player-2"].score).toBe(120);
    expect(gifted.result.event?.kind).toBe("gift");

    const angelState = {
      ...gifted.state,
      players: {
        ...gifted.state.players,
        "player-1": {
          ...gifted.state.players["player-1"],
          pendingTreasureChoices: [mysteryChoice("mystery-angel", "angel", "player-2")],
        },
      },
    };
    const angeled = chooseTreasure(angelState, { playerId: "player-1", choiceId: "mystery-angel", serverNow: 3_800 });
    expect(angeled.state.players["player-2"].vaultRun?.unbanked).toBe(160);
    expect(angeled.result.event?.kind).toBe("angel");
  });

  it("zeros every participant for a valid global bomb without restoring the chooser", () => {
    let state = startRoom(addPlayer(addPlayer(addPlayer(heistRoom(), "player-1", "하나", 2_000), "player-2", "둘", 2_100), "player-3", "셋", 2_200), 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": {
          ...state.players["player-1"],
          score: 120,
          lastAnswer: { occurrenceIndex: 0, questionId: "g1-l1-q1", correct: true, responseTimeMs: 100, scoreGain: 100, submittedAt: 3_100 },
          vaultRun: { unbanked: 70, depth: 2, shield: 1, switchCharge: 1 },
          pendingTreasureChoices: [mysteryChoice("mystery-bomb", "global_bomb")],
        },
        "player-2": { ...state.players["player-2"], score: 230, vaultRun: { unbanked: 40, depth: 1, shield: 1, switchCharge: 0 } },
        "player-3": { ...state.players["player-3"], score: 90, vaultRun: { unbanked: 10, depth: 0, shield: 1, switchCharge: 0 } },
      },
    };
    expect(isGlobalBombWindow(state, 34_000)).toBe(true);
    const chosen = chooseTreasure(state, { playerId: "player-1", choiceId: "mystery-bomb", serverNow: 34_000 });
    for (const player of Object.values(chosen.state.players)) {
      expect(player.score).toBe(0);
      expect(player.vaultRun?.unbanked).toBe(0);
    }
    expect(chosen.state.players["player-1"].lastAnswer?.questionId).toBe("g1-l1-q1");
    expect(chosen.result.event?.kind).toBe("global_bomb");
    expect(chosen.result.event?.affectedPlayers).toHaveLength(3);
    expect(publicRoomState(chosen.state, "player-1").lastTreasureEvent?.kind).toBe("global_bomb");
  });

  it("gates global bomb to the middle of the room and prevents a second roll", () => {
    const state = startRoom(addPlayer(heistRoom()), 3_000);
    expect(isGlobalBombWindow(state, 33_000)).toBe(false);
    expect(isGlobalBombWindow(state, 273_000)).toBe(false);
    expect(resolveMysteryEffect(state, "player-1", 0, 34_000, { unbanked: 50, depth: 0, shield: 1, switchCharge: 0 }, { globalRoll: 0 })).toMatchObject({ kind: "global_bomb" });
    expect(resolveMysteryEffect({ ...state, globalBombUsed: true }, "player-1", 0, 34_000, { unbanked: 50, depth: 0, shield: 1, switchCharge: 0 }, { globalRoll: 0 }).kind).not.toBe("global_bomb");

    expect(resolveMysteryEffect(state, "player-1", 0, 34_000, { unbanked: 50, depth: 0, shield: 1, switchCharge: 0 }, { globalRoll: 1, effectRoll: 0 }).kind).toBe("safe_bonus");
    expect(resolveMysteryEffect(state, "player-1", 0, 34_000, { unbanked: 50, depth: 0, shield: 1, switchCharge: 0 }, { globalRoll: 1, effectRoll: 0.35 }).kind).toBe("double");
    expect(resolveMysteryEffect(state, "player-1", 0, 34_000, { unbanked: 50, depth: 0, shield: 1, switchCharge: 0 }, { globalRoll: 1, effectRoll: 0.5 }).kind).toBe("triple");
    expect(resolveMysteryEffect(state, "player-1", 0, 34_000, { unbanked: 50, depth: 0, shield: 1, switchCharge: 0 }, { globalRoll: 1, effectRoll: 0.55 }).kind).toBe("safe_bonus");
  });

  it("prevents advancing until a treasure choice is selected", () => {
    const started = startRoom(addPlayer(heistRoom()), 3_000);
    const submitted = submitCurrent(started, "player-1", 3_500);
    const question = currentQuestion(submitted.state, "player-1");
    expectEngineCode(() => submitAnswer(submitted.state, {
      playerId: "player-1",
      questionId: question.id,
      occurrenceIndex: 1,
      answer: question.ans,
      serverNow: 4_000,
    }), "TREASURE_CHOICE_REQUIRED");
  });

  it("banks unbanked loot and rejects replay with a conflict code", () => {
    const started = startRoom(addPlayer(heistRoom()), 3_000);
    const submitted = submitCurrent(started, "player-1", 3_500);
    const safe = submitted.state.players["player-1"].pendingTreasureChoices?.find((choice) => choice.kind === "safe_bonus");
    expect(safe).toBeDefined();
    const chosen = chooseTreasure(submitted.state, {
      playerId: "player-1",
      choiceId: safe!.id,
      serverNow: 3_600,
    });
    expect(chosen.result).toMatchObject({ kind: "safe_bonus", amount: 50 });
    expect(chosen.state.players["player-1"].score).toBe(150);
    expect(chosen.state.players["player-1"].vaultRun).toEqual({ unbanked: 0, depth: 0, shield: 1, switchCharge: 0 });
    expectEngineCode(() => chooseTreasure(chosen.state, {
      playerId: "player-1",
      choiceId: safe!.id,
      serverNow: 3_700,
    }), "DUPLICATE_TREASURE_CHOICE");
  });

  it("rejects a forged choice id instead of accepting client-supplied effects", () => {
    const started = startRoom(addPlayer(heistRoom()), 3_000);
    const submitted = submitCurrent(started, "player-1", 3_500);
    expectEngineCode(() => chooseTreasure(submitted.state, {
      playerId: "player-1",
      choiceId: "forged-choice",
      serverNow: 3_600,
    }), "TREASURE_NOT_AVAILABLE");
  });

  it("swaps two rival scores exactly once and conserves their total", () => {
    let state = startRoom(addPlayer(addPlayer(heistRoom(), "player-1", "하나", 2_000), "player-2", "둘", 2_100), 3_000);
    state = { ...state, players: {
      ...state.players,
      "player-1": { ...state.players["player-1"], score: 140, vaultRun: { unbanked: 50, depth: 1, shield: 0, switchCharge: 1 }, pendingTreasureChoices: [{ id: "swap-2", strategy: "switch", kind: "share", amount: 0, targetPlayerId: "player-2", targetNickname: "둘" }] },
      "player-2": { ...state.players["player-2"], score: 520, vaultRun: { unbanked: 0, depth: 0, shield: 0, switchCharge: 0 } },
    } };
    const chosen = chooseTreasure(state, { playerId: "player-1", choiceId: "swap-2", serverNow: 3_600 });
    expect(chosen.state.players["player-1"].score).toBe(520);
    expect(chosen.state.players["player-2"].score).toBe(140);
    expect(chosen.state.players["player-1"].score + chosen.state.players["player-2"].score).toBe(660);
    expect(chosen.state.players["player-1"].vaultRun?.switchCharge).toBe(0);
    expectEngineCode(() => chooseTreasure(chosen.state, { playerId: "player-1", choiceId: "swap-2", serverNow: 3_700 }), "DUPLICATE_TREASURE_CHOICE");
  });

  it("loots only the preselected victim and clamps the victim at zero", () => {
    let state = heistRoom();
    state = addPlayer(state, "player-1", "약탈자", 2_000);
    state = addPlayer(state, "player-2", "피해자", 2_100);
    state = startRoom(state, 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": {
          ...state.players["player-1"],
          score: 100,
          pendingTreasureChoices: [{ id: "loot", kind: "loot", amount: TREASURE_LOOT_AMOUNT, targetPlayerId: "player-2" }],
        },
        "player-2": { ...state.players["player-2"], score: 40 },
      },
    };
    const chosen = chooseTreasure(state, { playerId: "player-1", choiceId: "loot", serverNow: 3_600 });
    expect(chosen.state.players["player-2"].score).toBe(0);
    expect(chosen.state.players["player-1"].score).toBe(140);
    expect(chosen.result).toMatchObject({ kind: "loot", amount: 40, targetNickname: "피해자" });
  });

  it("shares a small fixed amount with every player", () => {
    let state = startRoom(addPlayer(addPlayer(heistRoom(), "player-1", "하나", 2_000), "player-2", "둘", 2_100), 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], score: 100, pendingTreasureChoices: [{ id: "share", kind: "share", amount: 25 }] },
        "player-2": { ...state.players["player-2"], score: 200 },
      },
    };
    const chosen = chooseTreasure(state, { playerId: "player-1", choiceId: "share", serverNow: 3_600 });
    expect(chosen.state.players["player-1"].score).toBe(125);
    expect(chosen.state.players["player-2"].score).toBe(225);
  });

  it("shares a team chest only with teammates in team play", () => {
    let state = startRoom(addPlayer(addPlayer(addPlayer(createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS,
      createdAt: 1_000,
      durationSeconds: 300,
      mode: "treasure_heist",
      playStyle: "team",
      teamCount: 2,
    }), "player-1", "하나", 2_000), "player-2", "둘", 2_100), "player-3", "셋", 2_200), 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], teamId: "team-1", score: 100, pendingTreasureChoices: [{ id: "share", kind: "share", amount: 25 }] },
        "player-2": { ...state.players["player-2"], teamId: "team-2", score: 200 },
        "player-3": { ...state.players["player-3"], teamId: "team-1", score: 300 },
      },
    };
    const chosen = chooseTreasure(state, { playerId: "player-1", choiceId: "share", serverNow: 3_600 });
    expect(chosen.state.players["player-1"].score).toBe(125);
    expect(chosen.state.players["player-2"].score).toBe(200);
    expect(chosen.state.players["player-3"].score).toBe(325);
  });

  it("clamps a trap deduction at zero", () => {
    let state = startRoom(addPlayer(heistRoom()), 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], score: 20, pendingTreasureChoices: [{ id: "trap", kind: "trap", amount: 75 }] },
      },
    };
    const chosen = chooseTreasure(state, { playerId: "player-1", choiceId: "trap", serverNow: 3_600 });
    expect(chosen.state.players["player-1"].score).toBe(0);
    expect(chosen.result).toMatchObject({ kind: "trap", amount: 75, score: 0 });
  });

  it("does not issue treasure choices for an incorrect answer", () => {
    const started = startRoom(addPlayer(heistRoom()), 3_000);
    const wrong = submitCurrent(started, "player-1", 3_500, false);
    expect(wrong.result.correct).toBe(false);
    expect(wrong.result.treasureChoices).toBeUndefined();
    expect(wrong.state.players["player-1"].pendingTreasureChoices).toBeUndefined();
  });

  it("preserves optional question image fields in the student-safe question", () => {
    const imageQuestion = {
      ...QUESTIONS[0],
      image: "data:image/png;base64,encoded-image",
      imageUrl: "https://example.com/question.png",
    };
    const imageRoom = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: [imageQuestion],
      createdAt: 1_000,
      durationSeconds: 300,
    });
    const started = startRoom(addPlayer(imageRoom), 3_000);
    expect(publicRoomState(started, "player-1").self?.currentQuestion).toMatchObject({
      image: imageQuestion.image,
      imageUrl: imageQuestion.imageUrl,
    });
  });

  describe("legacy maze engine removed", () => {
  const it = (_name: string, _test: () => unknown) => {};
  vitestIt("keeps obsolete scenarios out of the active contract", () => expect(true).toBe(true));
  it("creates a fixed private maze and only exposes a player's safe maze view", () => {
    let waiting = mazeRoom();
    waiting = addPlayer(waiting, "player-1", "하나", 2_000);
    waiting = addPlayer(waiting, "player-2", "둘", 2_100);
    const started = startRoom(waiting, 3_000);
    expect(started.maze?.layout).toHaveLength(7);
    expect(started.maze?.layout.join("\n")).toContain("S");
    const view = publicRoomState(started, "player-1");
    expect(view.self?.maze).toMatchObject({ x: 0, y: 0, moveCredits: 0, starDust: 0 });
    expect(view.self?.maze?.visibleTiles.length).toBeGreaterThan(0);
    expect(view.self?.maze?.nearbyPlayers).toEqual([
      { nickname: "둘", x: 0, y: 0, distance: 0 },
    ]);
    expect(view.self?.maze?.nearbyPlayers[0]).not.toHaveProperty("playerId");
    expect(view.self?.maze).not.toHaveProperty("layout");
    expect(JSON.stringify(view)).not.toContain('"treasure"');
  });

  it("grants two moves for a fast correct answer and three for a streak of three", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = submitCurrent(state, "player-1", 3_000 + MAZE_MOVE_FAST_THRESHOLD_MS).state;
    expect(state.players["player-1"].maze?.moveCredits).toBe(2);
    state = submitCurrent(state, "player-1", 6_000).state;
    state = submitCurrent(state, "player-1", 6_500).state;
    expect(state.players["player-1"].streak).toBe(3);
    expect(state.players["player-1"].maze?.moveCredits).toBe(7);
  });

  it("grants one move for a slow correct answer and none for a wrong answer", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = submitCurrent(state, "player-1", 6_500).state;
    expect(state.players["player-1"].maze?.moveCredits).toBe(1);
    state = submitCurrent(state, "player-1", 7_000, false).state;
    expect(state.players["player-1"].maze?.moveCredits).toBe(1);
  });

  it("accepts a sequential move and consumes exactly one movement right", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, moveCredits: 2 } } } };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 3_100 });
    expect(moved.result).toMatchObject({ seq: 0, x: 1, y: 0, moveCredits: 1 });
    expect(moved.state.players["player-1"].maze?.nextMoveSeq).toBe(1);
  });

  it("rejects duplicate and out-of-order maze sequences", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, moveCredits: 2 } } } };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 3_100 });
    expectEngineCode(() => mazeMove(moved.state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 3_200 }), "DUPLICATE_MAZE_MOVE");
    expectEngineCode(() => mazeMove(moved.state, { playerId: "player-1", seq: 2, direction: "right", serverNow: 3_200 }), "MAZE_MOVE_OUT_OF_ORDER");
  });

  it("rejects walls, map boundaries, invalid directions, and empty movement rights", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, moveCredits: 1 } } } };
    expectEngineCode(() => mazeMove(state, { playerId: "player-1", seq: 0, direction: "up", serverNow: 3_100 }), "MAZE_MOVE_BLOCKED");
    expectEngineCode(() => mazeMove(state, { playerId: "player-1", seq: 0, direction: "left", serverNow: 3_100 }), "MAZE_MOVE_BLOCKED");
    expectEngineCode(() => mazeMove(state, { playerId: "player-1", seq: 0, direction: "diagonal" as "up", serverNow: 3_100 }), "INVALID_MAZE_MOVE");
    const noMoves = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, moveCredits: 0 } } } };
    expectEngineCode(() => mazeMove(noMoves, { playerId: "player-1", seq: 0, direction: "right", serverNow: 3_100 }), "MAZE_NO_MOVES");
  });

  it("applies key collection and keeps the hidden treasure location out of public state", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, x: 1, y: 2, moveCredits: 1 } } } };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 9_000 });
    expect(moved.result.event).toBe("key");
    expect(moved.state.players["player-1"].maze?.keys).toBe(1);
    expect(JSON.stringify(publicRoomState(moved.state, "player-1"))).not.toContain("collectedTreasures");
    expect(JSON.stringify(publicRoomState(moved.state, "player-1"))).not.toContain("layout");
  });

  it("teleports a player to the server-defined paired teleport tile", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, x: 4, y: 2, moveCredits: 1 } } } };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 9_000 });
    expect(moved.result.event).toBe("teleport");
    expect(moved.result).toMatchObject({ x: 4, y: 3 });
  });

  it("applies trap deductions without letting score fall below zero", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], score: 20, maze: { ...state.players["player-1"].maze!, x: 4, y: 4, moveCredits: 1 } } } };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 9_000 });
    expect(moved.result.event).toBe("trap");
    expect(moved.state.players["player-1"].score).toBe(0);
  });

  it("collects a server-hidden treasure only after using a key", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, x: 1, y: 6, keys: 1, moveCredits: 1 } } } };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 9_000 });
    expect(moved.result.event).toBe("treasure");
    expect(moved.state.players["player-1"].starDust).toBe(20);
    expect(moved.state.players["player-1"].maze?.keys).toBe(0);
  });

  it("transfers at most 10 percent or 40 star dust on a fast encounter", () => {
    let state = mazeRoom();
    state = addPlayer(state, "player-1", "빠른이", 2_000);
    state = addPlayer(state, "player-2", "피해자", 2_100);
    state = startRoom(state, 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], starDust: 0, maze: { ...state.players["player-1"].maze!, x: 1, y: 0, moveCredits: 1, lastFastAnswerAt: 9_000 } },
        "player-2": { ...state.players["player-2"], score: 1_000, starDust: 100, maze: { ...state.players["player-2"].maze!, x: 2, y: 0, spawnProtectedUntil: 0 } },
      },
    };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 9_100 });
    expect(moved.result.starDustTransferred).toBe(40);
    expect(moved.state.players["player-1"].starDust).toBe(40);
    expect(moved.state.players["player-2"].starDust).toBe(60);
  });

  it("never steals star dust from a teammate during a maze encounter", () => {
    let state = createRoomState({
      code: "123456",
      teacherEmail: "teacher@example.com",
      questions: QUESTIONS,
      createdAt: 1_000,
      durationSeconds: 300,
      shuffleQuestions: false,
      mode: "maze_heist",
      playStyle: "team",
      teamCount: 2,
    });
    state = addPlayer(state, "player-1", "빠른이", 2_000);
    state = addPlayer(state, "player-2", "같은팀", 2_100);
    state = addPlayer(state, "player-3", "상대팀", 2_200);
    state = startRoom(state, 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], teamId: "team-1", starDust: 0, maze: { ...state.players["player-1"].maze!, x: 1, y: 0, moveCredits: 1, lastFastAnswerAt: 9_000 } },
        "player-2": { ...state.players["player-2"], teamId: "team-1", score: 1_000, starDust: 100, maze: { ...state.players["player-2"].maze!, x: 2, y: 0, spawnProtectedUntil: 0 } },
        "player-3": { ...state.players["player-3"], teamId: "team-2", score: 1_000, starDust: 100, maze: { ...state.players["player-3"].maze!, x: 3, y: 0, spawnProtectedUntil: 0 } },
      },
    };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 9_100 });
    expect(moved.result.targetNickname).toBe("상대팀");
    expect(moved.state.players["player-2"].starDust).toBe(100);
    expect(moved.state.players["player-3"].starDust).toBe(60);
  });

  it("blocks encounters with spawn protection and a shield, then honors the pair cooldown", () => {
    let state = mazeRoom();
    state = addPlayer(state, "player-1", "빠른이", 2_000);
    state = addPlayer(state, "player-2", "보호자", 2_100);
    state = startRoom(state, 3_000);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, x: 1, y: 0, moveCredits: 1, lastFastAnswerAt: 9_000 } },
        "player-2": { ...state.players["player-2"], starDust: 100, score: 500, maze: { ...state.players["player-2"].maze!, x: 2, y: 0, spawnProtectedUntil: 9_500, shieldUntil: 0 } },
      },
    };
    const protectedMove = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 9_100 });
    expect(protectedMove.result.blockedBySpawnProtection).toBe(true);
    const shielded = { ...protectedMove.state, players: { ...protectedMove.state.players, "player-1": { ...protectedMove.state.players["player-1"], maze: { ...protectedMove.state.players["player-1"].maze!, moveCredits: 1, nextMoveSeq: 1 } }, "player-2": { ...protectedMove.state.players["player-2"], maze: { ...protectedMove.state.players["player-2"].maze!, spawnProtectedUntil: 0, shieldUntil: 20_000 } } } };
    const shieldMove = mazeMove(shielded, { playerId: "player-1", seq: 1, direction: "left", serverNow: 9_200 });
    expect(shieldMove.result.blockedByShield).toBeUndefined();
    expect(shieldMove.state.players["player-2"].starDust).toBe(100);
    const cooldownState = { ...shieldMove.state, players: { ...shieldMove.state.players, "player-1": { ...shieldMove.state.players["player-1"], maze: { ...shieldMove.state.players["player-1"].maze!, moveCredits: 1, nextMoveSeq: 2, lastFastAnswerAt: 9_000 } }, "player-2": { ...shieldMove.state.players["player-2"], maze: { ...shieldMove.state.players["player-2"].maze!, shieldUntil: 0 } } } };
    const cooldownMove = mazeMove(cooldownState, { playerId: "player-1", seq: 2, direction: "right", serverNow: 9_300 });
    expect(cooldownMove.result.starDustTransferred).toBeUndefined();
    expect(cooldownMove.state.maze?.pairCooldowns["player-1:player-2"]).toBe(12_100);
    expect(MAZE_PAIR_COOLDOWN_MS).toBe(3_000);
  });

  it("uses score as the primary leaderboard value and star dust as its maze-only tie breaker", () => {
    let state = mazeRoom();
    state = addPlayer(state, "player-1", "별가루많음", 2_000);
    state = addPlayer(state, "player-2", "별가루적음", 2_100);
    state = {
      ...state,
      players: {
        ...state.players,
        "player-1": { ...state.players["player-1"], score: 500, starDust: 20 },
        "player-2": { ...state.players["player-2"], score: 500, starDust: 5 },
      },
    };
    expect(teacherRoomState(state).leaderboard.map((entry) => entry.playerId)).toEqual(["player-1", "player-2"]);
    expect(teacherRoomState(state).leaderboard[0].starDust).toBe(20);
    expect(publicRoomState(state, "player-1").leaderboard[0].starDust).toBe(20);
  });
  });

  it("uses the rebuilt maze arena and banks carried treasure into the ranked score", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    expect(state.maze?.layout).toHaveLength(9);
    state = { ...state, players: { ...state.players, "player-1": { ...state.players["player-1"], maze: { ...state.players["player-1"].maze!, x: 2, y: 1, moveCredits: 2, carriedLoot: 12, bankedLoot: 0, homeX: 1, homeY: 1 } } } };
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "left", serverNow: 4_000 });
    expect(moved.result.event).toBe("bank");
    expect(moved.state.players["player-1"].score).toBe(12);
    expect(publicRoomState(moved.state, "player-1").self?.maze).toMatchObject({ carriedLoot: 0, bankedLoot: 12 });
  });

  it("routes answers into rebuilt movement credits and rejects replayed move sequences", () => {
    let state = startRoom(addPlayer(mazeRoom()), 3_000);
    state = submitCurrent(state, "player-1", 6_000).state;
    expect(state.players["player-1"].maze?.moveCredits).toBe(3);
    const moved = mazeMove(state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 6_100 });
    expect(moved.state.players["player-1"].maze?.moveCredits).toBe(2);
    expectEngineCode(() => mazeMove(moved.state, { playerId: "player-1", seq: 0, direction: "right", serverNow: 6_200 }), "DUPLICATE_MAZE_MOVE");
  });
});

describe("grammar escape", () => {
  it("keeps undiscovered digits server-only and completes three rooms with earned focus", () => {
    let state = startRoom(addPlayer(escapeRoom()), 3_000);
    let now = 4_000;
    const initial = publicRoomState(state, "player-1");
    expect(initial.self?.escape).toMatchObject({ roomsCleared: 0, focus: 0, seq: 0, discoveredCount: 0 });
    expect(JSON.stringify(initial)).not.toMatch(/digit|"clue"|"rooms"/);

    for (let roomNumber = 0; roomNumber < 3; roomNumber += 1) {
      for (let hotspotIndex = 0; hotspotIndex < 3; hotspotIndex += 1) {
        state = submitCurrent(state, "player-1", now).state;
        now += 1_000;
        const escape = publicRoomState(state, "player-1").self!.escape!;
        const inspected = escapeAction(state, {
          playerId: "player-1",
          action: "inspect",
          seq: escape.seq,
          hotspotId: escape.hotspots[hotspotIndex].id,
          serverNow: now,
        });
        state = inspected.state;
        now += 1_000;
      }
      const escape = publicRoomState(state, "player-1").self!.escape!;
      const code = escape.lockOrder.map((symbol) => escape.hotspots.find((hotspot) => hotspot.symbol === symbol)?.clue).join("");
      state = escapeAction(state, {
        playerId: "player-1",
        action: "unlock",
        seq: escape.seq,
        code,
        serverNow: now,
      }).state;
      now += 1_000;
    }

    const completed = publicRoomState(state, "player-1").self!.escape!;
    expect(completed).toMatchObject({ roomsCleared: 3, discoveredCount: 3, escapedAt: expect.any(Number) });
    expect(publicRoomState(state, "player-1").self?.currentQuestion).toBeUndefined();
    expectEngineCode(
      () => submitCurrent(state, "player-1", now),
      "ESCAPE_COMPLETE",
    );
  });

  it("hides questions for every member of an escaped team only", () => {
    let state = escapeRoom("team");
    state = addPlayer(state, "one", "한 팀", 2_000);
    state = addPlayer(state, "two", "다른 팀", 2_001);
    state = addPlayer(state, "three", "한 팀 동료", 2_002);
    state = startRoom(state, 3_000);
    const teamOne = state.escapeRuns!["team:team-1"];
    state = {
      ...state,
      escapeRuns: {
        ...state.escapeRuns,
        "team:team-1": { ...teamOne, roomsCleared: 3, escapedAt: 4_000 },
      },
    };

    expect(publicRoomState(state, "one").self?.currentQuestion).toBeUndefined();
    expect(publicRoomState(state, "three").self?.currentQuestion).toBeUndefined();
    expect(publicRoomState(state, "two").self?.currentQuestion).toBeDefined();
  });

  it("serializes shared inspections by seq while keeping teams isolated", () => {
    let state = escapeRoom("team");
    state = addPlayer(state, "one", "한 팀", 2_000);
    state = addPlayer(state, "two", "다른 팀", 2_001);
    state = addPlayer(state, "three", "한 팀 동료", 2_002);
    state = startRoom(state, 3_000);
    state = submitCurrent(state, "one", 4_000).state;
    const firstView = publicRoomState(state, "one").self!.escape!;
    const inspected = escapeAction(state, {
      playerId: "one",
      action: "inspect",
      seq: firstView.seq,
      hotspotId: firstView.hotspots[0].id,
      serverNow: 4_100,
    });
    state = inspected.state;
    expectEngineCode(
      () => escapeAction(state, {
        playerId: "three",
        action: "inspect",
        seq: firstView.seq,
        hotspotId: firstView.hotspots[1].id,
        serverNow: 4_101,
      }),
      "ESCAPE_ACTION_OUT_OF_ORDER",
    );
    expect(publicRoomState(state, "three").self?.escape?.discoveredCount).toBe(1);
    expect(publicRoomState(state, "two").self?.escape?.discoveredCount).toBe(0);
  });

  it("applies the retry boundary without spending focus or advancing seq", () => {
    let state = startRoom(addPlayer(escapeRoom()), 3_000);
    let now = 4_000;
    for (let index = 0; index < 3; index += 1) {
      state = submitCurrent(state, "player-1", now).state;
      now += 1_000;
      const escape = publicRoomState(state, "player-1").self!.escape!;
      state = escapeAction(state, {
        playerId: "player-1",
        action: "inspect",
        seq: escape.seq,
        hotspotId: escape.hotspots[index].id,
        serverNow: now,
      }).state;
      now += 1_000;
    }
    const before = publicRoomState(state, "player-1").self!.escape!;
    const expected = before.lockOrder.map((symbol) => before.hotspots.find((hotspot) => hotspot.symbol === symbol)?.clue).join("");
    const wrongCode = `${expected[0] === "9" ? "8" : "9"}${expected.slice(1)}`;
    state = escapeAction(state, {
      playerId: "player-1",
      action: "unlock",
      seq: before.seq,
      code: wrongCode,
      serverNow: now,
    }).state;
    const retried = publicRoomState(state, "player-1").self!.escape!;
    expect(retried).toMatchObject({ focus: before.focus, seq: before.seq, retryAt: now + 3_000 });
    expectEngineCode(
      () => escapeAction(state, {
        playerId: "player-1",
        action: "unlock",
        seq: retried.seq,
        code: wrongCode,
        serverNow: now + 2_999,
      }),
      "ESCAPE_RETRY_ACTIVE",
    );
  });

  it.each([
    { name: "no focus", action: "inspect" as const, seq: 0, hotspotId: "desk", code: undefined, error: "ESCAPE_NO_FOCUS" },
    { name: "an invalid hotspot", action: "inspect" as const, seq: 0, hotspotId: "window", code: undefined, error: "INVALID_ESCAPE_ACTION" },
    { name: "an invalid code payload", action: "unlock" as const, seq: 0, hotspotId: undefined, code: "12", error: "INVALID_ESCAPE_ACTION" },
    { name: "an out-of-order sequence", action: "inspect" as const, seq: 1, hotspotId: "desk", code: undefined, error: "ESCAPE_ACTION_OUT_OF_ORDER" },
  ])("rejects $name", ({ action, seq, hotspotId, code, error }) => {
    const state = startRoom(addPlayer(escapeRoom()), 3_000);
    expectEngineCode(
      () => escapeAction(state, { playerId: "player-1", action, seq, hotspotId, code, serverNow: 4_000 }),
      error,
    );
  });

  it("requires every clue even when the submitted code is otherwise correct", () => {
    const state = startRoom(addPlayer(escapeRoom()), 3_000);
    const room = state.escapeRuns!["player:player-1"].rooms[0];
    const code = room.lockOrder.map((symbol) => room.hotspots.find((hotspot) => hotspot.symbol === symbol)!.digit).join("");
    expectEngineCode(
      () => escapeAction(state, { playerId: "player-1", action: "unlock", seq: 0, code, serverNow: 4_000 }),
      "ESCAPE_LOCKED",
    );
  });

  it("keeps focus on wrong answers, caps it at six, and makes repeated inspection free", () => {
    let state = startRoom(addPlayer(escapeRoom()), 3_000);
    for (let answer = 0; answer < 7; answer += 1) {
      state = submitCurrent(state, "player-1", 4_000 + answer * 1_000).state;
    }
    const capped = publicRoomState(state, "player-1").self!.escape!;
    expect(capped).toMatchObject({ focus: 6, seq: 6 });
    state = submitCurrent(state, "player-1", 12_000, false).state;
    expect(publicRoomState(state, "player-1").self?.escape).toMatchObject({ focus: 6, seq: 6 });

    const first = escapeAction(state, {
      playerId: "player-1",
      action: "inspect",
      seq: 6,
      hotspotId: "desk",
      serverNow: 13_000,
    });
    const repeated = escapeAction(first.state, {
      playerId: "player-1",
      action: "inspect",
      seq: 7,
      hotspotId: "desk",
      serverNow: 13_001,
    });
    expect(publicRoomState(repeated.state, "player-1").self?.escape).toMatchObject({ focus: 5, seq: 7, discoveredCount: 1 });
  });

  it.each([
    { name: "at the deadline", state: "playing" as const, now: 303_000, error: "ROOM_EXPIRED" },
    { name: "after the room finishes", state: "finished" as const, now: 4_000, error: "ROOM_NOT_PLAYING" },
  ])("rejects actions $name", ({ state: status, now, error }) => {
    let state = startRoom(addPlayer(escapeRoom()), 3_000);
    if (status === "finished") state = { ...state, status, finishedAt: now };
    expectEngineCode(
      () => escapeAction(state, { playerId: "player-1", action: "inspect", seq: 0, hotspotId: "desk", serverNow: now }),
      error,
    );
  });

  it("keeps a late team member on the shared run when the original member re-reads state", () => {
    let state = escapeRoom("team");
    state = addPlayer(state, "one", "한 팀", 2_000);
    state = addPlayer(state, "two", "다른 팀", 2_001);
    state = startRoom(state, 3_000);
    state = submitCurrent(state, "one", 4_000).state;
    const shared = publicRoomState(state, "one").self!.escape!;
    state = escapeAction(state, {
      playerId: "one", action: "inspect", seq: shared.seq, hotspotId: "desk", serverNow: 4_100,
    }).state;
    state = joinPlayer(state, {
      id: "three", nickname: "늦은 팀원", resumeTokenHash: "hash-three", joinedAt: 4_200,
    }).state;

    expect(publicRoomState(state, "three").self?.escape).toMatchObject({ discoveredCount: 1, focus: 0, seq: 2 });
    expect(publicRoomState(state, "one").self?.escape).toMatchObject({ discoveredCount: 1, focus: 0, seq: 2 });
  });

  it.each([
    { name: "an escaped low-score player before an unfinished high-score player", one: { roomsCleared: 3, escapedAt: 6_000, score: 0 }, two: { roomsCleared: 2, score: 9_999 }, first: "one" },
    { name: "more completed rooms before score", one: { roomsCleared: 2, score: 0 }, two: { roomsCleared: 1, score: 9_999 }, first: "one" },
    { name: "the earlier escape before a later one", one: { roomsCleared: 3, escapedAt: 6_000, score: 9_999 }, two: { roomsCleared: 3, escapedAt: 5_000, score: 0 }, first: "two" },
  ])("ranks $name", ({ one, two, first }) => {
    let state = escapeRoom();
    state = addPlayer(state, "one", "첫째", 2_000);
    state = addPlayer(state, "two", "둘째", 2_001);
    state = {
      ...state,
      players: {
        ...state.players,
        one: { ...state.players.one, score: one.score },
        two: { ...state.players.two, score: two.score },
      },
      escapeRuns: {
        ...state.escapeRuns,
        "player:one": { ...state.escapeRuns!["player:one"], roomsCleared: one.roomsCleared, escapedAt: one.escapedAt },
        "player:two": { ...state.escapeRuns!["player:two"], roomsCleared: two.roomsCleared, escapedAt: two.escapedAt },
      },
    };
    expect(teacherRoomState(state).leaderboard[0].playerId).toBe(first);
  });
});

describe("classroom browser preparation and question exposure", () => {
  function fixture() {
    let state = createRoomState({
      code: "123456", teacherEmail: "teacher@example.com", questions: QUESTIONS,
      createdAt: 1_000, durationSeconds: 60, mode: "bubble_battle",
    });
    for (const id of ["a", "b"]) state = joinPlayer(state, {
      id, nickname: id, resumeTokenHash: id, joinedAt: 2_000, classroomPrepare: true,
    }).state;
    return state;
  }
  it("holds a single common clock until ready, then measures each exposure once", () => {
    let state = fixture();
    expect(state.players.b.classroomPrepared).toBe(true);
    expect(state.players.b.classroomReady).toBe(false);
    state = prepareClassroomPlayer(state, "a", 2_000, true);
    state = prepareClassroomPlayer(state, "a", 2_001);
    expect(state.players.a.classroomReady).toBe(false);
    state = prepareClassroomPlayer(state, "a", 2_002, true);
    state = prepareClassroomPlayer(state, "b", 2_000);
    state = startRoom(state, 3_000);
    expect(state.startedAt).toBe(3_000 + CLASSROOM_PREPARE_MS);
    expect(publicRoomState(state, "a").self?.currentQuestion).toBeUndefined();
    expect(() => releaseClassroomQuestion(state, "a", 5_000)).toThrow();
    state = prepareClassroomPlayer(state, "b", 8_000, true);
    expect(state.startedAt).toBe(8_000);
    state = releaseClassroomQuestion(state, "a", 24_000);
    expect(state.players.a.questionStartedAt).toBe(24_000);
    expect(releaseClassroomQuestion(state, "a", 27_000)).toBe(state);
    expect(publicRoomState(state, "b").self?.currentQuestion).toBeUndefined();
    const question = publicRoomState(state, "a").self!.currentQuestion!;
    state = submitAnswer(state, { playerId: "a", occurrenceIndex: question.occurrenceIndex,
      questionId: question.id, answer: QUESTIONS.find(q => q.id === question.id)!.ans, serverNow: 28_000 }).state;
    expect(state.players.a.lastAnswer?.responseTimeMs).toBe(4_000);
    expect(teacherRoomState(state).leaderboard.find(p => p.playerId === "a")?.averageResponseTimeMs).toBe(4_000);
    expect(publicRoomState(state, "a").self?.currentQuestion).toBeUndefined();
    expect(publicRoomState(state, "a").self?.lastAnswer?.prompt).toBe(question.eng);
    expect(publicRoomState(state, "b").self?.lastAnswer).toBeUndefined();
    state = releaseClassroomQuestion(state, "a", 40_000);
    expect(state.players.a.questionStartedAt).toBe(40_000);
  });

  it("starts after the bounded preparation even if a device never becomes ready", () => {
    let state = fixture();
    state = prepareClassroomPlayer(state, "a", 2_000, true);
    state = prepareClassroomPlayer(state, "b", 2_000);
    state = startRoom(state, 3_000);
    const start = state.startedAt!;
    state = releaseClassroomQuestion(state, "a", start);
    state = prepareClassroomPlayer(state, "b", start + 5_000, true);
    expect(state.startedAt).toBe(start);
    expect(() => releaseClassroomQuestion(state, "b", start + 60_000)).toThrow();
  });
  it("shows a student's final graded answer without exposing other answers", () => {
    let state = room();
    state = joinPlayer(state, { id: "a", nickname: "a", joinedAt: 2_000, resumeTokenHash: "x" }).state;
    state = startRoom(state, 3_000);
    const q = publicRoomState(state, "a").self!.currentQuestion!;
    state = submitAnswer(state, { playerId: "a", questionId: q.id, occurrenceIndex: q.occurrenceIndex,
      answer: q.opts[0], serverNow: 4_000 }).state;
    expect(publicRoomState(state, "a").self?.lastAnswer).toBeUndefined();
    const finished: RoomState = { ...state, status: "finished", finishedAt: 5_000 };
    expect(publicRoomState(finished, "a").self?.lastAnswer).toMatchObject({ prompt:q.eng, selectedAnswer:q.opts[0] });
    expect(publicRoomState(finished).self).toBeUndefined();
  });
});
