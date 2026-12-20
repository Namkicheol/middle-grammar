import {
  createMazeArena as createMazeArenaV2,
  createMazePlayer as createMazePlayerV2,
  updateMazeAfterAnswer as updateMazeAfterAnswerV2,
  moveMazePlayer as moveMazePlayerV2,
  mazePublicView as mazePublicViewV2,
  type MazeArena as MazeArenaV2,
  type MazePlayer as MazePlayerV2,
  type MazeRival as MazeRivalV2,
} from "./maze-game";
import { createEscapeRooms, expectedEscapeCode, revealEscapeHotspot, publicEscapeRoom } from "./escape-game";
import { advanceKart, createKart, kartView, rewardKart, steerKart, useKartItem, useKartWeapon, KART_COLORS, KART_DESIGNS, kartQuestionMark, validKartLaps, type KartState, type KartWeapon } from "./kart-game";

export interface Question {
  id: string;
  kor: string;
  eng: string;
  ans: string;
  opts: string[];
  level: number | string;
  type?: string;
  image?: string;
  imageUrl?: string;
}

function isVerbFormInput(question: Question): boolean {
  return question.type === "input" && question.id.startsWith("g1_verb_forms_");
}

export interface AnswerRecord {
  occurrenceIndex: number;
  questionId: string;
  correct: boolean;
  selectedAnswer?: string;
  responseTimeMs: number;
  scoreGain: number;
  submittedAt: number;
}

export const CLASSROOM_MODES = ["boss_battle", "bubble_battle", "tower_race", "rangers_siege", "whack_race", "sentence_blast", "space_raiders"] as const;
// ROOM_MODES remains the wire/storage union so old rooms and reports can still be read.
export const ROOM_MODES = ["score_race", "treasure_heist", "maze_heist", "grammar_escape", "grammar_kart", ...CLASSROOM_MODES] as const;
export const ACTIVE_ROOM_MODES = ["score_race", "grammar_kart", ...CLASSROOM_MODES] as const;
export type RoomMode = typeof ROOM_MODES[number];
export function isClassroomMode(mode: RoomMode): boolean {
  return (CLASSROOM_MODES as readonly string[]).includes(mode);
}
export function isIframeClassroomMode(mode: RoomMode): boolean {
  return isClassroomMode(mode) && mode !== "space_raiders";
}
export const CLASSROOM_PREPARE_MS = 20_000;
export type PlayStyle = "individual" | "team";
export type TreasureOutcomeKind = "safe_bonus" | "loot" | "share" | "trap";
export type TreasureEventKind = TreasureOutcomeKind | "double" | "triple" | "donate" | "gift" | "angel" | "global_bomb";
export type TreasureMysteryEffectId = "double" | "triple" | "donate" | "gift" | "angel" | "global_bomb" | "safe_bonus";
export type TreasureStrategy = "bank" | "dive" | "raid" | "switch" | "mystery" | "safe" | "team" | "risk";

export interface VaultRunState {
  unbanked: number;
  depth: number;
  shield: number;
  switchCharge: number;
}

export type SpaceOutcomeKind = "energy" | "shield" | "double" | "triple" | "angel" | "steal" | "swap" | "bomb";
export type SpaceActionKind = "choose_planet" | "resolve_effect";
export type SpacePlanetStrategy = "safe" | "risky";

export const SPACE_MAX_ENERGY = 9_999;
export const SPACE_MAX_SHIELD = 1;
export const SPACE_MAX_EXPLORATION_STREAK = 3;
export const SPACE_OUTCOME_WEIGHTS: Record<SpacePlanetStrategy, Record<SpaceOutcomeKind, number>> = {
  safe: { energy: 60, shield: 15, double: 15, triple: 8, angel: 2, steal: 0, swap: 0, bomb: 0 },
  risky: { energy: 25, shield: 10, double: 18, triple: 10, angel: 5, steal: 15, swap: 15, bomb: 2 },
};

export interface SpacePlanetChoice {
  id: string;
  label: string;
  color: "cyan" | "violet" | "gold";
  strategy: SpacePlanetStrategy;
}

export interface SpaceEvent {
  kind: SpaceOutcomeKind;
  title: string;
  message: string;
  amount?: number;
  targetNickname?: string;
  actorNickname?: string;
}

export interface SpacePendingEffect {
  kind: Exclude<SpaceOutcomeKind, "energy" | "shield" | "double" | "triple" | "bomb">;
  amount?: number;
  planetId: string;
}

export interface SpacePlayerState {
  energy: number;
  shield?: number;
  explorationStreak?: number;
  seq: number;
  pendingPlanets?: SpacePlanetChoice[];
  pendingEffect?: SpacePendingEffect;
  exploredPlanetIds: string[];
  lastEvent?: SpaceEvent;
}

export interface SpaceEffectTarget {
  playerId: string;
  nickname: string;
  energy: number;
  shield: number;
}

export interface SpacePlayerView {
  energy: number;
  shield: number;
  explorationStreak: number;
  seq: number;
  pendingPlanets: SpacePlanetChoice[];
  effect?: { kind: Exclude<SpaceOutcomeKind, "energy" | "shield" | "double" | "triple" | "bomb">; amount?: number; targets: SpaceEffectTarget[] };
  lastEvent?: SpaceEvent;
}

export type MazeTileKind =
  | "floor"
  | "wall"
  | "key"
  | "treasure"
  | "trap"
  | "teleport"
  | "shield"
  | "spawn";
export type MazeDirection = "up" | "down" | "left" | "right";

export const MAZE_MOVE_FAST_THRESHOLD_MS = 3_000;
export const MAZE_FAST_AUTHORITY_WINDOW_MS = 5_000;
export const MAZE_SPAWN_PROTECTION_MS = 5_000;
export const MAZE_PAIR_COOLDOWN_MS = 3_000;
export const MAZE_TRAP_SCORE_PENALTY = 50;
export const MAZE_TREASURE_STAR_DUST = 20;

const MAZE_LAYOUT: readonly string[] = [
  "S..#...T.",
  ".#.#.##..",
  "..K..P...",
  "..##P.#..",
  "...H.X...",
  "...#.....",
  "..T......",
];

export const TREASURE_SAFE_BONUS = 150;
export const TREASURE_LOOT_AMOUNT = 100;
export const TREASURE_SHARE_AMOUNT = 25;
export const TREASURE_TRAP_AMOUNT = 75;
export const TREASURE_MYSTERY_SAFE_BONUS = 50;
export const TREASURE_MYSTERY_DOUBLE_CAP = 500;
export const TREASURE_MYSTERY_TRIPLE_CAP = 1_000;
export const TREASURE_MYSTERY_ANGEL_CAP = 500;
export const TREASURE_GLOBAL_BOMB_PROBABILITY = 0.001;
export const TREASURE_GLOBAL_BOMB_WINDOW_MS = 30_000;

export interface TreasureMysteryResolution {
  effectId: TreasureMysteryEffectId;
  kind: TreasureEventKind;
  targetPlayerId?: string;
}

export interface TreasurePlayerSnapshot {
  playerId: string;
  nickname: string;
  scoreBefore: number;
  scoreAfter: number;
  unbankedBefore: number;
  unbankedAfter: number;
}

export interface LastTreasureEvent {
  id: string;
  kind: TreasureEventKind;
  title: string;
  description: string;
  actorNickname: string;
  affectedPlayers: TreasurePlayerSnapshot[];
  createdAt: number;
}

export interface TreasureChoice {
  id: string;
  strategy?: TreasureStrategy;
  kind: TreasureOutcomeKind;
  amount: number;
  targetPlayerId?: string;
  targetNickname?: string;
  mystery?: TreasureMysteryResolution;
}

export interface TreasureChoiceView {
  id: string;
  strategy: TreasureStrategy;
  label: string;
  hint: string;
  targetPlayerId?: string;
  targetNickname?: string;
}

export interface MazePlayerState {
  x: number;
  y: number;
  moveCredits: number;
  nextMoveSeq: number;
  keys: number;
  shieldUntil: number;
  spawnProtectedUntil: number;
  lastFastAnswerAt?: number;
  homeX?: number; homeY?: number; carriedLoot?: number; bankedLoot?: number;
}

export interface MazeState {
  layout: string[];
  pairCooldowns: Record<string, number>;
  collectedTreasures: Record<string, boolean>;
  treasures?: Record<string, number>; respawns?: Record<string, number>;
}

export type EscapeSymbol = "moon" | "star" | "sun";
export type EscapeActionKind = "inspect" | "unlock";

interface EscapeHotspotState {
  id: string;
  label: string;
  symbol: EscapeSymbol;
  digit: string;
  discovered: boolean;
}

interface EscapeRoomState {
  title: string;
  story: string;
  lockOrder: EscapeSymbol[];
  hotspots: EscapeHotspotState[];
}

export interface EscapeRunState {
  roomIndex: number;
  roomsCleared: number;
  focus: number;
  seq: number;
  escapedAt?: number;
  retryAt?: number;
  rooms: EscapeRoomState[];
}

export interface EscapeProgressSummary {
  roomsCleared: number;
  discoveredCount: number;
  escapedAt?: number;
}

export interface EscapePlayerView extends EscapeProgressSummary {
  roomIndex: number;
  totalRooms: 3;
  title: string;
  story: string;
  focus: number;
  seq: number;
  retryAt?: number;
  lockOrder: EscapeSymbol[];
  hotspots: Array<{ id: string; label: string; symbol: EscapeSymbol; clue?: string }>;
}

export interface MazePlayerView {
  x: number;
  y: number;
  moveCredits: number;
  keys: number;
  starDust: number;
  shieldActive: boolean;
  nextMoveSeq: number;
  visibleTiles: MazeVisibleTile[];
  nearbyPlayers: MazeNearbyPlayer[];
}

export interface MazeVisibleTile {
  x: number;
  y: number;
  kind: Exclude<MazeTileKind, "treasure">;
}

export interface MazeNearbyPlayer {
  nickname: string;
  x: number;
  y: number;
  distance: number;
}

export interface PlayerState {
  id: string;
  nickname: string;
  resumeTokenHash: string;
  joinedAt: number;
  lastSeenAt: number;
  score: number;
  streak: number;
  correct: number;
  answered: number;
  responseTimeTotalMs: number;
  lastAnswer?: AnswerRecord;
  questionOrder: string[];
  optionOrders: Record<string, string[]>;
  questionIndex: number;
  questionStartedAt?: number;
  classroomPrepared?: boolean;
  classroomReady?: boolean;
  pendingTreasureChoices?: TreasureChoice[];
  consumedTreasureChoiceIds?: string[];
  starDust: number;
  teamId?: string;
  maze?: MazePlayerState;
  vaultRun?: VaultRunState;
  space?: SpacePlayerState;
  kart?: KartState;
}

export type RoomStatus = "lobby" | "playing" | "finished";

export interface RoomState {
  code: string;
  teacherEmail: string;
  status: RoomStatus;
  durationSeconds: number;
  kartLaps?: number;
  allowLateJoin: boolean;
  shuffleQuestions: boolean;
  allowSteal: boolean;
  allowScoreSwap: boolean;
  mode: RoomMode;
  playStyle: PlayStyle;
  teamCount?: number;
  maze?: MazeState;
  escapeRuns?: Record<string, EscapeRunState>;
  questions: Question[];
  players: Record<string, PlayerState>;
  lastTreasureEvent?: LastTreasureEvent;
  globalBombUsed?: boolean;
  lastSpaceEvent?: SpaceEvent;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export type EngineErrorCode =
  | "ROOM_STARTED"
  | "ROOM_NOT_PLAYING"
  | "DUPLICATE_ANSWER"
  | "UNKNOWN_PLAYER"
  | "UNKNOWN_QUESTION"
  | "NOT_CURRENT_QUESTION"
  | "INVALID_ANSWER"
  | "INVALID_START_TIME"
  | "INVALID_SUBMISSION_TIME"
  | "ROOM_EXPIRED"
  | "INVALID_NICKNAME"
  | "INVALID_ROOM"
  | "TREASURE_CHOICE_REQUIRED"
  | "TREASURE_NOT_AVAILABLE"
  | "DUPLICATE_TREASURE_CHOICE"
  | "MAZE_MOVE_OUT_OF_ORDER"
  | "DUPLICATE_MAZE_MOVE"
  | "MAZE_MOVE_BLOCKED"
  | "MAZE_NO_MOVES"
  | "INVALID_MAZE_MOVE"
  | "INVALID_ESCAPE_ACTION"
  | "ESCAPE_ACTION_OUT_OF_ORDER"
  | "ESCAPE_NO_FOCUS"
  | "ESCAPE_LOCKED"
  | "ESCAPE_RETRY_ACTIVE"
  | "ESCAPE_COMPLETE"
  | "SPACE_CHOICE_REQUIRED"
  | "SPACE_NOT_AVAILABLE"
  | "SPACE_ACTION_OUT_OF_ORDER"
  | "DUPLICATE_SPACE_ACTION"
  | "INVALID_SPACE_ACTION"
  | "INVALID_KART_MOVE"
  | "KART_ITEM_NOT_READY";

export class EngineError extends Error {
  readonly code: EngineErrorCode;

  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

export interface CreateRoomInput {
  code: string;
  teacherEmail: string;
  durationSeconds: number;
  kartLaps?: number;
  allowLateJoin?: boolean;
  shuffleQuestions?: boolean;
  allowSteal?: boolean;
  allowScoreSwap?: boolean;
  mode?: RoomMode;
  playStyle?: PlayStyle;
  teamCount?: number;
  questions: Question[];
  createdAt: number;
}

export interface JoinPlayerInput {
  id: string;
  nickname: string;
  kartDesign?: string;
  kartColor?: string;
  classroomPrepare?: boolean;
  resumeTokenHash: string;
  joinedAt: number;
}

export interface SubmitAnswerInput {
  playerId: string;
  questionId: string;
  occurrenceIndex: number;
  answer: string;
  timedOut?: boolean;
  serverNow: number;
}

export interface ChooseTreasureInput {
  playerId: string;
  choiceId: string;
  serverNow: number;
}

export interface MazeMoveInput {
  playerId: string;
  seq: number;
  direction: MazeDirection;
  serverNow: number;
}

export interface EscapeActionInput {
  playerId: string;
  action: EscapeActionKind;
  seq: number;
  hotspotId?: string;
  code?: string;
  serverNow: number;
}

export interface EscapeActionResult {
  message: string;
}

export interface SpaceActionInput {
  playerId: string;
  action: SpaceActionKind;
  seq: number;
  planetId?: string;
  targetPlayerId?: string;
  serverNow: number;
}

export interface SpaceActionResult {
  action: SpaceActionKind;
  seq: number;
  kind: SpaceOutcomeKind;
  energy: number;
  amount?: number;
  targetNickname?: string;
  event: SpaceEvent;
}

export interface AnswerResult {
  questionId: string;
  occurrenceIndex: number;
  correct: boolean;
  correctAnswer?: string;
  scoreGain: number;
  score: number;
  streak: number;
  correctCount: number;
  answeredCount: number;
  treasureChoices?: TreasureChoiceView[];
  space?: SpacePlayerView;
}

export interface TreasureResult {
  choiceId: string;
  kind: TreasureEventKind;
  amount: number;
  score: number;
  targetNickname?: string;
  strategy?: TreasureStrategy;
  event?: LastTreasureEvent;
}

export interface MazeMoveResult {
  seq: number;
  x: number;
  y: number;
  moveCredits: number;
  event?: "key" | "treasure" | "trap" | "teleport" | "shield" | "encounter";
  starDust: number;
  starDustTransferred?: number;
  targetNickname?: string;
  blockedByShield?: boolean;
  blockedBySpawnProtection?: boolean;
}

export interface PublicLeaderboardEntry {
  rank: number;
  nickname: string;
  score: number;
  isSelf: boolean;
  starDust?: number;
  escape?: EscapeProgressSummary;
  spaceEnergy?: number;
  spaceShield?: number;
  playerId?: string;
  kart?: ReturnType<typeof kartView>;
}

export interface TeamLeaderboardEntry {
  rank: number;
  teamId: string;
  teamNumber: number;
  score: number;
  memberCount: number;
  isSelf?: boolean;
  escape?: EscapeProgressSummary;
}

export interface TeacherLeaderboardEntry {
  rank: number;
  playerId: string;
  nickname: string;
  score: number;
  accuracy: number;
  correctCount: number;
  answeredCount: number;
  averageResponseTimeMs: number | null;
  starDust?: number;
  teamId?: string;
  teamNumber?: number;
  escape?: EscapeProgressSummary;
  spaceEnergy?: number;
  spaceShield?: number;
  kart?: ReturnType<typeof kartView>;
}

export interface SafeQuestion {
  id: string;
  occurrenceIndex: number;
  kor: string;
  eng: string;
  opts: string[];
  level: number | string;
  type?: string;
  image?: string;
  imageUrl?: string;
}

export interface PublicRoomView {
  code: string;
  status: RoomStatus;
  durationSeconds: number;
  kartLaps?: number;
  allowLateJoin: boolean;
  shuffleQuestions: boolean;
  mode: RoomMode;
  playStyle: PlayStyle;
  teamCount?: number;
  startedAt?: number;
  finishedAt?: number;
  participantCount: number;
  questionCount: number;
  leaderboard: PublicLeaderboardEntry[];
  teamLeaderboard?: TeamLeaderboardEntry[];
  team?: TeamLeaderboardEntry;
  lastTreasureEvent?: LastTreasureEvent;
  lastSpaceEvent?: SpaceEvent;
  self?: TeacherLeaderboardEntry & {
    streak: number;
    currentQuestion?: SafeQuestion;
    lastAnswer?: AnswerRecord & { correctAnswer: string; prompt?: string };
    answeredQuestionIds: string[];
    treasureChoices?: TreasureChoiceView[];
    vaultRun?: VaultRunState;
    maze?: MazePlayerView;
    escape?: EscapePlayerView;
    space?: SpacePlayerView;
    kart?: ReturnType<typeof kartView>;
  };
}

export interface TeacherRoomView {
  code: string;
  status: RoomStatus;
  durationSeconds: number;
  kartLaps?: number;
  allowLateJoin: boolean;
  shuffleQuestions: boolean;
  mode: RoomMode;
  playStyle: PlayStyle;
  teamCount?: number;
  startedAt?: number;
  finishedAt?: number;
  participantCount: number;
  questionCount: number;
  leaderboard: TeacherLeaderboardEntry[];
  teamLeaderboard?: TeamLeaderboardEntry[];
  lastTreasureEvent?: LastTreasureEvent;
  lastSpaceEvent?: SpaceEvent;
}

export function createRoomState(input: CreateRoomInput): RoomState {
  const code = input.code.trim();
  const teacherEmail = input.teacherEmail.trim().toLowerCase();
  if (
    !/^\d{6}$/.test(code) ||
    !teacherEmail ||
    ![60, 180, 300, 420, 600].includes(input.durationSeconds) ||
    (input.allowLateJoin !== undefined && typeof input.allowLateJoin !== "boolean") ||
    (input.shuffleQuestions !== undefined && typeof input.shuffleQuestions !== "boolean") ||
    (input.allowSteal !== undefined && typeof input.allowSteal !== "boolean") ||
    (input.allowScoreSwap !== undefined && typeof input.allowScoreSwap !== "boolean") ||
    (input.kartLaps !== undefined && (input.mode !== "grammar_kart" || !validKartLaps(input.kartLaps))) ||
    (input.mode !== undefined && !(ROOM_MODES as readonly string[]).includes(input.mode)) ||
    (input.playStyle !== undefined && input.playStyle !== "individual" && input.playStyle !== "team") ||
    (input.playStyle === "team" && (!Number.isInteger(input.teamCount) || input.teamCount! < 2 || input.teamCount! > 4)) ||
    (input.playStyle !== "team" && input.teamCount !== undefined) ||
    !Number.isFinite(input.createdAt) ||
    input.createdAt < 0
  ) {
    throw new EngineError("INVALID_ROOM", "Room metadata is invalid.");
  }

  const seenIds = new Set<string>();
  const questions = input.questions.map((question) => {
    if (
      !question.id ||
      seenIds.has(question.id) ||
      question.opts.length < 2 ||
      !question.opts.includes(question.ans)
    ) {
      throw new EngineError("INVALID_ROOM", `Invalid question: ${question.id}`);
    }
    seenIds.add(question.id);
    return { ...question, opts: [...question.opts] };
  });

  if (questions.length === 0) {
    throw new EngineError("INVALID_ROOM", "A room needs at least one question.");
  }

  return {
    code,
    teacherEmail,
    status: "lobby",
    durationSeconds: input.durationSeconds,
    ...(input.mode === "grammar_kart" ? { kartLaps: input.kartLaps ?? 3 } : {}),
    allowLateJoin: input.allowLateJoin ?? true,
    shuffleQuestions: input.shuffleQuestions ?? true,
    allowSteal: input.allowSteal ?? true,
    allowScoreSwap: input.allowScoreSwap ?? true,
    mode: input.mode ?? "score_race",
    playStyle: input.playStyle ?? "individual",
    teamCount: input.playStyle === "team" ? input.teamCount : undefined,
    maze: input.mode === "maze_heist" ? createMazeState() : undefined,
    escapeRuns: input.mode === "grammar_escape" ? {} : undefined,
    questions,
    players: {},
    lastTreasureEvent: undefined,
    globalBombUsed: false,
    createdAt: input.createdAt,
  };
}

export function joinPlayer(
  state: RoomState,
  input: JoinPlayerInput,
): { state: RoomState; player: PlayerState } {
  const lateJoinAllowed = state.status === "playing" &&
    state.allowLateJoin &&
    state.startedAt !== undefined &&
    Number.isFinite(input.joinedAt) &&
    input.joinedAt < state.startedAt + state.durationSeconds * 1_000;
  if (state.status !== "lobby" && !lateJoinAllowed) {
    throw new EngineError("ROOM_STARTED", "This room has already started.");
  }

  const nickname = normalizeNickname(input.nickname);
  const kartDesign = input.kartDesign ?? "teal";
  const kartColor = input.kartColor ?? "cyan";
  if (state.mode === "grammar_kart" && (!KART_DESIGNS.includes(kartDesign as typeof KART_DESIGNS[number]) ||
    !KART_COLORS.includes(kartColor as typeof KART_COLORS[number]))) {
    throw new EngineError("INVALID_ROOM", "Choose an available kart design and color.");
  }
  if (!input.id || !input.resumeTokenHash || state.players[input.id]) {
    throw new EngineError("INVALID_NICKNAME", "Player identity is invalid.");
  }

  const questionIds = state.questions.map((question) => question.id);
  const questionOrder = state.shuffleQuestions
    ? shuffled(questionIds, `${state.code}:${input.id}:questions`)
    : questionIds;
  const optionOrders = Object.fromEntries(
    state.questions.map((question) => [
      question.id,
      shuffled(question.opts, `${state.code}:${input.id}:${question.id}:options`),
    ]),
  );
  const player: PlayerState = {
    id: input.id,
    nickname,
    resumeTokenHash: input.resumeTokenHash,
    joinedAt: input.joinedAt,
    lastSeenAt: input.joinedAt,
    score: 0,
    streak: 0,
    correct: 0,
    answered: 0,
    responseTimeTotalMs: 0,
    questionOrder,
    optionOrders,
    questionIndex: 0,
    questionStartedAt: state.status === "playing" && !(isIframeClassroomMode(state.mode) && input.classroomPrepare)
      ? Math.max(input.joinedAt, state.startedAt ?? input.joinedAt) : undefined,
    ...(isIframeClassroomMode(state.mode) && input.classroomPrepare ? { classroomPrepared: true, classroomReady: false } : {}),
    starDust: 0,
    vaultRun: state.mode === "treasure_heist" ? { unbanked: 0, depth: 0, shield: 1, switchCharge: 0 } : undefined,
    teamId: state.playStyle === "team" ? chooseTeamId(state) : undefined,
    maze: state.mode === "maze_heist"
      ? createMazePlayer(Object.keys(state.players).length)
      : undefined,
    space: state.mode === "space_raiders" ? createSpaceState() : undefined,
    kart: state.mode === "grammar_kart" ? createKart(state.status === "playing" ? input.joinedAt : state.createdAt, kartDesign, kartColor, state.kartLaps ?? 1) : undefined,
  };

  const escapeRuns = state.mode === "grammar_escape"
    ? {
        ...(state.escapeRuns ?? {}),
        [escapeRunKey(state, player)]: (state.escapeRuns ?? {})[escapeRunKey(state, player)] ?? createEscapeRun(),
      }
    : state.escapeRuns;

  return {
    state: {
      ...state,
      players: { ...state.players, [player.id]: player },
      escapeRuns,
    },
    player: clonePlayer(player),
  };
}

export function startRoom(state: RoomState, startedAt: number): RoomState {
  if (state.status !== "lobby") {
    throw new EngineError("ROOM_STARTED", "This room has already started.");
  }
  if (!Number.isFinite(startedAt) || startedAt < state.createdAt) {
    throw new EngineError("INVALID_START_TIME", "The room start time is invalid.");
  }
  // A browser student preloads its child in the lobby. A bounded common
  // start barrier gives slow devices time to finish, without moving the clock
  // after the match has started or allowing one device to block it indefinitely.
  const waiting = isIframeClassroomMode(state.mode) &&
    Object.values(state.players).some(player => player.classroomPrepared && !player.classroomReady);
  const startAt = startedAt + (waiting ? CLASSROOM_PREPARE_MS : 0);
  const players = Object.fromEntries(
    Object.entries(state.players).map(([playerId, player]) => [
      playerId,
      {
        ...player,
        questionIndex: 0,
        questionStartedAt: player.classroomPrepared ? undefined : startAt,
        maze: player.maze ? { ...player.maze } : undefined,
        space: player.space ? cloneSpaceState(player.space) : undefined,
        kart: player.kart ? createKart(startedAt, player.kart.design, player.kart.color, state.kartLaps ?? 1) : undefined,
      },
    ]),
  );
  return { ...state, status: "playing", startedAt: startAt, players };
}

export function prepareClassroomPlayer(state: RoomState, playerId: string, now: number, ready = false): RoomState {
  const player = state.players[playerId];
  if (!isIframeClassroomMode(state.mode) || !player || state.status === "finished") {
    throw new EngineError("ROOM_NOT_PLAYING", "Classroom game is unavailable.");
  }
  const resettingLobbyReady = state.status === "lobby" && player.classroomPrepared && player.classroomReady && !ready;
  if (player.classroomPrepared && !resettingLobbyReady && (!ready || player.classroomReady)) return state;
  const next = {
    ...state,
    players: { ...state.players, [playerId]: {
      ...player,
      classroomPrepared: true,
      classroomReady: resettingLobbyReady ? false : Boolean(player.classroomReady || ready),
      // First enlistment suppresses the next question until the child requests it.
      questionStartedAt: player.classroomPrepared ? player.questionStartedAt : undefined,
    } },
  };
  if (next.status === "playing" && next.startedAt !== undefined && now < next.startedAt &&
    Object.values(next.players).every(p => !p.classroomPrepared || p.classroomReady)) {
    // The barrier is still open. Release everyone on the same server timestamp.
    return { ...next, startedAt: now, players: Object.fromEntries(Object.entries(next.players).map(([id, p]) =>
      [id, { ...p, questionStartedAt: p.classroomPrepared ? undefined : now }])) };
  }
  return next;
}

export function releaseClassroomQuestion(state: RoomState, playerId: string, serverNow: number): RoomState {
  const player = state.players[playerId];
  if (!isIframeClassroomMode(state.mode) || !player?.classroomPrepared || !player.classroomReady ||
    state.status !== "playing" || state.startedAt === undefined || serverNow < state.startedAt) {
    throw new EngineError("ROOM_NOT_PLAYING", "Wait for the classroom game to begin.");
  }
  if (serverNow >= state.startedAt + state.durationSeconds * 1000) {
    throw new EngineError("ROOM_EXPIRED", "The room time has expired.");
  }
  // Retries, reconnects and duplicate requests must never reset exposure time.
  if (player.questionStartedAt !== undefined) return state;
  return { ...state, players: { ...state.players, [playerId]: { ...player, questionStartedAt: serverNow } } };
}

export function submitAnswer(
  state: RoomState,
  input: SubmitAnswerInput,
): { state: RoomState; result: AnswerResult } {
  if (state.status !== "playing") {
    throw new EngineError("ROOM_NOT_PLAYING", "The room is not accepting answers.");
  }

  const player = state.players[input.playerId];
  if (!player) {
    throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  }
  if (state.mode === "grammar_kart" && player.kart && advanceKart(player.kart, input.serverNow).finishedAt) {
    throw new EngineError("ROOM_NOT_PLAYING", "This racer has finished.");
  }
  if (state.mode === "grammar_escape" && escapeRunForPlayer(state, player)?.escapedAt !== undefined) {
    throw new EngineError("ESCAPE_COMPLETE", "The escape has already been completed.");
  }
  if (state.mode === "treasure_heist" && player.pendingTreasureChoices?.length) {
    throw new EngineError(
      "TREASURE_CHOICE_REQUIRED",
      "Choose a treasure chest before answering the next question.",
    );
  }
  if (state.mode === "space_raiders" && (player.space?.pendingPlanets?.length || player.space?.pendingEffect)) {
    throw new EngineError("SPACE_CHOICE_REQUIRED", "Choose a planet before answering the next question.");
  }

  if (!Number.isInteger(input.occurrenceIndex) || input.occurrenceIndex < 0) {
    throw new EngineError("NOT_CURRENT_QUESTION", "The question occurrence is invalid.");
  }
  if (input.occurrenceIndex < player.questionIndex) {
    throw new EngineError(
      "DUPLICATE_ANSWER",
      "This player already answered this question occurrence.",
    );
  }
  if (input.occurrenceIndex > player.questionIndex) {
    throw new EngineError(
      "NOT_CURRENT_QUESTION",
      "The submitted question is not the player's current question.",
    );
  }
  const currentQuestionId = questionIdForOccurrence(state, player, player.questionIndex);
  if (input.questionId !== currentQuestionId) {
    throw new EngineError(
      "NOT_CURRENT_QUESTION",
      "The submitted question is not the player's current question.",
    );
  }
  if (state.mode === "grammar_kart" && (!player.kart ||
    advanceKart(player.kart, input.serverNow).distance < kartQuestionMark(player.questionIndex, state.kartLaps))) {
    throw new EngineError("NOT_CURRENT_QUESTION", "Reach the next checkpoint before answering.");
  }
  const question = state.questions.find((candidate) => candidate.id === input.questionId);
  if (!question) {
    throw new EngineError("UNKNOWN_QUESTION", "The question is not in this room.");
  }
  const timedMode = isClassroomMode(state.mode) || state.mode === "grammar_kart";
  const spellOut = isVerbFormInput(question);
  if (typeof input.answer !== "string") throw new EngineError("INVALID_ANSWER", "Enter a valid answer.");
  const answer = spellOut ? input.answer.trim().toLowerCase() : input.answer;
  const classroomTimeout = timedMode && input.answer === "" && (!spellOut || input.timedOut === true);
  if (!classroomTimeout && (spellOut ? !answer || answer.length > 48 : !question.opts.includes(answer))) {
    throw new EngineError("INVALID_ANSWER", "Enter a valid answer.");
  }

  const durationMs = state.durationSeconds * 1_000;
  if (
    !Number.isFinite(input.serverNow) ||
    state.startedAt === undefined ||
    player.questionStartedAt === undefined ||
    input.serverNow < player.questionStartedAt || input.serverNow < state.startedAt
  ) {
    throw new EngineError("INVALID_SUBMISSION_TIME", "The submission time is invalid.");
  }
  if (input.serverNow >= state.startedAt + durationMs) {
    throw new EngineError("ROOM_EXPIRED", "The room time has expired.");
  }
  const correct = !classroomTimeout && answer === (spellOut ? question.ans.trim().toLowerCase() : question.ans);
  const streak = correct ? player.streak + 1 : 0;
  const scoreGain = correct ? 100 + Math.min(streak - 1, 5) * 10 : 0;
  const checkpointAt = state.mode === "grammar_kart" && player.kart
    ? advanceKart(player.kart, input.serverNow).checkpointsAt[player.questionIndex] : undefined;
  const responseTimeMs = Math.round(input.serverNow - (checkpointAt ?? player.questionStartedAt));
  const answerRecord: AnswerRecord = {
    occurrenceIndex: input.occurrenceIndex,
    questionId: input.questionId,
    correct,
    selectedAnswer: input.answer,
    responseTimeMs,
    scoreGain,
    submittedAt: input.serverNow,
  };
  const nextMaze = state.mode === "maze_heist"
    ? updateMazeAfterAnswer(player.maze ?? createMazePlayer(0), correct, responseTimeMs, streak, input.serverNow)
    : undefined;
  const nextVaultRun = state.mode === "treasure_heist" && correct
    ? { ...(player.vaultRun ?? { unbanked: 0, depth: 0, shield: 1, switchCharge: 0 }), unbanked: (player.vaultRun?.unbanked ?? 0) + 50,
      switchCharge: (player.correct + 1) % 3 === 0 ? 1 : (player.vaultRun?.switchCharge ?? 0) }
    : player.vaultRun;
  const nextTreasureChoices = state.mode === "treasure_heist" && correct
    ? createTreasureChoices(state, player.id, input.occurrenceIndex, nextVaultRun, input.serverNow)
    : undefined;
  const nextSpace = state.mode === "space_raiders"
    ? correct
      ? createSpacePending({ ...(player.space ?? createSpaceState()), explorationStreak: Math.min(SPACE_MAX_EXPLORATION_STREAK, (player.space?.explorationStreak ?? 0) + 1) }, input.occurrenceIndex)
      : { ...cloneSpaceState(player.space ?? createSpaceState()), explorationStreak: 0, pendingPlanets: undefined, pendingEffect: undefined }
    : player.space;
  const nextPlayer: PlayerState = {
    ...player,
    score: state.mode === "maze_heist" ? Number((nextMaze as unknown as MazePlayerV2)?.bankedLoot || 0) : player.score + scoreGain,
    streak,
    correct: player.correct + (correct ? 1 : 0),
    answered: player.answered + 1,
    responseTimeTotalMs: player.responseTimeTotalMs + responseTimeMs,
    lastSeenAt: input.serverNow,
    lastAnswer: answerRecord,
    questionIndex: player.questionIndex + 1,
    questionStartedAt: player.classroomPrepared ? undefined : input.serverNow,
    starDust: player.starDust ?? 0,
    maze: nextMaze,
    vaultRun: nextVaultRun,
    pendingTreasureChoices: nextTreasureChoices,
    space: nextSpace,
    kart: state.mode === "grammar_kart" && player.kart ? rewardKart(player.kart, correct, input.serverNow) : player.kart,
  };
  const stateWithAnswer: RoomState = {
    ...state,
    players: { ...state.players, [player.id]: nextPlayer },
    globalBombUsed: nextTreasureChoices?.some((choice) => choice.mystery?.kind === "global_bomb")
      ? true
      : state.globalBombUsed,
  };
  const nextState = state.mode === "grammar_escape"
    ? addEscapeFocus(stateWithAnswer, nextPlayer, correct)
    : stateWithAnswer;

  return {
    state: nextState,
    result: {
      questionId: input.questionId,
      occurrenceIndex: input.occurrenceIndex,
      correct,
      ...(isClassroomMode(state.mode) || state.mode === "grammar_kart" ? { correctAnswer: question.ans } : {}),
      scoreGain,
      score: nextPlayer.score,
      streak,
      correctCount: nextPlayer.correct,
      answeredCount: nextPlayer.answered,
      ...(state.mode === "grammar_kart" && correct ? { reward: nextPlayer.kart?.lastCue?.kind?.replace("reward_", "") } : {}),
      treasureChoices: nextPlayer.pendingTreasureChoices?.map(toTreasureChoiceView),
      space: state.mode === "space_raiders" ? spacePlayerView(stateWithAnswer, nextPlayer) : undefined,
    },
  };
}

export function settleKartRace(state: RoomState, now: number, movedPlayerId?: string): RoomState {
  if (state.mode !== "grammar_kart" || state.status !== "playing") return state;
  const players = Object.fromEntries(Object.entries(state.players).map(([id, player]) =>
    [id, player.kart ? { ...player, kart: advanceKart(player.kart, now) } : player]));
  for (const [ownerId, owner] of Object.entries(players)) {
    const banana = owner.kart?.banana;
    if (!banana || banana.until <= now) continue;
    for (const [targetId, target] of Object.entries(players)) {
      if (targetId === ownerId || !target.kart || target.kart.finishedAt) continue;
      const old = state.players[targetId]?.kart?.distance ?? target.kart.distance;
      if (old < banana.at && target.kart.distance >= banana.at && Math.abs(target.kart.lane - banana.lane) < .3 && now >= target.kart.hitUntil) {
        const blocked = now < target.kart.shieldUntil;
        players[targetId] = { ...target, kart: { ...target.kart, slowUntil: blocked ? target.kart.slowUntil : now + 2500,
          slipUntil: blocked ? target.kart.slipUntil : now + 1700, hitUntil: now + 1600,
          lastCue: { kind: blocked ? "shield_block" : "banana_hit", at: now, from: ownerId, target: targetId } } };
        players[ownerId] = { ...owner, kart: { ...owner.kart!, banana: undefined } };
        break;
      }
    }
  }
  const ordered = Object.entries(players).filter(([, p]) => p.kart && !p.kart.finishedAt && p.kart.distance > 40)
    .sort((a, b) => (a[1].kart?.distance ?? 0) - (b[1].kart?.distance ?? 0));
  for (let i = 0; i < ordered.length; i++) for (let j = i + 1; j < ordered.length; j++) {
    const [leftId] = ordered[i], [rightId] = ordered[j];
    const left = players[leftId].kart!, right = players[rightId].kart!;
    const gap = right.distance - left.distance;
    if (gap > 4) break;
    if (gap < .8 && movedPlayerId !== leftId && movedPlayerId !== rightId) continue;
    if (Math.abs(right.lane - left.lane) > .18 || now < left.hitUntil || now < right.hitUntil) continue;
    players[leftId] = { ...players[leftId], kart: { ...left, lane: Math.max(-.88, Math.min(.88, left.lane + (left.lane <= right.lane ? -.1 : .1))),
      slowUntil: now < left.shieldUntil ? left.slowUntil : now + 1100, hitUntil: now + 1100,
      lastCue: { kind: "contact", at: now, from: rightId, target: leftId } } };
    players[rightId] = { ...players[rightId], kart: { ...right, lane: Math.max(-.88, Math.min(.88, right.lane + (right.lane <= left.lane ? -.1 : .1))),
      slowUntil: now < right.shieldUntil ? right.slowUntil : now + 1100, hitUntil: now + 1100,
      lastCue: { kind: "contact", at: now, from: leftId, target: rightId } } };
  }
  for (const [id, racer] of Object.entries(players)) {
    const kart = racer.kart;
    if (!kart || kart.finishedAt) continue;
    const drafting = Object.entries(players).some(([otherId, other]) => otherId !== id && other.kart &&
      other.kart.distance - kart.distance > 9 && other.kart.distance - kart.distance < 48 && Math.abs(other.kart.lane - kart.lane) < .2);
    const elapsed = Math.max(0, Math.min(1000, now - (state.players[id]?.kart?.updatedAt ?? now)));
    const draftMs = drafting ? kart.draftMs + elapsed : 0;
    players[id] = { ...racer, kart: { ...kart, draftMs, draftUntil: draftMs > 1500 ? now + 600 : kart.draftUntil } };
  }
  return { ...state, players };
}

export function kartAction(state: RoomState, input: { playerId: string; action: "move" | "item" | "weapon"; lane?: number; seq?: number; weapon?: KartWeapon; serverNow: number }) {
  if (state.mode !== "grammar_kart" || state.status !== "playing" || state.startedAt === undefined ||
    input.serverNow >= state.startedAt + state.durationSeconds * 1000) {
    throw new EngineError("ROOM_NOT_PLAYING", "The race is not active.");
  }
  const player = state.players[input.playerId];
  if (!player?.kart) throw new EngineError("UNKNOWN_PLAYER", "The racer is not in this room.");
  if (advanceKart(player.kart, input.serverNow).finishedAt) {
    throw new EngineError("ROOM_NOT_PLAYING", "This racer has finished.");
  }
  const shooter = advanceKart(player.kart, input.serverNow);
  const weapon = input.action === "weapon" ? input.weapon || player.kart.heldItem : undefined;
  const ahead = weapon === "missile" ? Object.values(state.players).filter(other => other.id !== player.id && other.kart)
    .map(other => ({ other, kart: advanceKart(other.kart!, input.serverNow) }))
    .filter(row => row.kart.distance > shooter.distance && row.kart.distance - shooter.distance < 220 && !row.kart.finishedAt)
    .sort((a,b) => a.kart.distance - b.kart.distance)[0] : undefined;
  if (weapon === "missile" && !ahead) throw new EngineError("KART_ITEM_NOT_READY", "앞차가 있을 때 미사일을 발사할 수 있어요.");
  let kart: KartState;
  try {
    kart = input.action === "move"
      ? steerKart(player.kart, input.lane!, input.seq!, input.serverNow)
      : input.action === "item" ? useKartItem(player.kart, input.serverNow) : useKartWeapon(player.kart, input.serverNow, input.weapon);
  } catch (error) {
    const code = error instanceof Error && error.message === "KART_ITEM_NOT_READY" ? "KART_ITEM_NOT_READY" : "INVALID_KART_MOVE";
    throw new EngineError(code, code === "KART_ITEM_NOT_READY" ? "아이템이 아직 준비되지 않았어요." : "Invalid steering update.");
  }
  const nextPlayer = { ...player, kart, score: Math.round(kart.distance), lastSeenAt: input.serverNow };
  let nextState = { ...state, players: { ...state.players, [player.id]: nextPlayer } };
  if (input.action === "weapon" && weapon === "missile") {
    if (ahead) {
      const blocked = input.serverNow < ahead.kart.shieldUntil || input.serverNow < ahead.kart.hitUntil;
      kart.lastCue = { kind: "missile", at: input.serverNow, from: player.id, target: ahead.other.id, blocked };
      nextState.players[player.id] = { ...nextState.players[player.id], kart };
      nextState.players[ahead.other.id] = { ...ahead.other, kart: { ...ahead.kart,
        slowUntil: blocked ? ahead.kart.slowUntil : input.serverNow + 2500,
        hitUntil: blocked ? ahead.kart.hitUntil : input.serverNow + 1600,
        lastCue: { kind: blocked ? "shield_block" : "missile_hit", at: input.serverNow, from: player.id, target: ahead.other.id, blocked } } };
    }
  }
  nextState = settleKartRace(nextState, input.serverNow,
    input.action === "move" && Math.abs(kart.lane - player.kart.lane) > .02 ? player.id : undefined);
  return { state: nextState, result: { ...kartView(kart, input.serverNow), action: input.action } };
}

function mazeMoveLegacy(
  state: RoomState,
  input: MazeMoveInput,
): { state: RoomState; result: MazeMoveResult } {
  if (state.status !== "playing") {
    throw new EngineError("ROOM_NOT_PLAYING", "The room is not accepting moves.");
  }
  if (state.mode !== "maze_heist" || !state.maze) {
    throw new EngineError("INVALID_MAZE_MOVE", "Maze moves are not available in this room.");
  }
  if (!Number.isFinite(input.serverNow) || state.startedAt === undefined ||
    input.serverNow < state.startedAt ||
    input.serverNow >= state.startedAt + state.durationSeconds * 1_000) {
    throw new EngineError("ROOM_EXPIRED", "The room time has expired.");
  }
  const player = state.players[input.playerId];
  if (!player) throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  const maze = player.maze;
  if (!maze) throw new EngineError("INVALID_MAZE_MOVE", "The player's maze state is invalid.");
  if (!Number.isInteger(input.seq) || input.seq < 0) {
    throw new EngineError("INVALID_MAZE_MOVE", "The move sequence is invalid.");
  }
  if (input.seq < maze.nextMoveSeq) {
    throw new EngineError("DUPLICATE_MAZE_MOVE", "This maze move was already applied.");
  }
  if (input.seq > maze.nextMoveSeq) {
    throw new EngineError("MAZE_MOVE_OUT_OF_ORDER", "The maze move sequence is out of order.");
  }
  if (!["up", "down", "left", "right"].includes(input.direction)) {
    throw new EngineError("INVALID_MAZE_MOVE", "The maze direction is invalid.");
  }
  if (maze.moveCredits <= 0) throw new EngineError("MAZE_NO_MOVES", "No maze moves remain.");
  const deltas: Record<MazeDirection, [number, number]> = {
    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
    right: [1, 0],
  };
  const delta = deltas[input.direction];
  const nextX = maze.x + delta[0];
  const nextY = maze.y + delta[1];
  if (mazeTile(state.maze, nextX, nextY) === "wall" || mazeTile(state.maze, nextX, nextY) === undefined) {
    throw new EngineError("MAZE_MOVE_BLOCKED", "That maze move is blocked.");
  }

  const nextMaze: MazePlayerState = {
    ...maze,
    x: nextX,
    y: nextY,
    moveCredits: maze.moveCredits - 1,
    nextMoveSeq: maze.nextMoveSeq + 1,
  };
  const players: Record<string, PlayerState> = Object.fromEntries(
    Object.entries(state.players).map(([id, candidate]) => [id, {
      ...candidate,
      starDust: candidate.starDust ?? 0,
      maze: candidate.maze ? { ...candidate.maze } : undefined,
    }]),
  );
  const mover = { ...players[player.id], maze: nextMaze };
  let event: MazeMoveResult["event"];
  const tile = mazeTile(state.maze, nextX, nextY);
  const tileEffect = applyMazeTile(mover, tile, input.serverNow, state.maze, nextX, nextY);
  players[player.id] = tileEffect.player;
  event = tileEffect.event;

  const encounter = applyMazeEncounter(state, players, player.id, input.serverNow);
  players[player.id] = encounter.mover;
  if (encounter.targetId && encounter.target) players[encounter.targetId] = encounter.target;
  if (encounter.event) event = encounter.event;
  const nextState: RoomState = {
    ...state,
    maze: {
      ...state.maze,
      pairCooldowns: encounter.pairCooldowns,
      collectedTreasures: tileEffect.collectedTreasures,
    },
    players,
  };
  return {
    state: nextState,
    result: {
      seq: input.seq,
      x: encounter.mover.maze!.x,
      y: encounter.mover.maze!.y,
      moveCredits: encounter.mover.maze!.moveCredits,
      event,
      starDust: encounter.mover.starDust,
      starDustTransferred: encounter.transferred || undefined,
      targetNickname: encounter.targetNickname,
      blockedByShield: encounter.blockedByShield || undefined,
      blockedBySpawnProtection: encounter.blockedBySpawnProtection || undefined,
    },
  };
}

export function mazeMove(
  state: RoomState,
  input: MazeMoveInput,
): { state: RoomState; result: MazeMoveResult } {
  if (state.status !== "playing" || state.mode !== "maze_heist" || !state.maze) throw new EngineError("INVALID_MAZE_MOVE", "Maze moves are unavailable.");
  if (!Number.isFinite(input.serverNow) || state.startedAt === undefined || input.serverNow >= state.startedAt + state.durationSeconds * 1_000) throw new EngineError("ROOM_EXPIRED", "The room time has expired.");
  const player = state.players[input.playerId];
  if (!player?.maze) throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  const rivals: MazeRivalV2[] = Object.values(state.players).filter((candidate) => candidate.id !== player.id && candidate.maze).map((candidate) => ({
    ...(candidate.maze as unknown as MazePlayerV2), id: candidate.id, nickname: candidate.nickname, teamId: candidate.teamId,
  }));
  let moved;
  try {
    moved = moveMazePlayerV2(state.maze as unknown as MazeArenaV2, player.maze as unknown as MazePlayerV2, rivals, input.direction, input.seq, {
      serverNow: input.serverNow, playerId: player.id, teamId: player.teamId, allowSteal: state.allowSteal !== false,
    });
  } catch (error) {
    const code = String((error as Error).message) as EngineErrorCode;
    throw new EngineError(code, code);
  }
  const players = { ...state.players, [player.id]: { ...player, maze: moved.player as unknown as MazePlayerState, score: moved.player.bankedLoot } };
  for (const rival of moved.rivals) if (players[rival.id]) players[rival.id] = { ...players[rival.id], maze: rival as unknown as MazePlayerState, score: rival.bankedLoot };
  return { state: { ...state, maze: moved.arena as unknown as MazeState, players }, result: {
    seq: input.seq, x: moved.player.x, y: moved.player.y, moveCredits: moved.player.moveCredits,
    event: moved.event as MazeMoveResult["event"], starDust: moved.player.bankedLoot, starDustTransferred: moved.amount || undefined, targetNickname: moved.targetNickname,
  } };
}

export function chooseTreasure(
  state: RoomState,
  input: ChooseTreasureInput,
): { state: RoomState; result: TreasureResult } {
  if (state.status !== "playing") {
    throw new EngineError("ROOM_NOT_PLAYING", "The room is not accepting answers.");
  }
  if (!Number.isFinite(input.serverNow) || state.startedAt === undefined ||
    input.serverNow < state.startedAt ||
    input.serverNow >= state.startedAt + state.durationSeconds * 1_000) {
    throw new EngineError("ROOM_EXPIRED", "The room time has expired.");
  }
  const player = state.players[input.playerId];
  if (!player) throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  const pending = player.pendingTreasureChoices;
  if (!pending?.length) {
    if (player.consumedTreasureChoiceIds?.includes(input.choiceId)) {
      throw new EngineError("DUPLICATE_TREASURE_CHOICE", "This treasure choice was already used.");
    }
    throw new EngineError("TREASURE_NOT_AVAILABLE", "There is no treasure choice to use.");
  }
  const choice = pending.find((candidate) => candidate.id === input.choiceId);
  if (!choice) {
    throw new EngineError("TREASURE_NOT_AVAILABLE", "This treasure choice is not available.");
  }

  const players = Object.fromEntries(
    Object.entries(state.players).map(([id, candidate]) => [id, { ...candidate }]),
  );
  if (choice.strategy === "mystery") {
    return chooseMysteryTreasure(state, players, player.id, pending, choice, input.serverNow);
  }
  const chooser = { ...players[player.id] };
  if (chooser.vaultRun && choice.strategy && ["bank", "dive", "raid", "switch"].includes(choice.strategy)) {
    const run = { ...chooser.vaultRun };
    let kind: TreasureOutcomeKind = choice.kind;
    let amount = 0;
    let targetNickname: string | undefined;
    if (choice.strategy === "bank") {
      amount = run.unbanked; chooser.score += amount; run.unbanked = 0; run.depth = 0;
    } else if (choice.strategy === "dive") {
      if (choice.kind === "trap") {
        const saved = run.shield > 0 ? Math.ceil(run.unbanked / 2) : 0;
        amount = run.unbanked - saved; run.unbanked = saved;
        if (run.shield > 0) run.shield -= 1;
      } else {
        amount = choice.amount; run.unbanked += amount; run.depth = Math.min(4, run.depth + 1);
      }
    } else if (choice.strategy === "raid") {
      const target = choice.targetPlayerId ? players[choice.targetPlayerId] : undefined;
      if (target?.vaultRun) {
        const targetRun = { ...target.vaultRun }; targetNickname = target.nickname;
        if (targetRun.shield > 0) { targetRun.shield -= 1; kind = "trap"; }
        else { amount = Math.min(choice.amount, targetRun.unbanked, 60); targetRun.unbanked -= amount; run.unbanked += amount; }
        players[target.id] = { ...target, vaultRun: targetRun };
      }
    } else {
      const target = choice.targetPlayerId ? players[choice.targetPlayerId] : undefined;
      if (!target || target.id === chooser.id || (chooser.teamId && chooser.teamId === target.teamId) || input.serverNow - target.lastSeenAt > 30_000) {
        throw new EngineError("TREASURE_NOT_AVAILABLE", "This score switch target is unavailable.");
      }
      targetNickname = target.nickname;
      const targetRun = target.vaultRun ? { ...target.vaultRun } : undefined;
      if (targetRun?.shield) { targetRun.shield -= 1; kind = "trap"; players[target.id] = { ...target, vaultRun: targetRun }; }
      else { const targetScore = target.score; players[target.id] = { ...target, score: chooser.score }; chooser.score = targetScore; }
      run.switchCharge = 0;
    }
    players[player.id] = { ...chooser, vaultRun: run, lastSeenAt: input.serverNow, pendingTreasureChoices: undefined,
      consumedTreasureChoiceIds: [...(player.consumedTreasureChoiceIds ?? []), ...pending.map((item) => item.id)].slice(-6) };
    return { state: { ...state, players }, result: { choiceId: choice.id, kind, amount, score: chooser.score, targetNickname, strategy: choice.strategy } };
  }
  let score = chooser.score;
  let targetNickname: string | undefined;
  if (choice.kind === "safe_bonus") {
    score += choice.amount;
  } else if (choice.kind === "loot") {
    const target = choice.targetPlayerId ? players[choice.targetPlayerId] : undefined;
    if (target) {
      const victim = { ...target, score: Math.max(0, target.score - choice.amount) };
      players[target.id] = victim;
      targetNickname = target.nickname;
      score += target.score - victim.score;
    }
  } else if (choice.kind === "share") {
    for (const [id, candidate] of Object.entries(players)) {
      if (state.playStyle !== "team" || candidate.teamId === chooser.teamId) {
        players[id] = { ...candidate, score: candidate.score + choice.amount };
      }
    }
    score = players[player.id].score;
  } else {
    score = Math.max(0, score - choice.amount);
  }
  players[player.id] = {
    ...chooser,
    score,
    lastSeenAt: input.serverNow,
    pendingTreasureChoices: undefined,
    consumedTreasureChoiceIds: [
      ...(player.consumedTreasureChoiceIds ?? []),
      ...pending.map((candidate) => candidate.id),
    ].slice(-6),
  };
  return {
    state: { ...state, players },
    result: {
      choiceId: choice.id,
      kind: choice.kind,
      amount: choice.kind === "loot" && choice.targetPlayerId && players[choice.targetPlayerId]
        ? Math.min(choice.amount, state.players[choice.targetPlayerId].score)
        : choice.amount,
      score,
      targetNickname,
    },
  };
}

function chooseMysteryTreasure(
  state: RoomState,
  players: Record<string, PlayerState>,
  playerId: string,
  pending: TreasureChoice[],
  choice: TreasureChoice,
  serverNow: number,
): { state: RoomState; result: TreasureResult } {
  const resolution = choice.mystery;
  if (!resolution) {
    throw new EngineError("TREASURE_NOT_AVAILABLE", "This mystery choice is unavailable.");
  }
  const actor = players[playerId];
  if (!actor) throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  const before = treasureBalances(players);
  let kind = resolution.kind;
  let amount = 0;
  let targetNickname: string | undefined;

  if (kind === "global_bomb" &&
    (!isGlobalBombWindow(state, serverNow) || state.lastTreasureEvent?.kind === "global_bomb")) {
    kind = "safe_bonus";
  }

  if (kind === "double" || kind === "triple") {
    const run = { ...(actor.vaultRun ?? emptyVaultRun()) };
    const multiplier = kind === "double" ? 2 : 3;
    const cap = kind === "double" ? TREASURE_MYSTERY_DOUBLE_CAP : TREASURE_MYSTERY_TRIPLE_CAP;
    const nextUnbanked = Math.max(run.unbanked, 50) * multiplier;
    amount = Math.min(nextUnbanked - run.unbanked, cap);
    const cappedUnbanked = run.unbanked + amount;
    players[playerId] = { ...actor, vaultRun: { ...run, unbanked: cappedUnbanked } };
  } else if (kind === "donate") {
    const target = resolution.targetPlayerId ? players[resolution.targetPlayerId] : undefined;
    const run = { ...(actor.vaultRun ?? emptyVaultRun()) };
    const transfer = Math.floor(run.unbanked / 2);
    if (!target || transfer <= 0) {
      kind = "safe_bonus";
      amount = TREASURE_MYSTERY_SAFE_BONUS;
      players[playerId] = { ...actor, score: actor.score + amount };
    } else {
      const targetRun = { ...(target.vaultRun ?? emptyVaultRun()) };
      run.unbanked -= transfer;
      targetRun.unbanked += transfer;
      targetNickname = target.nickname;
      players[playerId] = { ...actor, vaultRun: run };
      players[target.id] = { ...target, vaultRun: targetRun };
      amount = transfer;
    }
  } else if (kind === "gift") {
    const target = resolution.targetPlayerId ? players[resolution.targetPlayerId] : undefined;
    if (!target) {
      kind = "safe_bonus";
      amount = TREASURE_MYSTERY_SAFE_BONUS;
      players[playerId] = { ...actor, score: actor.score + amount };
    } else {
      targetNickname = target.nickname;
      players[target.id] = { ...target, score: target.score + 100 };
      amount = 100;
    }
  } else if (kind === "angel") {
    const target = resolution.targetPlayerId ? players[resolution.targetPlayerId] : undefined;
    if (!target) {
      kind = "safe_bonus";
      amount = TREASURE_MYSTERY_SAFE_BONUS;
      players[playerId] = { ...actor, score: actor.score + amount };
    } else {
      const targetRun = { ...(target.vaultRun ?? emptyVaultRun()) };
      targetNickname = target.nickname;
      amount = Math.min(targetRun.unbanked, TREASURE_MYSTERY_ANGEL_CAP);
      targetRun.unbanked += amount;
      players[target.id] = { ...target, vaultRun: targetRun };
    }
  } else if (kind === "global_bomb") {
    for (const [id, candidate] of Object.entries(players)) {
      players[id] = {
        ...candidate,
        score: 0,
        vaultRun: candidate.vaultRun
          ? { ...candidate.vaultRun, unbanked: 0 }
          : candidate.vaultRun,
      };
    }
  } else if (kind === "safe_bonus") {
    amount = TREASURE_MYSTERY_SAFE_BONUS;
    players[playerId] = { ...actor, score: actor.score + amount };
  } else {
    throw new EngineError("TREASURE_NOT_AVAILABLE", "This mystery effect is unavailable.");
  }

  const event: LastTreasureEvent = {
    id: `treasure-event:${choice.id}`,
    kind,
    title: treasureEventTitle(kind),
    description: treasureEventDescription(kind, targetNickname, amount),
    actorNickname: actor.nickname,
    affectedPlayers: treasureEventPlayers(before, players),
    createdAt: serverNow,
  };
  const currentActor = players[playerId];
  players[playerId] = {
    ...currentActor,
    lastSeenAt: serverNow,
    pendingTreasureChoices: undefined,
    consumedTreasureChoiceIds: [
      ...(actor.consumedTreasureChoiceIds ?? []),
      ...pending.map((candidate) => candidate.id),
    ].slice(-6),
  };
  const nextState: RoomState = {
    ...state,
    players,
    lastTreasureEvent: event,
    globalBombUsed: kind === "global_bomb" ? true : state.globalBombUsed,
  };
  return {
    state: nextState,
    result: {
      choiceId: choice.id,
      kind,
      amount,
      score: players[playerId].score,
      targetNickname,
      strategy: "mystery",
      event,
    },
  };
}

function createSpaceState(): SpacePlayerState {
  return { energy: 0, shield: 0, explorationStreak: 0, seq: 0, exploredPlanetIds: [] };
}

function cloneSpaceState(space: SpacePlayerState): SpacePlayerState {
  return {
    ...space,
    shield: Math.min(SPACE_MAX_SHIELD, Math.max(0, space.shield ?? 0)),
    explorationStreak: Math.min(SPACE_MAX_EXPLORATION_STREAK, Math.max(0, space.explorationStreak ?? 0)),
    pendingPlanets: space.pendingPlanets?.map((planet) => ({ ...planet })),
    pendingEffect: space.pendingEffect ? { ...space.pendingEffect } : undefined,
    exploredPlanetIds: [...space.exploredPlanetIds],
    lastEvent: space.lastEvent ? { ...space.lastEvent } : undefined,
  };
}

function createSpacePending(space: SpacePlayerState, occurrenceIndex: number): SpacePlayerState {
  const labels: SpacePlanetChoice[] = [
    { id: `planet:${occurrenceIndex}:cyan`, label: "네온 해류", color: "cyan", strategy: "safe" },
    { id: `planet:${occurrenceIndex}:violet`, label: "보라 성운", color: "violet", strategy: "risky" },
    { id: `planet:${occurrenceIndex}:gold`, label: "황금 위성", color: "gold", strategy: "safe" },
  ];
  return {
    ...cloneSpaceState(space),
    pendingPlanets: labels,
    pendingEffect: undefined,
    lastEvent: { kind: "energy", title: "정답 확인", message: "항로가 열렸어요. 미지의 행성 하나를 선택하세요." },
  };
}

function spaceOutcome(roomCode: string, playerId: string, planetId: string): SpaceOutcomeKind {
  const strategy = planetId.endsWith(":violet") ? "risky" : "safe";
  const weights = SPACE_OUTCOME_WEIGHTS[strategy];
  let cursor = hashString(`${roomCode}:${playerId}:${planetId}`) % 100;
  for (const [kind, weight] of Object.entries(weights) as Array<[SpaceOutcomeKind, number]>) {
    cursor -= weight;
    if (cursor < 0) return kind;
  }
  return "energy";
}

function clampSpaceEnergy(value: number): number {
  return Math.min(SPACE_MAX_ENERGY, Math.max(0, Math.round(value)));
}

function spacePlayerView(state: RoomState, player: PlayerState): SpacePlayerView {
  const space = player.space ?? createSpaceState();
  const targets = Object.values(state.players)
    .filter((candidate) => candidate.id !== player.id)
    .map((candidate) => ({ playerId: candidate.id, nickname: candidate.nickname, energy: candidate.space?.energy ?? 0, shield: candidate.space?.shield ?? 0 }));
  return {
    energy: space.energy,
    shield: space.shield ?? 0,
    explorationStreak: space.explorationStreak ?? 0,
    seq: space.seq,
    pendingPlanets: space.pendingPlanets?.map((planet) => ({ ...planet })) ?? [],
    ...(space.pendingEffect ? {
      effect: { kind: space.pendingEffect.kind, amount: space.pendingEffect.amount, targets },
    } : {}),
    ...(space.lastEvent ? { lastEvent: { ...space.lastEvent } } : {}),
  };
}

export function spaceAction(
  state: RoomState,
  input: SpaceActionInput,
): { state: RoomState; result: SpaceActionResult } {
  if (state.status !== "playing") throw new EngineError("ROOM_NOT_PLAYING", "The room is not accepting space actions.");
  if (state.mode !== "space_raiders") throw new EngineError("INVALID_SPACE_ACTION", "Space actions are unavailable in this room.");
  if (!Number.isFinite(input.serverNow) || state.startedAt === undefined || input.serverNow < state.startedAt || input.serverNow >= state.startedAt + state.durationSeconds * 1_000) {
    throw new EngineError("ROOM_EXPIRED", "The room time has expired.");
  }
  const player = state.players[input.playerId];
  if (!player) throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  const space = cloneSpaceState(player.space ?? createSpaceState());
  if (!Number.isInteger(input.seq) || input.seq < 0) throw new EngineError("INVALID_SPACE_ACTION", "The action sequence is invalid.");
  if (input.seq < space.seq) throw new EngineError("DUPLICATE_SPACE_ACTION", "This space action was already applied.");
  if (input.seq > space.seq) throw new EngineError("SPACE_ACTION_OUT_OF_ORDER", "The space action is out of order.");

  if (input.action === "choose_planet") {
    if (!input.planetId) throw new EngineError("INVALID_SPACE_ACTION", "Choose a planet.");
    const choice = space.pendingPlanets?.find((planet) => planet.id === input.planetId);
    if (!choice) {
      if (space.exploredPlanetIds.includes(input.planetId)) throw new EngineError("DUPLICATE_SPACE_ACTION", "This planet was already explored.");
      throw new EngineError("SPACE_NOT_AVAILABLE", "That planet is not available.");
    }
    let outcome = spaceOutcome(state.code, player.id, choice.id);
    if (outcome === "steal" && state.allowSteal === false) outcome = "energy";
    if (outcome === "swap" && state.allowScoreSwap === false) outcome = "energy";
    const exploredPlanetIds = [...space.exploredPlanetIds, choice.id].slice(-24);
    const rivals = Object.values(state.players).filter((candidate) => candidate.id !== player.id);
    const baseAmount = (choice.strategy === "risky" ? 100 : 70) + (space.explorationStreak ?? 0) * 15;
    const multiplier = outcome === "double" ? 2 : outcome === "triple" ? 3 : 1;
    if (["energy", "double", "triple"].includes(outcome) || (rivals.length === 0 && ["steal", "swap", "angel"].includes(outcome))) {
      const amount = clampSpaceEnergy(space.energy + baseAmount * multiplier) - space.energy;
      const label = outcome === "double" ? "×2 에너지 폭발" : outcome === "triple" ? "×3 에너지 폭발" : "에너지 광맥 발견";
      const event: SpaceEvent = { kind: ["steal", "swap", "angel"].includes(outcome) ? "energy" : outcome, title: label, message: `${choice.label}에서 에너지 +${amount}${multiplier > 1 ? ` (×${multiplier})` : ""}을 확보했어요.`, amount, actorNickname: player.nickname };
      const nextSpace = { ...space, energy: clampSpaceEnergy(space.energy + amount), seq: space.seq + 1, pendingPlanets: undefined, pendingEffect: undefined, exploredPlanetIds, lastEvent: event };
      const nextPlayer = { ...player, space: nextSpace, lastSeenAt: input.serverNow };
      const nextState = { ...state, players: { ...state.players, [player.id]: nextPlayer }, lastSpaceEvent: event };
      return { state: nextState, result: { action: input.action, seq: nextSpace.seq, kind: event.kind, energy: nextSpace.energy, amount, event } };
    }
    if (outcome === "shield") {
      const event: SpaceEvent = { kind: "shield", title: "방어막 충전", message: "다음 약탈 한 번을 막을 방어막이 준비됐어요.", actorNickname: player.nickname };
      const nextSpace = { ...space, shield: Math.min(SPACE_MAX_SHIELD, (space.shield ?? 0) + 1), seq: space.seq + 1, pendingPlanets: undefined, pendingEffect: undefined, exploredPlanetIds, lastEvent: event };
      const nextPlayer = { ...player, space: nextSpace, lastSeenAt: input.serverNow };
      return { state: { ...state, players: { ...state.players, [player.id]: nextPlayer }, lastSpaceEvent: event }, result: { action: input.action, seq: nextSpace.seq, kind: "shield", energy: nextSpace.energy, event } };
    }
    if (outcome === "bomb") {
      const event: SpaceEvent = { kind: "bomb", title: "공간 폭탄", message: "내 에너지가 전부 소멸했어요. 다음 문제로 바로 복귀합니다.", amount: space.energy, actorNickname: player.nickname };
      const nextSpace = { ...space, energy: 0, seq: space.seq + 1, pendingPlanets: undefined, pendingEffect: undefined, exploredPlanetIds, lastEvent: event };
      const nextPlayer = { ...player, space: nextSpace, lastSeenAt: input.serverNow };
      return { state: { ...state, players: { ...state.players, [player.id]: nextPlayer }, lastSpaceEvent: event }, result: { action: input.action, seq: nextSpace.seq, kind: "bomb", energy: 0, amount: space.energy, event } };
    }
    const effectKind: SpacePendingEffect["kind"] = outcome === "angel" || outcome === "steal" || outcome === "swap" ? outcome : "steal";
    const pendingEffect: SpacePendingEffect = { kind: effectKind, amount: effectKind === "steal" ? 60 : effectKind === "angel" ? 80 : undefined, planetId: choice.id };
    const event: SpaceEvent = effectKind === "steal"
      ? { kind: "steal", title: "약탈 신호 포착", message: "라이벌 한 명을 골라 에너지를 빼앗으세요.", actorNickname: player.nickname }
      : effectKind === "angel"
        ? { kind: "angel", title: "천사 신호 수신", message: "친구 한 명을 골라 +80 에너지를 선물하세요.", amount: 80, actorNickname: player.nickname }
        : { kind: "swap", title: "중력 교환 발견", message: "라이벌 한 명을 골라 에너지 잔량을 통째로 교환하세요.", actorNickname: player.nickname };
    const nextSpace = { ...space, seq: space.seq, pendingPlanets: undefined, pendingEffect, exploredPlanetIds, lastEvent: event };
    const nextPlayer = { ...player, space: nextSpace, lastSeenAt: input.serverNow };
    return { state: { ...state, players: { ...state.players, [player.id]: nextPlayer }, lastSpaceEvent: event }, result: { action: input.action, seq: nextSpace.seq, kind: effectKind, energy: nextSpace.energy, event } };
  }

  const pendingEffect = space.pendingEffect;
  if (!pendingEffect || !input.targetPlayerId) throw new EngineError("SPACE_NOT_AVAILABLE", "Choose a rival for this effect.");
  const target = state.players[input.targetPlayerId];
  if (!target || target.id === player.id || input.serverNow - target.lastSeenAt > 30_000) throw new EngineError("SPACE_NOT_AVAILABLE", "That rival is unavailable.");
  if (pendingEffect.kind === "steal" && state.allowSteal === false) throw new EngineError("SPACE_NOT_AVAILABLE", "Stealing is disabled for this room.");
  if (pendingEffect.kind === "swap" && state.allowScoreSwap === false) throw new EngineError("SPACE_NOT_AVAILABLE", "Score swaps are disabled for this room.");
  const targetSpace = cloneSpaceState(target.space ?? createSpaceState());
  let amount: number | undefined;
  let event: SpaceEvent;
  let nextActorEnergy = space.energy;
  let nextTargetEnergy = targetSpace.energy;
  if (pendingEffect.kind === "steal") {
    const targetShield = targetSpace.shield ?? 0;
    if (targetShield > 0) {
      amount = 0;
      const blockedTargetSpace = { ...targetSpace, shield: targetShield - 1 };
      const event: SpaceEvent = { kind: "steal", title: "방어막 작동", message: `${target.nickname}의 방어막이 약탈을 막았어요.`, amount: 0, targetNickname: target.nickname, actorNickname: player.nickname };
      const nextSpace = { ...space, seq: space.seq + 1, pendingEffect: undefined, lastEvent: event };
      const players = { ...state.players, [player.id]: { ...player, space: nextSpace, lastSeenAt: input.serverNow }, [target.id]: { ...target, space: blockedTargetSpace, lastSeenAt: input.serverNow } };
      return { state: { ...state, players, lastSpaceEvent: event }, result: { action: input.action, seq: nextSpace.seq, kind: "steal", energy: nextSpace.energy, amount, targetNickname: target.nickname, event } };
    }
    amount = Math.min(pendingEffect.amount ?? 60, targetSpace.energy);
    nextActorEnergy = clampSpaceEnergy(space.energy + amount);
    nextTargetEnergy = clampSpaceEnergy(targetSpace.energy - amount);
    event = { kind: "steal", title: "약탈 성공", message: `${target.nickname}에게서 에너지 ${amount}을 빼앗았어요.`, amount, targetNickname: target.nickname, actorNickname: player.nickname };
  } else if (pendingEffect.kind === "angel") {
    amount = Math.min(pendingEffect.amount ?? 80, SPACE_MAX_ENERGY - targetSpace.energy);
    nextTargetEnergy = clampSpaceEnergy(targetSpace.energy + amount);
    event = { kind: "angel", title: "천사 선물 도착", message: `${target.nickname}에게 +${amount} 에너지를 선물했어요.`, amount, targetNickname: target.nickname, actorNickname: player.nickname };
  } else {
    nextActorEnergy = targetSpace.energy;
    nextTargetEnergy = space.energy;
    event = { kind: "swap", title: "중력 교환 성공", message: `${target.nickname}와 에너지 잔량을 교환했어요.`, targetNickname: target.nickname, actorNickname: player.nickname };
  }
  const nextSpace = { ...space, energy: nextActorEnergy, seq: space.seq + 1, pendingEffect: undefined, lastEvent: event };
  const nextTargetSpace = { ...targetSpace, energy: nextTargetEnergy };
  const players = { ...state.players, [player.id]: { ...player, space: nextSpace, lastSeenAt: input.serverNow }, [target.id]: { ...target, space: nextTargetSpace, lastSeenAt: input.serverNow } };
  return { state: { ...state, players, lastSpaceEvent: event }, result: { action: input.action, seq: nextSpace.seq, kind: pendingEffect.kind, energy: nextSpace.energy, amount, targetNickname: target.nickname, event } };
}

export function escapeAction(
  state: RoomState,
  input: EscapeActionInput,
): { state: RoomState; result: EscapeActionResult } {
  if (state.status !== "playing") {
    throw new EngineError("ROOM_NOT_PLAYING", "The room is not accepting escape actions.");
  }
  if (state.mode !== "grammar_escape") {
    throw new EngineError("INVALID_ESCAPE_ACTION", "Escape actions are not available in this room.");
  }
  if (!Number.isFinite(input.serverNow) || state.startedAt === undefined ||
    input.serverNow < state.startedAt ||
    input.serverNow >= state.startedAt + state.durationSeconds * 1_000) {
    throw new EngineError("ROOM_EXPIRED", "The room time has expired.");
  }
  const player = state.players[input.playerId];
  if (!player) throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  if (!Number.isInteger(input.seq) || input.seq < 0 ||
    (input.action !== "inspect" && input.action !== "unlock")) {
    throw new EngineError("INVALID_ESCAPE_ACTION", "The escape action is invalid.");
  }
  const key = escapeRunKey(state, player);
  const run = state.escapeRuns?.[key];
  if (!run) throw new EngineError("INVALID_ESCAPE_ACTION", "The escape run is unavailable.");
  if (run.escapedAt !== undefined) {
    throw new EngineError("ESCAPE_COMPLETE", "The escape has already been completed.");
  }
  if (input.seq !== run.seq) {
    throw new EngineError("ESCAPE_ACTION_OUT_OF_ORDER", "The escape action is out of order.");
  }
  const currentRoom = run.rooms[run.roomIndex];
  if (!currentRoom) throw new EngineError("INVALID_ESCAPE_ACTION", "The escape room is unavailable.");

  if (input.action === "inspect") {
    if (typeof input.hotspotId !== "string") {
      throw new EngineError("INVALID_ESCAPE_ACTION", "Choose a valid inspection point.");
    }
    const hotspot = currentRoom.hotspots.find((candidate) => candidate.id === input.hotspotId);
    if (!hotspot) throw new EngineError("INVALID_ESCAPE_ACTION", "Choose a valid inspection point.");
    if (hotspot.discovered) {
      return { state, result: { message: "조사한 단서를 다시 확인합니다." } };
    }
    if (run.focus <= 0) {
      throw new EngineError("ESCAPE_NO_FOCUS", "Solve a question correctly to earn focus.");
    }
    const rooms = run.rooms.map((room, index) => index === run.roomIndex
      ? revealEscapeHotspot(room, hotspot.id).room
      : room);
    return {
      state: replaceEscapeRun(state, key, { ...run, rooms, focus: run.focus - 1, seq: run.seq + 1 }),
      result: { message: "숫자 단서를 찾았습니다." },
    };
  }

  if (typeof input.code !== "string" || !/^\d{3}$/.test(input.code)) {
    throw new EngineError("INVALID_ESCAPE_ACTION", "Enter a three-digit lock code.");
  }
  if (run.retryAt !== undefined && input.serverNow < run.retryAt) {
    throw new EngineError("ESCAPE_RETRY_ACTIVE", "Wait before trying the lock again.");
  }
  if (currentRoom.hotspots.some((hotspot) => !hotspot.discovered)) {
    throw new EngineError("ESCAPE_LOCKED", "Find all three clues before opening the lock.");
  }
  const expectedCode = expectedEscapeCode(currentRoom);
  if (input.code !== expectedCode) {
    return {
      state: replaceEscapeRun(state, key, { ...run, retryAt: input.serverNow + 3_000 }),
      result: { message: "자물쇠가 열리지 않습니다. 3초 뒤에 다시 시도하세요." },
    };
  }
  const roomsCleared = run.roomsCleared + 1;
  const escaped = roomsCleared === run.rooms.length;
  return {
    state: replaceEscapeRun(state, key, {
      ...run,
      roomsCleared,
      roomIndex: escaped ? run.roomIndex : run.roomIndex + 1,
      seq: run.seq + 1,
      retryAt: undefined,
      escapedAt: escaped ? input.serverNow : undefined,
    }),
    result: { message: escaped ? "야간학교를 탈출했습니다." : "문이 열렸습니다. 다음 방으로 이동하세요." },
  };
}

function createEscapeRun(): EscapeRunState {
  const templates: Array<{ title: string; story: string; hotspots: Array<{ id: string; label: string; symbol: EscapeSymbol }>; lockOrder: EscapeSymbol[] }> = [
    {
      title: "교실",
      story: "비상등 아래 빈 책상이 희미하게 보입니다.",
      hotspots: [
        { id: "desk", label: "교탁", symbol: "moon" },
        { id: "board", label: "칠판", symbol: "star" },
        { id: "locker", label: "뒤편 사물함", symbol: "sun" },
      ],
      lockOrder: ["star", "moon", "sun"],
    },
    {
      title: "자료실",
      story: "복도 불빛이 자료 보관 선반을 비춥니다.",
      hotspots: [
        { id: "cabinet", label: "카드 보관함", symbol: "sun" },
        { id: "shelf", label: "자료 선반", symbol: "moon" },
        { id: "lamp", label: "책상 스탠드", symbol: "star" },
      ],
      lockOrder: ["moon", "sun", "star"],
    },
    {
      title: "현관",
      story: "민트빛 출구등이 마지막 문을 가리킵니다.",
      hotspots: [
        { id: "umbrella", label: "우산꽂이", symbol: "star" },
        { id: "notice", label: "게시판", symbol: "sun" },
        { id: "bench", label: "현관 벤치", symbol: "moon" },
      ],
      lockOrder: ["sun", "star", "moon"],
    },
  ];
  return {
    roomIndex: 0,
    roomsCleared: 0,
    focus: 0,
    seq: 0,
    rooms: createEscapeRooms(randomEscapeDigit),
  };
}

function randomEscapeDigit(): string {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 10);
}

function escapeRunKey(state: RoomState, player: PlayerState): string {
  return state.playStyle === "team" ? `team:${player.teamId}` : `player:${player.id}`;
}

function escapeRunForPlayer(state: RoomState, player: PlayerState): EscapeRunState | undefined {
  return state.escapeRuns?.[escapeRunKey(state, player)];
}

function replaceEscapeRun(state: RoomState, key: string, run: EscapeRunState): RoomState {
  return { ...state, escapeRuns: { ...(state.escapeRuns ?? {}), [key]: run } };
}

function addEscapeFocus(state: RoomState, player: PlayerState, correct: boolean): RoomState {
  if (!correct) return state;
  const key = escapeRunKey(state, player);
  const run = state.escapeRuns?.[key];
  if (!run || run.escapedAt !== undefined || run.focus >= 6) return state;
  return replaceEscapeRun(state, key, { ...run, focus: run.focus + 1, seq: run.seq + 1 });
}

function escapeSummary(run: EscapeRunState): EscapeProgressSummary {
  return {
    roomsCleared: run.roomsCleared,
    discoveredCount: run.rooms[run.roomIndex]?.hotspots.filter((hotspot) => hotspot.discovered).length ?? 3,
    ...(run.escapedAt !== undefined ? { escapedAt: run.escapedAt } : {}),
  };
}

function escapePlayerView(run: EscapeRunState): EscapePlayerView {
  const room = run.rooms[run.roomIndex];
  return {
    ...escapeSummary(run),
    roomIndex: run.roomIndex,
    totalRooms: 3,
    focus: run.focus,
    seq: run.seq,
    ...(run.retryAt !== undefined ? { retryAt: run.retryAt } : {}),
    ...publicEscapeRoom(room),
  };
}

export function publicRoomState(
  state: RoomState,
  viewerPlayerId?: string,
): PublicRoomView {
  const playStyle = state.playStyle ?? "individual";
  const ranked = rankedPlayers(state);
  const viewerRankIndex = viewerPlayerId
    ? ranked.findIndex(({ player }) => player.id === viewerPlayerId)
    : -1;
  if (viewerPlayerId && viewerRankIndex === -1) {
    throw new EngineError("UNKNOWN_PLAYER", "The player is not in this room.");
  }
  const visibleRanked = viewerPlayerId
    ? (state.mode === "grammar_kart" || (state.status === "finished" && (state.mode === "score_race" || isClassroomMode(state.mode)))) ? ranked : ranked.slice(Math.max(0, viewerRankIndex - 1), viewerRankIndex + 2)
    : state.status === "lobby"
      ? ranked
      : [];
  const leaderboard = visibleRanked.map(({ rank, player }) => ({
    rank,
    nickname: player.nickname,
    score: player.score,
    isSelf: player.id === viewerPlayerId,
    ...(state.mode === "grammar_kart" && player.kart ? { playerId: player.id, kart: kartViewFor(state, player) } : {}),
    ...(state.mode === "maze_heist" ? { starDust: player.starDust ?? 0 } : {}),
    ...(state.mode === "space_raiders" ? { spaceEnergy: player.space?.energy ?? 0 } : {}),
    ...(state.mode === "space_raiders" ? { spaceShield: player.space?.shield ?? 0 } : {}),
    ...(state.mode === "grammar_escape" && escapeRunForPlayer(state, player)
      ? { escape: escapeSummary(escapeRunForPlayer(state, player)!) }
      : {}),
  }));
  const viewer = viewerPlayerId ? state.players[viewerPlayerId] : undefined;
  const lastQuestion = viewer?.lastAnswer && state.questions.find(q => q.id === viewer.lastAnswer!.questionId);

  return {
    code: state.code,
    status: state.status,
    durationSeconds: state.durationSeconds,
    ...(state.mode === "grammar_kart" ? { kartLaps: state.kartLaps ?? 1 } : {}),
    allowLateJoin: state.allowLateJoin,
    shuffleQuestions: state.shuffleQuestions,
    mode: state.mode,
    playStyle,
    teamCount: state.teamCount,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    participantCount: ranked.length,
    questionCount: state.questions.length,
    lastTreasureEvent: state.lastTreasureEvent ? cloneTreasureEvent(state.lastTreasureEvent) : undefined,
    lastSpaceEvent: state.lastSpaceEvent ? { ...state.lastSpaceEvent } : undefined,
    leaderboard,
    teamLeaderboard: playStyle === "team" ? rankedTeams(state, viewerPlayerId) : undefined,
    team: playStyle === "team" && viewer?.teamId
      ? rankedTeams(state, viewerPlayerId).find((team) => team.teamId === viewer.teamId)
      : undefined,
    self: viewer
      ? {
          ...toTeacherEntry(viewer, viewerRankIndex + 1, state.mode === "maze_heist", state),
          streak: viewer.streak,
          currentQuestion: state.mode === "grammar_kart" && viewer.kart && kartViewFor(state, viewer)?.finishedAt ? undefined : currentSafeQuestion(state, viewer),
          ...(state.mode === "grammar_kart" && viewer.kart ? { kart: kartViewFor(state, viewer) } : {}),
          ...((isClassroomMode(state.mode) || (state.status === "finished" && (state.mode === "score_race" || state.mode === "grammar_kart"))) &&
            viewer.lastAnswer && lastQuestion ? {
            lastAnswer: { ...viewer.lastAnswer, correctAnswer: lastQuestion.ans, prompt: lastQuestion.eng },
          } : {}),
          answeredQuestionIds: answeredQuestionIdsInCurrentCycle(state, viewer),
          treasureChoices: viewer.pendingTreasureChoices?.map(toTreasureChoiceView),
          vaultRun: viewer.vaultRun ? { ...viewer.vaultRun } : undefined,
          maze: state.mode === "maze_heist" ? mazePlayerView(state, viewer, Date.now()) : undefined,
          escape: state.mode === "grammar_escape" && escapeRunForPlayer(state, viewer)
            ? escapePlayerView(escapeRunForPlayer(state, viewer)!)
            : undefined,
          space: state.mode === "space_raiders" ? spacePlayerView(state, viewer) : undefined,
        }
      : undefined,
  };
}

export function teacherRoomState(state: RoomState): TeacherRoomView {
  const playStyle = state.playStyle ?? "individual";
  const ranked = rankedPlayers(state);
  return {
    code: state.code,
    status: state.status,
    durationSeconds: state.durationSeconds,
    ...(state.mode === "grammar_kart" ? { kartLaps: state.kartLaps ?? 1 } : {}),
    allowLateJoin: state.allowLateJoin,
    shuffleQuestions: state.shuffleQuestions,
    mode: state.mode,
    playStyle,
    teamCount: state.teamCount,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    participantCount: ranked.length,
    questionCount: state.questions.length,
    lastTreasureEvent: state.lastTreasureEvent ? cloneTreasureEvent(state.lastTreasureEvent) : undefined,
    lastSpaceEvent: state.lastSpaceEvent ? { ...state.lastSpaceEvent } : undefined,
    leaderboard: ranked.map(({ rank, player }) => toTeacherEntry(player, rank, state.mode === "maze_heist", state)),
    teamLeaderboard: playStyle === "team" ? rankedTeams(state) : undefined,
  };
}

export function normalizeNickname(value: string): string {
  const normalized = value.trim().replace(/\s+/gu, " ");
  const shortened = Array.from(normalized).slice(0, 18).join("");
  if (!shortened) {
    throw new EngineError("INVALID_NICKNAME", "Enter a nickname.");
  }
  return shortened;
}

function toTeacherEntry(
  player: PlayerState,
  rank: number,
  includeStarDust = false,
  state?: RoomState,
): TeacherLeaderboardEntry {
  return {
    rank,
    playerId: player.id,
    nickname: player.nickname,
    score: player.score,
    accuracy: player.answered === 0 ? 0 : player.correct / player.answered,
    correctCount: player.correct,
    answeredCount: player.answered,
    ...(state?.mode === "space_raiders" ? { spaceEnergy: player.space?.energy ?? 0 } : {}),
    ...(state?.mode === "space_raiders" ? { spaceShield: player.space?.shield ?? 0 } : {}),
    ...(state?.mode === "grammar_kart" && player.kart ? { kart: kartViewFor(state, player) } : {}),
    averageResponseTimeMs:
      player.answered === 0 ? null : Math.round(player.responseTimeTotalMs / player.answered),
    ...(includeStarDust ? { starDust: player.starDust ?? 0 } : {}),
    ...(state?.mode === "grammar_escape" && escapeRunForPlayer(state, player)
      ? { escape: escapeSummary(escapeRunForPlayer(state, player)!) }
      : {}),
    ...(player.teamId ? { teamId: player.teamId, teamNumber: teamNumber(player.teamId) } : {}),
  };
}

function mazePlayerView(state: RoomState, player: PlayerState, now: number): MazePlayerView | undefined {
  if (!player.maze) return undefined;
  const rivals = Object.values(state.players).filter((candidate) => candidate.id !== player.id && candidate.maze).map((candidate) => ({
    ...(candidate.maze as unknown as MazePlayerV2), id: candidate.id, nickname: candidate.nickname, teamId: candidate.teamId,
  }));
  const arena = state.maze?.treasures ? state.maze as unknown as MazeArenaV2 : createMazeArenaV2();
  return mazePublicViewV2(arena, player.maze as unknown as MazePlayerV2, rivals, now) as unknown as MazePlayerView;
}

function currentSafeQuestion(state: RoomState, player: PlayerState): SafeQuestion | undefined {
  if (state.status !== "playing") return undefined;
  if (isIframeClassroomMode(state.mode) && player.classroomPrepared && player.questionStartedAt === undefined) return undefined;
  if (state.mode === "grammar_kart" && (!player.kart ||
    (kartViewFor(state, player)?.distance ?? 0) < kartQuestionMark(player.questionIndex, state.kartLaps))) return undefined;
  if (state.mode === "grammar_escape" && escapeRunForPlayer(state, player)?.escapedAt !== undefined) {
    return undefined;
  }
  const questionId = questionIdForOccurrence(state, player, player.questionIndex);
  const question = state.questions.find((candidate) => candidate.id === questionId);
  if (!question) {
    throw new EngineError("UNKNOWN_QUESTION", "Player question order is invalid.");
  }
  return {
    id: question.id,
    occurrenceIndex: player.questionIndex,
    kor: question.kor,
    eng: question.eng,
    opts: isVerbFormInput(question) ? [] : [...player.optionOrders[question.id]],
    level: question.level,
    type: question.type,
    ...(question.image !== undefined ? { image: question.image } : {}),
    ...(question.imageUrl !== undefined ? { imageUrl: question.imageUrl } : {}),
  };
}

function questionIdForOccurrence(
  state: RoomState,
  player: PlayerState,
  occurrenceIndex: number,
): string {
  const questionCount = state.questions.length;
  const cycleIndex = Math.floor(occurrenceIndex / questionCount);
  const positionInCycle = occurrenceIndex % questionCount;
  const order = !state.shuffleQuestions || cycleIndex === 0
    ? player.questionOrder
    : shuffled(
        state.questions.map((question) => question.id),
        `${state.code}:${player.id}:questions:cycle:${cycleIndex}`,
      );
  const questionId = order[positionInCycle];
  if (!questionId) throw new EngineError("UNKNOWN_QUESTION", "Question cycle is invalid.");
  return questionId;
}

function answeredQuestionIdsInCurrentCycle(state: RoomState, player: PlayerState): string[] {
  const questionCount = state.questions.length;
  const cycleStart = Math.floor(player.questionIndex / questionCount) * questionCount;
  const answeredIds: string[] = [];
  for (let index = cycleStart; index < player.questionIndex; index += 1) {
    answeredIds.push(questionIdForOccurrence(state, player, index));
  }
  return answeredIds;
}

function kartViewFor(state: RoomState, player: PlayerState) {
  if (!player.kart) return undefined;
  const now = state.status === "lobby" ? player.kart.updatedAt
    : state.status === "finished" ? state.finishedAt ?? Date.now() : Date.now();
  return kartView(player.kart, Math.max(player.kart.updatedAt, now));
}

function rankedPlayers(state: RoomState): Array<{ rank: number; player: PlayerState }> {
  return Object.values(state.players)
    .sort((left, right) => {
      if (state.mode === "grammar_kart") {
        const first = kartViewFor(state, left) ?? { distance: 0, finishedAt: undefined };
        const second = kartViewFor(state, right) ?? { distance: 0, finishedAt: undefined };
        if (first.finishedAt && second.finishedAt) return first.finishedAt - second.finishedAt;
        if (first.finishedAt) return -1;
        if (second.finishedAt) return 1;
        if (first.distance !== second.distance) return second.distance - first.distance;
      }
      if (state.mode === "grammar_escape") {
        if (state.playStyle === "team") {
          const teamEscapeDifference = compareEscapeRuns(
            escapeRunForPlayer(state, left),
            escapeRunForPlayer(state, right),
          );
          if (teamEscapeDifference !== 0) return teamEscapeDifference;
        } else {
          const escapeDifference = compareEscapeRuns(
            escapeRunForPlayer(state, left),
            escapeRunForPlayer(state, right),
          );
          if (escapeDifference !== 0) return escapeDifference;
        }
      }
      if (state.playStyle === "team") {
        const teamScoreDifference = teamScore(state, right.teamId) - teamScore(state, left.teamId);
        if (teamScoreDifference !== 0) return teamScoreDifference;
      }
      if (state.mode === "space_raiders") {
        const energyDifference = (right.space?.energy ?? 0) - (left.space?.energy ?? 0);
        if (energyDifference !== 0) return energyDifference;
      }
      const scoreDifference = right.score - left.score;
      if (scoreDifference !== 0) return scoreDifference;

      const starDustDifference = (right.starDust ?? 0) - (left.starDust ?? 0);
      if (state.mode === "maze_heist" && starDustDifference !== 0) return starDustDifference;

      const leftAccuracy = left.answered === 0 ? 0 : left.correct / left.answered;
      const rightAccuracy = right.answered === 0 ? 0 : right.correct / right.answered;
      const accuracyDifference = rightAccuracy - leftAccuracy;
      if (accuracyDifference !== 0) return accuracyDifference;

      const correctDifference = right.correct - left.correct;
      if (correctDifference !== 0) return correctDifference;

      const leftAverage =
        left.answered === 0 ? Number.POSITIVE_INFINITY : left.responseTimeTotalMs / left.answered;
      const rightAverage =
        right.answered === 0
          ? Number.POSITIVE_INFINITY
          : right.responseTimeTotalMs / right.answered;
      const responseDifference = leftAverage - rightAverage;
      if (responseDifference !== 0) return responseDifference;

      const joinDifference = left.joinedAt - right.joinedAt;
      if (joinDifference !== 0) return joinDifference;
      return left.id.localeCompare(right.id);
    })
    .map((player, index) => ({ rank: index + 1, player }));
}

function chooseTeamId(state: RoomState): string {
  const teamCount = state.teamCount ?? 2;
  let selected = 1;
  let selectedSize = Number.POSITIVE_INFINITY;
  for (let number = 1; number <= teamCount; number += 1) {
    const size = Object.values(state.players).filter((player) => player.teamId === `team-${number}`).length;
    if (size < selectedSize) {
      selected = number;
      selectedSize = size;
    }
  }
  return `team-${selected}`;
}

function teamNumber(teamId: string): number {
  const number = Number(teamId.replace(/^team-/, ""));
  return Number.isInteger(number) && number > 0 ? number : 0;
}

function teamScore(state: RoomState, teamId?: string): number {
  if (!teamId) return 0;
  return Object.values(state.players)
    .filter((player) => player.teamId === teamId)
    .reduce((total, player) => total + player.score, 0);
}

function rankedTeams(state: RoomState, viewerPlayerId?: string): TeamLeaderboardEntry[] {
  const teams = new Map<string, { score: number; memberCount: number }>();
  if (state.playStyle === "team") {
    for (let number = 1; number <= (state.teamCount ?? 2); number += 1) {
      teams.set(`team-${number}`, { score: 0, memberCount: 0 });
    }
  }
  for (const player of Object.values(state.players)) {
    if (!player.teamId) continue;
    const current = teams.get(player.teamId) ?? { score: 0, memberCount: 0 };
    current.score += player.score;
    current.memberCount += 1;
    teams.set(player.teamId, current);
  }
  return [...teams.entries()]
    .sort((left, right) => {
      if (state.mode === "grammar_escape") {
        const escapeDifference = compareEscapeRuns(teamEscapeRun(state, left[0]), teamEscapeRun(state, right[0]));
        if (escapeDifference !== 0) return escapeDifference;
      }
      return right[1].score - left[1].score || teamNumber(left[0]) - teamNumber(right[0]);
    })
    .map(([teamId, summary], index) => ({
      rank: index + 1,
      teamId,
      teamNumber: teamNumber(teamId),
      score: summary.score,
      memberCount: summary.memberCount,
      ...(viewerPlayerId ? { isSelf: state.players[viewerPlayerId]?.teamId === teamId } : {}),
      ...(state.mode === "grammar_escape" && teamEscapeRun(state, teamId)
        ? { escape: escapeSummary(teamEscapeRun(state, teamId)!) }
        : {}),
    }));
}

function teamEscapeRun(state: RoomState, teamId: string): EscapeRunState | undefined {
  return state.escapeRuns?.[`team:${teamId}`];
}

function compareEscapeRuns(left?: EscapeRunState, right?: EscapeRunState): number {
  const leftEscaped = left?.escapedAt !== undefined;
  const rightEscaped = right?.escapedAt !== undefined;
  if (leftEscaped !== rightEscaped) return leftEscaped ? -1 : 1;
  if (leftEscaped && rightEscaped && left!.escapedAt !== right!.escapedAt) {
    return left!.escapedAt! - right!.escapedAt!;
  }
  const roomsDifference = (right?.roomsCleared ?? 0) - (left?.roomsCleared ?? 0);
  if (roomsDifference !== 0) return roomsDifference;
  return (right ? escapeSummary(right).discoveredCount : 0) - (left ? escapeSummary(left).discoveredCount : 0);
}

function shuffled<T>(values: T[], seed: string): T[] {
  const output = [...values];
  const random = mulberry32(hashString(seed));
  for (let index = output.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [output[index], output[swapIndex]] = [output[swapIndex], output[index]];
  }
  return output;
}

function clonePlayer(player: PlayerState): PlayerState {
  return {
    ...player,
    lastAnswer: player.lastAnswer ? { ...player.lastAnswer } : undefined,
    pendingTreasureChoices: player.pendingTreasureChoices?.map((choice) => ({
      ...choice,
      mystery: choice.mystery ? { ...choice.mystery } : undefined,
    })),
    consumedTreasureChoiceIds: player.consumedTreasureChoiceIds
      ? [...player.consumedTreasureChoiceIds]
      : undefined,
    starDust: player.starDust ?? 0,
    maze: player.maze ? { ...player.maze } : undefined,
    space: player.space ? cloneSpaceState(player.space) : undefined,
    kart: player.kart ? { ...player.kart } : undefined,
    questionOrder: [...player.questionOrder],
    optionOrders: Object.fromEntries(
      Object.entries(player.optionOrders).map(([questionId, options]) => [
        questionId,
        [...options],
      ]),
    ),
  };
}

function toTreasureChoiceView(choice: TreasureChoice): TreasureChoiceView {
  const strategy = choice.strategy ?? (
    choice.kind === "safe_bonus" ? "safe" : choice.kind === "share" ? "team" : "risk"
  );
  return {
    id: choice.id,
    strategy,
    label: strategy === "bank" ? "지금 확보" : strategy === "dive" ? "더 깊이" : strategy === "raid" ? "라이벌 습격" : strategy === "switch" ? `${choice.targetNickname || "라이벌"}와 점수 바꾸기` : strategy === "mystery" ? "행운 상자" : strategy === "safe" ? "안전 상자" : strategy === "team" ? "팀 상자" : "위험 상자",
    hint: strategy === "bank" ? "모은 보물을 점수로 확정" : strategy === "dive" ? "깊을수록 보상과 함정 위험 증가" : strategy === "raid" ? "상대의 미확정 보물 최대 60 약탈" : strategy === "switch" ? "충전 1개 사용 · 두 사람의 전체 점수 교환" : strategy === "mystery" ? "배수·랜덤 친구 선물·보물 나눔·아주 드문 전체 0점 가능" : strategy === "safe" ? "확정 보너스" : strategy === "team" ? "모두에게 나눔" : "큰 보상 또는 함정",
    ...(["raid", "switch"].includes(strategy) && choice.targetPlayerId ? { targetPlayerId: choice.targetPlayerId, targetNickname: choice.targetNickname || "라이벌" } : {}),
  };
}

function emptyVaultRun(): VaultRunState {
  return { unbanked: 0, depth: 0, shield: 1, switchCharge: 0 };
}

type TreasureBalance = {
  nickname: string;
  score: number;
  unbanked: number;
};

function treasureBalances(players: Record<string, PlayerState>): Record<string, TreasureBalance> {
  return Object.fromEntries(Object.entries(players).map(([id, player]) => [id, {
    nickname: player.nickname,
    score: player.score,
    unbanked: player.vaultRun?.unbanked ?? 0,
  }]));
}

function treasureEventPlayers(
  before: Record<string, TreasureBalance>,
  after: Record<string, PlayerState>,
): TreasurePlayerSnapshot[] {
  return Object.keys(before).sort().slice(0, 50).map((playerId) => {
    const previous = before[playerId];
    const current = after[playerId];
    return {
      playerId,
      nickname: current?.nickname ?? previous.nickname,
      scoreBefore: previous.score,
      scoreAfter: current?.score ?? previous.score,
      unbankedBefore: previous.unbanked,
      unbankedAfter: current?.vaultRun?.unbanked ?? 0,
    };
  });
}

function treasureEventTitle(kind: TreasureEventKind): string {
  return {
    safe_bonus: "안전 보너스",
    loot: "보물 약탈",
    share: "보물 나눔",
    trap: "함정",
    double: "보물 두 배",
    triple: "보물 세 배",
    donate: "보물 기부",
    gift: "점수 선물",
    angel: "천사의 손길",
    global_bomb: "전체 폭탄",
  }[kind];
}

function treasureEventDescription(kind: TreasureEventKind, targetNickname?: string, amount = 0): string {
  const target = targetNickname ? ` (${targetNickname})` : " (랜덤 친구)";
  return {
    safe_bonus: "안전 보너스 50점을 받았어요.",
    loot: "상대의 보물을 가져왔어요.",
    share: "보물을 함께 나눴어요.",
    trap: "함정이 발동했어요.",
    double: `내 미확정 보물이 2배가 됐어요. 이번 보너스 +${amount}점 (최대 +${TREASURE_MYSTERY_DOUBLE_CAP}점).`,
    triple: `내 미확정 보물이 3배가 됐어요. 이번 보너스 +${amount}점 (최대 +${TREASURE_MYSTERY_TRIPLE_CAP}점).`,
    donate: `내 미확정 보물 ${amount}점을 친구에게 보냈어요${target}.`,
    gift: `친구에게 점수 100점을 선물했어요${target}.`,
    angel: `친구의 미확정 보물이 2배가 됐어요${target}. 이번 보너스 +${amount}점 (최대 +${TREASURE_MYSTERY_ANGEL_CAP}점).`,
    global_bomb: "모든 참가자의 점수와 미확정 보물이 0점이 됐어요.",
  }[kind];
}

function cloneTreasureEvent(event: LastTreasureEvent): LastTreasureEvent {
  return {
    ...event,
    affectedPlayers: event.affectedPlayers.map((player) => ({ ...player })),
  };
}

export interface TreasureMysteryRollFixture {
  globalRoll?: number;
  effectRoll?: number;
  targetRoll?: number;
}

export function isGlobalBombWindow(state: RoomState, serverNow: number): boolean {
  if (state.startedAt === undefined) return false;
  const elapsed = serverNow - state.startedAt;
  const remaining = state.startedAt + state.durationSeconds * 1_000 - serverNow;
  return elapsed > TREASURE_GLOBAL_BOMB_WINDOW_MS && remaining > TREASURE_GLOBAL_BOMB_WINDOW_MS;
}

export function resolveMysteryEffect(
  state: RoomState,
  playerId: string,
  occurrenceIndex: number,
  serverNow: number,
  vaultRun: VaultRunState,
  fixture: TreasureMysteryRollFixture = {},
): TreasureMysteryResolution {
  const seed = `${state.code}:${playerId}:${occurrenceIndex}:mystery`;
  const targetIds = shuffled(
    Object.keys(state.players).filter((candidate) => candidate !== playerId),
    `${seed}:target`,
  );
  const globalRoll = normalizedRoll(fixture.globalRoll, `${seed}:global`);
  const globalChance = TREASURE_GLOBAL_BOMB_PROBABILITY / Math.max(Object.keys(state.players).length, 1);
  if (!state.globalBombUsed && isGlobalBombWindow(state, serverNow) && globalRoll < globalChance) {
    return { effectId: "global_bomb", kind: "global_bomb" };
  }

  const effectRoll = normalizedRoll(fixture.effectRoll, `${seed}:effect`);
  const weightedEffects: Array<{ effectId: TreasureMysteryEffectId; weight: number }> = [
    { effectId: "safe_bonus", weight: 35 },
    { effectId: "double", weight: 15 },
    { effectId: "triple", weight: 5 },
    { effectId: targetIds.length > 0 ? "donate" : "safe_bonus", weight: 20 },
    { effectId: targetIds.length > 0 ? "gift" : "safe_bonus", weight: 15 },
    { effectId: targetIds.length > 0 ? "angel" : "safe_bonus", weight: 10 },
  ];
  const effectPoint = effectRoll * 100;
  let effectCursor = 0;
  let effectId = weightedEffects[weightedEffects.length - 1].effectId;
  for (const weightedEffect of weightedEffects) {
    effectCursor += weightedEffect.weight;
    if (effectPoint < effectCursor) {
      effectId = weightedEffect.effectId;
      break;
    }
  }
  if (effectId === "donate" && Math.floor(vaultRun.unbanked / 2) <= 0) {
    return { effectId: "safe_bonus", kind: "safe_bonus" };
  }
  const targetRequired = effectId === "donate" || effectId === "gift" || effectId === "angel";
  if (!targetRequired) return { effectId, kind: effectId };
  const targetRoll = normalizedRoll(fixture.targetRoll, `${seed}:target-choice`);
  return {
    effectId,
    kind: effectId,
    targetPlayerId: targetIds[Math.floor(targetRoll * targetIds.length)],
  };
}

function normalizedRoll(value: number | undefined, seed: string): number {
  if (value !== undefined && Number.isFinite(value)) return Math.min(0.999999999, Math.max(0, value));
  return hashString(seed) / 4_294_967_296;
}

function createMazeState(): MazeState {
  return createMazeArenaV2() as unknown as MazeState;
}

function createMazePlayer(slot: number): MazePlayerState {
  return createMazePlayerV2(slot) as unknown as MazePlayerState;
}

function updateMazeAfterAnswer(
  maze: MazePlayerState,
  correct: boolean,
  responseTimeMs: number,
  streak: number,
  now: number,
): MazePlayerState {
  return updateMazeAfterAnswerV2(maze as unknown as MazePlayerV2, correct, responseTimeMs, streak) as unknown as MazePlayerState;
}

function mazeTile(maze: MazeState, x: number, y: number): MazeTileKind | undefined {
  if (y < 0 || y >= maze.layout.length || x < 0 || x >= maze.layout[y].length) return undefined;
  const symbol = maze.layout[y][x];
  return {
    ".": "floor",
    "#": "wall",
    K: "key",
    T: "treasure",
    X: "trap",
    P: "teleport",
    H: "shield",
    S: "spawn",
  }[symbol] as MazeTileKind | undefined;
}

function mazePositionKey(x: number, y: number): string {
  return `${x},${y}`;
}

function teleportDestination(maze: MazeState, x: number, y: number): [number, number] | undefined {
  const teleports: Array<[number, number]> = [];
  for (let row = 0; row < maze.layout.length; row += 1) {
    for (let column = 0; column < maze.layout[row].length; column += 1) {
      if (mazeTile(maze, column, row) === "teleport") teleports.push([column, row]);
    }
  }
  const index = teleports.findIndex(([column, row]) => column === x && row === y);
  return index === -1 || teleports.length < 2 ? undefined : teleports[(index + 1) % teleports.length];
}

function applyMazeTile(
  player: PlayerState,
  tile: MazeTileKind | undefined,
  now: number,
  maze: MazeState,
  x: number,
  y: number,
): { player: PlayerState; event?: MazeMoveResult["event"]; collectedTreasures: Record<string, boolean> } {
  const nextMaze = player.maze ? { ...player.maze } : undefined;
  if (!nextMaze) return { player, collectedTreasures: { ...maze.collectedTreasures } };
  let nextScore = player.score;
  let nextStarDust = player.starDust ?? 0;
  let event: MazeMoveResult["event"];
  const collectedTreasures = { ...maze.collectedTreasures };
  if (tile === "key") nextMaze.keys += 1, event = "key";
  if (tile === "treasure" && nextMaze.keys > 0 && !collectedTreasures[mazePositionKey(x, y)]) {
    nextMaze.keys -= 1;
    nextStarDust += MAZE_TREASURE_STAR_DUST;
    collectedTreasures[mazePositionKey(x, y)] = true;
    event = "treasure";
  }
  if (tile === "trap") {
    nextScore = Math.max(0, nextScore - MAZE_TRAP_SCORE_PENALTY);
    event = "trap";
  }
  if (tile === "shield") {
    nextMaze.shieldUntil = Math.max(nextMaze.shieldUntil, now + 10_000);
    event = "shield";
  }
  if (tile === "spawn") nextMaze.spawnProtectedUntil = now + MAZE_SPAWN_PROTECTION_MS;
  if (tile === "teleport") {
    const destination = teleportDestination(maze, x, y);
    if (destination) {
      nextMaze.x = destination[0];
      nextMaze.y = destination[1];
      event = "teleport";
    }
  }
  return {
    player: { ...player, score: nextScore, starDust: nextStarDust, maze: nextMaze },
    event,
    collectedTreasures,
  };
}

function applyMazeEncounter(
  state: RoomState,
  players: Record<string, PlayerState>,
  moverId: string,
  now: number,
): {
  mover: PlayerState;
  target?: PlayerState;
  targetId?: string;
  targetNickname?: string;
  transferred: number;
  blockedByShield: boolean;
  blockedBySpawnProtection: boolean;
  event?: MazeMoveResult["event"];
  pairCooldowns: Record<string, number>;
} {
  const mover = players[moverId];
  const moverMaze = mover.maze;
  const pairCooldowns = { ...(state.maze?.pairCooldowns ?? {}) };
  if (!moverMaze || moverMaze.lastFastAnswerAt === undefined ||
    now - moverMaze.lastFastAnswerAt > MAZE_FAST_AUTHORITY_WINDOW_MS ||
    now < moverMaze.spawnProtectedUntil) {
    return { mover, transferred: 0, blockedByShield: false, blockedBySpawnProtection: false, pairCooldowns };
  }
  const candidate = Object.values(players)
    .filter((player) => player.id !== moverId && player.maze)
    .filter((player) => state.playStyle !== "team" || player.teamId !== mover.teamId)
    .filter((player) => Math.abs(player.maze!.x - moverMaze.x) + Math.abs(player.maze!.y - moverMaze.y) <= 1)
    .sort((left, right) => left.id.localeCompare(right.id))[0];
  if (!candidate?.maze) return { mover, transferred: 0, blockedByShield: false, blockedBySpawnProtection: false, pairCooldowns };
  const pair = [moverId, candidate.id].sort().join(":");
  if ((pairCooldowns[pair] ?? 0) > now) {
    return { mover, transferred: 0, blockedByShield: false, blockedBySpawnProtection: false, pairCooldowns };
  }
  pairCooldowns[pair] = now + MAZE_PAIR_COOLDOWN_MS;
  if (candidate.maze.shieldUntil > now || candidate.maze.spawnProtectedUntil > now) {
    return {
      mover,
      target: candidate,
      targetId: candidate.id,
      targetNickname: candidate.nickname,
      transferred: 0,
      blockedByShield: candidate.maze.shieldUntil > now,
      blockedBySpawnProtection: candidate.maze.spawnProtectedUntil > now,
      event: "encounter",
      pairCooldowns,
    };
  }
  const amount = Math.min(Math.floor(candidate.score * 0.1), 40, candidate.starDust ?? 0);
  if (amount <= 0) {
    return { mover, target: candidate, targetId: candidate.id, targetNickname: candidate.nickname, transferred: 0, blockedByShield: false, blockedBySpawnProtection: false, pairCooldowns };
  }
  const target = { ...candidate, starDust: (candidate.starDust ?? 0) - amount };
  const nextMover = { ...mover, starDust: (mover.starDust ?? 0) + amount };
  return {
    mover: nextMover,
    target,
    targetId: target.id,
    targetNickname: target.nickname,
    transferred: amount,
    blockedByShield: false,
    blockedBySpawnProtection: false,
    event: "encounter",
    pairCooldowns,
  };
}

function createTreasureChoices(
  state: RoomState,
  playerId: string,
  occurrenceIndex: number,
  vaultRun?: VaultRunState,
  serverNow?: number,
): TreasureChoice[] {
  const targetIds = shuffled(
    Object.keys(state.players).filter((candidate) => candidate !== playerId &&
      (!state.players[playerId]?.teamId || state.players[candidate]?.teamId !== state.players[playerId]?.teamId)),
    `${state.code}:${playerId}:${occurrenceIndex}:treasure-target`,
  );
  if (vaultRun) {
    const riskPercent = [15, 25, 40, 55, 70][Math.min(4, vaultRun.depth)];
    const trapped = hashString(`${state.code}:${playerId}:${occurrenceIndex}:vault-dive`) % 100 < riskPercent;
    const mystery = resolveMysteryEffect(
      state,
      playerId,
      occurrenceIndex,
      serverNow ?? state.startedAt ?? state.createdAt,
      vaultRun,
    );
    return [
      { id: `vault-${occurrenceIndex}-bank`, strategy: "bank", kind: "safe_bonus", amount: vaultRun.unbanked },
      { id: `vault-${occurrenceIndex}-dive`, strategy: "dive", kind: trapped ? "trap" : "safe_bonus", amount: 90 + vaultRun.depth * 45 },
      ...(state.allowSteal !== false ? targetIds.map((targetId, index) => ({ id: `vault-${occurrenceIndex}-raid-${index}`, strategy: "raid" as const, kind: "loot" as const, amount: 60, targetPlayerId: targetId, targetNickname: state.players[targetId].nickname })) : []),
      ...(state.allowScoreSwap !== false && vaultRun.switchCharge > 0 ? targetIds.map((targetId, index) => ({ id: `vault-${occurrenceIndex}-switch-${index}`, strategy: "switch" as const, kind: "share" as const, amount: 0, targetPlayerId: targetId, targetNickname: state.players[targetId].nickname })) : []),
      { id: `vault-${state.code}-${encodeURIComponent(playerId)}-${occurrenceIndex}-mystery`, strategy: "mystery", kind: "safe_bonus", amount: 0, mystery },
    ];
  }
  const riskIsLoot = targetIds.length > 0 &&
    hashString(`${state.code}:${playerId}:${occurrenceIndex}:treasure-risk`) % 2 === 0;
  return ([
    { strategy: "safe", kind: "safe_bonus", amount: TREASURE_SAFE_BONUS },
    { strategy: "team", kind: "share", amount: TREASURE_SHARE_AMOUNT },
    {
      strategy: "risk",
      kind: riskIsLoot ? "loot" : "trap",
      amount: riskIsLoot ? TREASURE_LOOT_AMOUNT : TREASURE_TRAP_AMOUNT,
    },
  ] as const).map((spec, index) => {
    const choice: TreasureChoice = {
      id: `treasure-${hashString(`${state.code}:${playerId}:${occurrenceIndex}:${index}`).toString(36)}-${index}`,
      strategy: spec.strategy,
      kind: spec.kind,
      amount: spec.amount,
    };
    if (spec.kind === "loot") choice.targetPlayerId = targetIds[0];
    return choice;
  });
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  return () => {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}
