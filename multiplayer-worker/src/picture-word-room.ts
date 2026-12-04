import { DurableObject } from "cloudflare:workers";

const ROOM_TTL_MS = 3 * 60 * 60_000;
const MAX_PLAYERS = 50;
const MAX_ATTEMPTS = 12;
export const PICTURE_WORD_LEVEL_COUNT = 10;
const SOLO_LEVEL_COUNT = 30;
const LESSON_ROUND_SECONDS = 30;

type Puzzle = {
  id: string;
  level?: number;
  answer: string;
  meaning: string;
  letters: string;
  sheet: string;
  clues: string[];
};
type Phase = "lobby" | "round" | "results" | "finished";

type Settings = {
  level?: number;
  lesson?: boolean;
  rounds: number;
  roundSeconds: number;
  hintMode: "manual" | "auto";
  hintIntervalSeconds: number;
};

type Player = {
  name: string;
  token: string;
  score: number;
  solved: boolean;
  attempts: number;
};

type Room = {
  code: string;
  teacherEmail: string;
  phase: Phase;
  settings: Settings;
  puzzles: Puzzle[];
  roundNumber: number;
  startedAt: number;
  deadline: number | null;
  expiresAt: number;
  hintCount: number;
  players: Player[];
};

export function parsePictureWordDeck(secret?: string, ...additionalParts: (string | undefined)[]): Puzzle[] | null {
  if (!secret) return null;
  const entries: Puzzle[] = [];
  try {
    for (const source of [secret, ...additionalParts]) {
      if (source === undefined) continue;
      const part: unknown = JSON.parse(source);
      if (!Array.isArray(part) || !part.length || !part.every((puzzle) => validPuzzle(puzzle))) return null;
      entries.push(...part);
    }
  } catch {
    return null;
  }
  return hasUniquePuzzleIdentities(entries) ? entries : null;
}

export function combinePictureWordDecks(classroom: Puzzle[], solo: unknown): Puzzle[] | null {
  if (!Array.isArray(solo) || !solo.length) return null;
  const combined = [...classroom];
  for (const puzzle of solo) {
    if (!validPuzzle(puzzle, SOLO_LEVEL_COUNT) || puzzle.level === undefined) return null;
    const level = Math.ceil(puzzle.level * PICTURE_WORD_LEVEL_COUNT / SOLO_LEVEL_COUNT);
    combined.push({ ...puzzle, level });
  }
  return hasUniquePuzzleIdentities(combined) ? combined : null;
}

function hasUniquePuzzleIdentities(entries: Puzzle[]): boolean {
  const fields = ["id", "answer", "sheet"] as const;
  return fields.every((field) => new Set(entries.map((puzzle) => puzzle[field])).size === entries.length);
}

function validPuzzle(value: unknown, maximumLevel = PICTURE_WORD_LEVEL_COUNT): value is Puzzle {
  if (!value || typeof value !== "object") return false;
  const { id, level, answer, meaning, letters, sheet, clues } = value as Partial<Puzzle>;
  if (typeof id !== "string" || !/^[a-z0-9_-]{1,24}$/.test(id) ||
    (level !== undefined && !integerBetween(level, 1, maximumLevel)) ||
    typeof answer !== "string" || !/^[A-Z]{3,16}$/.test(answer) ||
    typeof meaning !== "string" || !meaning.trim() ||
    typeof letters !== "string" || !/^[A-Z]{4,24}$/.test(letters) || letters.length <= answer.length ||
    typeof sheet !== "string" || !/^assets\/[a-z0-9_-]+\.webp$/.test(sheet) ||
    !Array.isArray(clues) || clues.length !== 4 ||
    !clues.every((clue) => typeof clue === "string" && clue.trim())) return false;
  const available = [...letters];
  for (const letter of answer) {
    const index = available.indexOf(letter);
    if (index === -1) return false;
    available.splice(index, 1);
  }
  return true;
}

export function pictureWordSettings(body: Record<string, unknown>, deckSize: number): Settings | null {
  const { level, lesson = false, hintMode = "manual", hintIntervalSeconds = 10 } = body;
  if (typeof lesson !== "boolean" ||
    (level !== undefined && (!integerBetween(level, 1, PICTURE_WORD_LEVEL_COUNT) || lesson))) return null;
  const { rounds: requestedRounds = level === undefined ? 5 : 3, roundSeconds: requestedSeconds = 45 } = body;
  const rounds = lesson ? PICTURE_WORD_LEVEL_COUNT : requestedRounds;
  const roundSeconds = lesson ? body.lessonRoundSeconds ?? LESSON_ROUND_SECONDS : requestedSeconds;
  const maxRounds = lesson ? PICTURE_WORD_LEVEL_COUNT : level === undefined ? Math.min(20, deckSize) : 3;
  if (!integerBetween(rounds, 1, maxRounds) ||
    !integerBetween(roundSeconds, lesson ? 30 : 15, 120) ||
    (hintMode !== "manual" && hintMode !== "auto") ||
    !integerBetween(hintIntervalSeconds, 3, 60) ||
    ((lesson || hintMode === "auto") && hintIntervalSeconds >= roundSeconds)) return null;
  return { rounds, roundSeconds, hintMode, hintIntervalSeconds, level, lesson };
}

function integerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export class PictureWordRoom extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    const action = new URL(request.url).pathname.slice(1);
    const body = request.method === "POST" ? await request.json<Record<string, unknown>>() : {};
    return this.ctx.blockConcurrencyWhile(async () => {
      const now = Date.now();
      let room = await this.readRoom(now);
      if (action === "initialize") {
        if (room) return error(409, "ROOM_CODE_TAKEN", "Room code is already in use.");
        const { code, teacherEmail, settings, puzzles } = body as Pick<Room, "code" | "teacherEmail" | "settings" | "puzzles">;
        room = {
          code, teacherEmail, settings, puzzles, phase: "lobby", roundNumber: 0, startedAt: 0,
          deadline: null, expiresAt: now + ROOM_TTL_MS, hintCount: 0, players: [],
        };
        await this.save(room);
        return json(view(room, now, true), 201);
      }
      if (!room) return error(404, "ROOM_NOT_FOUND", "Room does not exist or has expired.");

      const teacher = request.headers.get("x-picture-teacher") === room.teacherEmail;
      const token = request.headers.get("x-picture-player");
      const player = token ? room.players.find((entry) => entry.token === token) : undefined;

      if (action === "state") {
        if (token && !player) return error(401, "PLAYER_TOKEN_INVALID", "Player session is invalid.");
        return json(view(room, now, teacher, player));
      }
      if (action === "join") return this.join(room, now, body.name);
      if (action === "guess") {
        if (!player) return error(401, "PLAYER_TOKEN_INVALID", "Player session is invalid.");
        return this.guess(room, now, player, body);
      }
      if (!teacher) return error(403, "HOST_ONLY", "Only the room host can do this.");
      if (body.roundNumber !== undefined && body.roundNumber !== room.roundNumber) return staleRound();

      switch (action) {
        case "start":
          if (room.phase !== "lobby") return error(409, "GAME_STARTED", "The game has already started.");
          if (!room.players.length) return error(409, "NO_PLAYERS", "Wait for at least one player.");
          startRound(room, now);
          break;
        case "hint": {
          if (room.phase !== "round") return roundNotActive();
          if (room.settings.hintMode !== "manual") return error(409, "MANUAL_HINT_DISABLED", "Auto hints are enabled.");
          if (room.hintCount >= room.puzzles[room.roundNumber - 1].answer.length - 1) {
            return error(409, "NO_HINTS_LEFT", "All available letters are visible.");
          }
          room.hintCount += 1;
          break;
        }
        case "end-round":
          if (room.phase !== "round") return roundNotActive();
          if (room.settings.lesson) {
            return error(409, "LESSON_ROUND_TIMED", "Wait for the lesson round timer to finish.");
          }
          endRound(room, now);
          break;
        case "next":
          if (room.phase !== "results") return error(409, "RESULTS_NOT_READY", "Wait for the current round to end.");
          if (room.roundNumber === room.settings.rounds) room.phase = "finished";
          else startRound(room, now);
          break;
        default:
          return error(404, "NOT_FOUND", "Action not found.");
      }
      await this.save(room);
      return json(view(room, now, true));
    });
  }

  async alarm(): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      const room = await this.readRoom(Date.now());
      if (room) await this.ctx.storage.setAlarm(nextAlarm(room));
    });
  }

  private async readRoom(now: number): Promise<Room | undefined> {
    const room = await this.ctx.storage.get<Room>("room");
    if (!room) return;
    if (now >= room.expiresAt) {
      await this.ctx.storage.deleteAll();
      return;
    }
    if (room.deadline !== null && now >= room.deadline) {
      endRound(room, room.deadline);
      await this.save(room);
    }
    return room;
  }

  private async save(room: Room): Promise<void> {
    await Promise.all([
      this.ctx.storage.put("room", room),
      this.ctx.storage.setAlarm(nextAlarm(room)),
    ]);
  }

  private async join(room: Room, now: number, rawName: unknown): Promise<Response> {
    if (room.phase !== "lobby") return error(409, "GAME_STARTED", "The game has already started.");
    if (room.players.length >= MAX_PLAYERS) return error(409, "ROOM_FULL", "The room is full.");
    const name = typeof rawName === "string" ? rawName.normalize("NFKC").trim().replace(/ +/g, " ") : "";
    if (!name || [...name].length > 20 || !/^[\p{L}\p{M}\p{N} _-]+$/u.test(name)) {
      return error(400, "INVALID_NAME", "Use 1–20 letters, numbers, or nickname characters.");
    }
    if (room.players.some((player) => player.name.toLowerCase() === name.toLowerCase())) {
      return error(409, "NAME_TAKEN", "Another player is using that nickname.");
    }
    const player = { name, token: crypto.randomUUID(), score: 0, solved: false, attempts: 0 };
    room.players.push(player);
    await this.save(room);
    return json({ playerToken: player.token, state: view(room, now, false, player) }, 201);
  }

  private async guess(room: Room, now: number, player: Player, body: Record<string, unknown>): Promise<Response> {
    if (body.roundNumber !== undefined && body.roundNumber !== room.roundNumber) return staleRound();
    if (room.phase !== "round") return roundNotActive();
    if (player.solved) return json(view(room, now, false, player));
    if (player.attempts >= MAX_ATTEMPTS) return error(409, "NO_ATTEMPTS_LEFT", "You have used all guesses for this round.");

    const puzzle = room.puzzles[room.roundNumber - 1];
    const answer = typeof body.answer === "string" ? body.answer.trim().toUpperCase() : "";
    if (!/^[A-Z]+$/.test(answer) || answer.length !== puzzle.answer.length) {
      return error(400, "INVALID_GUESS", "Enter an English word with the correct number of letters.");
    }
    player.attempts += 1;
    if (answer === puzzle.answer.toUpperCase()) {
      player.score += Math.max(40, 100 - 10 * visibleHintCount(room, now) - 5 * (player.attempts - 1));
      player.solved = true;
      if (!room.settings.lesson && room.players.every((entry) => entry.solved)) endRound(room, now);
    }
    await this.save(room);
    return json(view(room, now, false, player));
  }
}

function startRound(room: Room, now: number): void {
  room.phase = "round";
  room.roundNumber += 1;
  room.startedAt = now;
  room.deadline = now + room.settings.roundSeconds * 1000;
  room.hintCount = 0;
  for (const player of room.players) {
    player.solved = false;
    player.attempts = 0;
  }
}

function endRound(room: Room, now: number): void {
  room.hintCount = visibleHintCount(room, now);
  room.phase = "results";
  room.deadline = null;
}

function nextAlarm(room: Room): number {
  return Math.min(room.deadline ?? room.expiresAt, room.expiresAt);
}

function visibleHintCount(room: Room, now: number): number {
  if (room.phase !== "round" || room.settings.hintMode === "manual") return room.hintCount;
  return Math.min(
    room.puzzles[room.roundNumber - 1].answer.length - 1,
    Math.floor((now - room.startedAt) / (room.settings.hintIntervalSeconds * 1000)),
  );
}

function view(room: Room, now: number, teacher: boolean, player?: Player) {
  const participant = teacher || Boolean(player);
  const puzzle = participant ? room.puzzles[room.roundNumber - 1] : undefined;
  const reveal = participant && (room.phase === "results" || room.phase === "finished");
  const leaders = reveal ? [...room.players].sort((a, b) => b.score - a.score) : null;
  let rank = 1;
  return {
    code: room.code,
    phase: room.phase,
    role: teacher ? "teacher" : player ? "player" : "guest",
    settings: room.settings,
    roundNumber: room.roundNumber,
    deadline: room.deadline,
    serverNow: now,
    players: participant ? room.players.map(({ name }) => ({ name })) : [],
    solvedCount: participant ? room.players.filter(({ solved }) => solved).length : null,
    puzzle: puzzle ? {
      id: puzzle.id, level: puzzle.level, sheet: puzzle.sheet, clues: puzzle.clues, letters: puzzle.letters,
      length: puzzle.answer.length, hint: puzzle.answer.slice(0, visibleHintCount(room, now)).toUpperCase(),
    } : null,
    solution: (teacher || reveal) && puzzle ? { answer: puzzle.answer.toUpperCase(), meaning: puzzle.meaning } : null,
    me: player ? { name: player.name, score: player.score, solved: player.solved, attempts: player.attempts } : null,
    leaderboard: leaders?.map(({ name, score }, index) => {
      if (index > 0 && score < leaders[index - 1].score) rank = index + 1;
      return { name, score, rank };
    }) ?? null,
  };
}

function roundNotActive(): Response {
  return error(409, "ROUND_NOT_ACTIVE", "Wait for an active round.");
}

function staleRound(): Response {
  return error(409, "STALE_ROUND", "The round has changed.");
}

function error(status: number, code: string, message: string): Response {
  return json({ error: code, message }, status);
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}
