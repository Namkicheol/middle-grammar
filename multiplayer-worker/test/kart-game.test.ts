import { describe, expect, it, vi } from "vitest";
import { advanceKart, createKart, kartView, useKartWeapon, KART_COURSE, KART_DISTANCE, recommendedKartDuration, rewardKart, steerKart, useKartItem } from "../src/kart-game";
import { createRoomState, joinPlayer, publicRoomState, startRoom, teacherRoomState, kartAction, settleKartRace, submitAnswer, type Question } from "../src/room-engine";

const startedAt = 1_000_000;
const question: Question = { id: "q1", kor: "나는 학생이다.", eng: "I ___ a student.", ans: "am", opts: ["am", "is", "are", "be"], level: 1 };

describe("grammar kart authoritative race", () => {
  const newKartRoom = (laps?: number, durationSeconds = laps === 5 ? 600 : 300) =>
    createRoomState({ code: "654320", teacherEmail: "teacher@example.com", durationSeconds,
      kartLaps: laps, mode: "grammar_kart", playStyle: "individual", questions: [question], createdAt: startedAt - 1000 });

  it.each([1, 3, 5])("finishes a %i-lap race within the recommended time", (laps) => {
    const limit = recommendedKartDuration(laps);
    const room = newKartRoom(laps, limit);
    expect(teacherRoomState(room).kartLaps).toBe(laps);
    expect(publicRoomState(room).kartLaps).toBe(laps);
    const kart = advanceKart(createKart(startedAt, "teal", "cyan", laps), startedAt + limit * 1000);
    expect(kart.finishedAt).toBeLessThan(startedAt + limit * 1000);
    expect(kart.distance).toBe(laps * KART_DISTANCE);
    expect(kart.checkpointsAt).toHaveLength(laps * 3);
    expect(kart.nextEvent).toBe(laps * KART_COURSE.length);
  });

  it("uses three laps for new rooms, validates choices and starts legacy rooms with one lap", () => {
    const room = newKartRoom();
    expect(room.kartLaps).toBe(3);
    expect(() => newKartRoom(2)).toThrow();
    expect(newKartRoom(5, 60).durationSeconds).toBe(60);
    expect(newKartRoom(5, 420).durationSeconds).toBe(420);
    delete room.kartLaps;
    const legacy = startRoom(joinPlayer(room, { id: "p0", nickname: "A", resumeTokenHash: "a", joinedAt: startedAt - 500 }).state, startedAt);
    expect(teacherRoomState(legacy).kartLaps).toBe(1);
    expect(advanceKart(legacy.players.p0.kart!, startedAt + 180_000).distance).toBe(KART_DISTANCE);
  });

  it("serves the fourth question at the first checkpoint of lap two", () => {
    vi.useFakeTimers();
    try {
      let room = startRoom(joinPlayer(newKartRoom(), { id: "p0", nickname: "A", resumeTokenHash: "a", joinedAt: startedAt - 500 }).state, startedAt);
      for (const [idx, meter] of [450, 900, 1350, 2250].entries()) {
        const now = startedAt + (idx + 1) * 1000;
        vi.setSystemTime(now);
        const player = room.players.p0;
        player.kart = { ...player.kart!, distance: meter - 1, updatedAt: now };
        expect(publicRoomState(room, "p0").self?.currentQuestion).toBeUndefined();
        player.kart.distance = meter;
        const current = publicRoomState(room, "p0").self?.currentQuestion;
        expect(current?.occurrenceIndex).toBe(idx);
        room = submitAnswer(room, { playerId: "p0", questionId: current!.id,
          occurrenceIndex: idx, answer: "am", serverNow: now }).state;
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("makes steering around cones measurably faster than idling in the middle", () => {
    let idle = createKart(startedAt);
    let driver = createKart(startedAt);
    let time = startedAt;
    while ((!idle.finishedAt || !driver.finishedAt) && time < startedAt + 130_000) {
      time += 500;
      idle = advanceKart(idle, time);
      const next = KART_COURSE.find(event => event.kind === "hit" && event.at > driver.distance);
      const pad = next && KART_COURSE.find(event => event.kind === "pad" && event.at === next.at + 20);
      const desired = next && next.at - driver.distance < 75 && pad ? pad.lane : driver.lane;
      const lane = Math.max(driver.lane - .6, Math.min(driver.lane + .6, desired));
      driver = steerKart(driver, lane, driver.seq + 1, time);
    }
    expect(idle.finishedAt).toBeDefined();
    expect(driver.finishedAt).toBeDefined();
    expect(driver.hits).toBeLessThan(idle.hits);
    expect(driver.finishedAt!).toBeLessThan(idle.finishedAt!);
  });

  it("rejects forged lane jumps and duplicate packets, and only grants earned items", () => {
    const start = createKart(startedAt);
    expect(() => steerKart(start, .88, 1, startedAt + 100)).toThrow("INVALID_KART_MOVE");
    const moved = steerKart(start, .2, 1, startedAt + 500);
    expect(() => steerKart(moved, .2, 1, startedAt + 1000)).toThrow("INVALID_KART_MOVE");
    expect(() => useKartItem(moved, startedAt + 1100)).toThrow("KART_ITEM_NOT_READY");
    let earned = moved;
    for (let i = 0; i < 3; i++) earned = rewardKart(earned, true, startedAt + 1200 + i * 1000);
    expect(earned).toMatchObject({ boostStock: 1, missiles: 1, shields: 1 });
    const used = useKartItem(earned, startedAt + 4400);
    expect(used.boostStock).toBe(0);
    expect(used.charge).toBe(earned.charge);
    expect(used.boostUntil).toBeGreaterThan(startedAt + 4400);
    expect(used.shieldUntil).toBe(0);
    const banana = { ...used, heldItem: "banana" as const };
    expect(kartView(banana, startedAt + 4900).itemCooldownMs).toBe(4500);
    expect(() => useKartWeapon(banana, startedAt + 4900, "banana")).toThrow("KART_ITEM_NOT_READY");
    expect(kartView(banana, startedAt + 9400).itemCooldownMs).toBe(0);
    expect(useKartWeapon(banana, startedAt + 9400, "banana").heldItem).toBeUndefined();
    let recharged = used;
    for (let i = 0; i < 3; i++) recharged = rewardKart(recharged, true, startedAt + 4500 + i * 100);
    expect(() => useKartItem(recharged, startedAt + 4900)).toThrow("KART_ITEM_NOT_READY");
  });

  it("places a banana behind, slows the racer that crosses it, and fires a missile ahead", () => {
    const edgePickup = advanceKart({ ...createKart(startedAt), lane: -.88 }, startedAt + 20_000);
    expect(edgePickup.heldItem).toBe("banana");
    let room = createRoomState({ code: "654322", teacherEmail: "teacher@example.com", durationSeconds: 300,
      mode: "grammar_kart", playStyle: "individual", questions: [question], createdAt: startedAt - 1000 });
    room = joinPlayer(room, { id: "p0", nickname: "A", resumeTokenHash: "a", joinedAt: startedAt - 500 }).state;
    room = joinPlayer(room, { id: "p1", nickname: "B", resumeTokenHash: "b", joinedAt: startedAt - 500 }).state;
    room = startRoom(room, startedAt);
    room.players.p0.kart = { ...room.players.p0.kart!, distance: 100, heldItem: "banana" };
    room.players.p1.kart = { ...room.players.p1.kart!, distance: 88 };
    room = kartAction(room, { playerId: "p0", action: "weapon", serverNow: startedAt + 100 }).state;
    expect(room.players.p0.kart?.banana?.at).toBeGreaterThan(90);
    room = settleKartRace(room, startedAt + 1600);
    expect(room.players.p1.kart?.slipUntil).toBeGreaterThan(startedAt + 1600);
    expect(room.players.p0.kart?.banana).toBeUndefined();
    room.players.p0.kart = { ...room.players.p0.kart!, distance: 100, heldItem: "missile", itemReadyAt: 0 };
    room.players.p1.kart = { ...room.players.p1.kart!, distance: 145, slowUntil: 0, hitUntil: 0 };
    room = kartAction(room, { playerId: "p0", action: "weapon", serverNow: startedAt + 1700 }).state;
    expect(room.players.p1.kart?.slowUntil).toBeGreaterThan(startedAt + 1700);
    room.players.p1.kart = { ...room.players.p1.kart!, distance: 145, heldItem: "shield", itemReadyAt: 0, slowUntil: 0, hitUntil: 0 };
    room = kartAction(room, { playerId: "p1", action: "weapon", serverNow: startedAt + 1800 }).state;
    expect(room.players.p1.kart?.heldItem).toBeUndefined();
    expect(room.players.p1.kart?.shieldUntil).toBeGreaterThan(startedAt + 1800);
    room.players.p0.kart = { ...room.players.p0.kart!, distance: 100, heldItem: "missile", itemReadyAt: 0 };
    room = kartAction(room, { playerId: "p0", action: "weapon", serverNow: startedAt + 1900 }).state;
    expect(room.players.p0.kart?.heldItem).toBeUndefined();
    expect(room.players.p1.kart?.slowUntil).toBe(0);
  });

  it("shares all 30 server-ranked racers with the teacher and each student", () => {
    vi.useFakeTimers();
    vi.setSystemTime(startedAt + 35_000);
    let room = createRoomState({ code: "654321", teacherEmail: "teacher@example.com", durationSeconds: 300,
      mode: "grammar_kart", playStyle: "individual", questions: [question], createdAt: startedAt - 1000 });
    for (let i = 0; i < 30; i++) room = joinPlayer(room, { id: `p${i}`, nickname: `학생${i + 1}`, resumeTokenHash: `h${i}`, joinedAt: startedAt - 500 }).state;
    room = startRoom(room, startedAt);
    room = kartAction(room, { playerId: "p0", action: "move", lane: 0, seq: 1, serverNow: startedAt + 35_000 }).state;
    const current = publicRoomState(room, "p0");
    const teacher = teacherRoomState(room);
    expect(current.leaderboard).toHaveLength(30);
    expect(teacher.leaderboard).toHaveLength(30);
    expect(current.self?.kart?.distance).toBeGreaterThan(0);
    const q = current.self?.currentQuestion;
    expect(q).toBeDefined();
    room = submitAnswer(room, { playerId: "p0", questionId: q!.id, occurrenceIndex: q!.occurrenceIndex,
      answer: "am", serverNow: startedAt + 35_500 }).state;
    expect(room.players.p0.kart?.boostStock).toBe(1);
    expect(room.players.p1.kart?.boostStock).toBe(0);
    vi.useRealTimers();
  });

  it("accepts only the supported design and color and publishes the choice", () => {
    const room = createRoomState({ code: "654323", teacherEmail: "teacher@example.com", durationSeconds: 300,
      mode: "grammar_kart", playStyle: "individual", questions: [question], createdAt: startedAt - 1000 });
    expect(() => joinPlayer(room, { id: "bad", nickname: "Bad", resumeTokenHash: "bad", joinedAt: startedAt,
      kartDesign: "unknown", kartColor: "pink" })).toThrow();
    const joined = joinPlayer(room, { id: "good", nickname: "Good", resumeTokenHash: "good", joinedAt: startedAt,
      kartDesign: "red", kartColor: "violet" }).state;
    expect(publicRoomState(joined, "good").self?.kart).toMatchObject({ design: "red", color: "violet" });
    expect(teacherRoomState(joined).leaderboard[0].kart).toMatchObject({ design: "red", color: "violet" });
  });

  it("keeps a pre-update racer state playable and waits for the first checkpoint", () => {
    const legacy = createKart(startedAt) as Partial<ReturnType<typeof createKart>>;
    delete legacy.boostStock; delete legacy.missiles; delete legacy.shields;
    delete legacy.rewardsGiven; delete legacy.checkpointsAt;
    delete legacy.driftMs; delete legacy.draftMs; delete legacy.draftUntil; delete legacy.slipUntil;
    const raced = advanceKart(legacy as ReturnType<typeof createKart>, startedAt + 35_000);
    expect(raced.distance).toBeGreaterThan(550);
    expect(raced.checkpointsAt).toHaveLength(1);
    expect(rewardKart(raced, true, startedAt + 35_100).boostStock).toBe(1);
  });

  it("ignores overlapping start positions but detects a real sideways kart contact", () => {
    let room = createRoomState({ code: "654324", teacherEmail: "teacher@example.com", durationSeconds: 300,
      mode: "grammar_kart", playStyle: "individual", questions: [question], createdAt: startedAt - 1000 });
    room = joinPlayer(room, { id: "p0", nickname: "A", resumeTokenHash: "a", joinedAt: startedAt - 500 }).state;
    room = joinPlayer(room, { id: "p1", nickname: "B", resumeTokenHash: "b", joinedAt: startedAt - 500 }).state;
    room = startRoom(room, startedAt);
    room = settleKartRace(room, startedAt + 3000);
    expect(room.players.p0.kart?.lastCue?.kind).not.toBe("contact");
    const now = startedAt + 3100;
    room.players.p0.kart = { ...room.players.p0.kart!, lane: -.2, distance: 70, updatedAt: now - 300, hitUntil: 0 };
    room.players.p1.kart = { ...room.players.p1.kart!, lane: 0, distance: 70, updatedAt: now - 300, hitUntil: 0 };
    room = kartAction(room, { playerId: "p0", action: "move", lane: -.08, seq: 1, serverNow: now }).state;
    expect(room.players.p0.kart?.lastCue?.kind).toBe("contact");
    expect(room.players.p0.kart?.slowUntil).toBeGreaterThan(now);
  });

  it("consumes answer-earned missile and shield stocks by the requested weapon", () => {
    let room = createRoomState({ code: "654325", teacherEmail: "teacher@example.com", durationSeconds: 300,
      mode: "grammar_kart", playStyle: "individual", questions: [question], createdAt: startedAt - 1000 });
    room = joinPlayer(room, { id: "p0", nickname: "A", resumeTokenHash: "a", joinedAt: startedAt - 500 }).state;
    room = joinPlayer(room, { id: "p1", nickname: "B", resumeTokenHash: "b", joinedAt: startedAt - 500 }).state;
    room = startRoom(room, startedAt);
    room.players.p0.kart = { ...room.players.p0.kart!, distance: 100, missiles: 1 };
    room.players.p1.kart = { ...room.players.p1.kart!, distance: 145, shields: 1 };
    room = kartAction(room, { playerId: "p1", action: "weapon", weapon: "shield", serverNow: startedAt + 100 }).state;
    expect(room.players.p1.kart).toMatchObject({ shields: 0 });
    room = kartAction(room, { playerId: "p0", action: "weapon", weapon: "missile", serverNow: startedAt + 200 }).state;
    expect(room.players.p0.kart).toMatchObject({ missiles: 0 });
    expect(room.players.p0.kart?.lastCue).toMatchObject({ kind: "missile", from: "p0", target: "p1", blocked: true });
    expect(room.players.p1.kart?.lastCue?.kind).toBe("shield_block");
    expect(room.players.p1.kart?.hitUntil).toBe(0);
    expect(room.players.p1.kart?.slowUntil).toBe(0);
  });

  it("makes the fixed track banana cause a timed slip and slowdown", () => {
    const kart = advanceKart({ ...createKart(startedAt), lane: .55 }, startedAt + 14_000);
    expect(kart.hits).toBeGreaterThan(0);
    expect(kart.lastCue?.kind).toBe("banana_hit");
    expect(kart.slipUntil).toBeGreaterThan(startedAt);
    expect(kart.slowUntil).toBeGreaterThan(startedAt);
  });
});
