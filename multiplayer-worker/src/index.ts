import { validKartLaps } from "./kart-game";
import { renderSVG } from "uqr";
import {
  AuthError,
  beginLogout,
  callbackErrorResponse,
  cleanupAuth,
  finishGoogleAuth,
  finishLogout,
  getTeacherSessionByHash,
  logoutResponse,
  registerTeacherRoomSession,
  requireTeacherSession,
  sessionResponse,
  startGoogleAuth,
} from "./auth";
import bundledQuestionBank from "./generated/questions.json";
import { GameRoom } from "./room";
import { PICTURE_WORD_LEVEL_COUNT, PictureWordRoom, combinePictureWordDecks, parsePictureWordDeck, pictureWordSettings } from "./picture-word-room";
import type { Env, QuestionBank, TeacherQuizSet } from "./types";
import type { PlayStyle, Question, RoomMode } from "./room-engine";
import { ACTIVE_ROOM_MODES } from "./room-engine";
import { adminTeachers, banTeacher, unbanTeacher } from "./admin";

export { GameRoom, PictureWordRoom };

const ROOM_CODE = "(?<code>\\d{6})";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/api/auth/session") {
        return await sessionResponse(request, env);
      }
      if (request.method === "GET" && url.pathname === "/api/auth/google/start") {
        return await startGoogleAuth(request, env);
      }
      if (request.method === "GET" && url.pathname === "/api/auth/google/callback") {
        try {
          return await finishGoogleAuth(request, env);
        } catch (error) {
          return callbackErrorResponse(request, env, error instanceof AuthError
            ? error
            : new AuthError(502, "OAUTH_CALLBACK_FAILED", "Google login could not be completed."));
        }
      }
      if (request.method === "POST" && url.pathname === "/api/auth/logout") {
        const revoked = await beginLogout(request, env);
        for (const code of revoked.roomCodes) {
          const response = await env.ROOMS.getByName(code).fetch("https://room/internal/revoke-teacher-session", {
            method: "POST",
            headers: { "x-room-teacher-session-hash": revoked.sessionHash },
          });
          if (!response.ok) throw new AuthError(503, "LOGOUT_REVOCATION_FAILED", "Logout could not be completed. Please try again.");
        }
        await finishLogout(env, revoked.sessionHash);
        return logoutResponse(env);
      }
      if (request.method === "GET" && url.pathname === "/api/admin/teachers") return await adminTeachers(request, env);
      if (request.method === "POST" && url.pathname === "/api/admin/teachers/ban") return await banTeacher(request, env);
      if (request.method === "POST" && url.pathname === "/api/admin/teachers/unban") return await unbanTeacher(request, env);
      if (url.pathname === "/api/picture-word/rooms" || url.pathname.startsWith("/api/picture-word/rooms/")) {
        return await pictureWordRoute(request, env, url);
      }
      if (request.method === "POST" && url.pathname === "/api/teacher/rooms") {
        return await createRoom(request, env, url.origin);
      }
      if (request.method === "GET" && url.pathname === "/api/teacher/sets") {
        return await listTeacherQuizSets(request, env);
      }
      if (request.method === "GET" && url.pathname === "/api/teacher/sets/templates") {
        return await listTeacherQuizSetTemplates(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/teacher/sets") {
        return await createTeacherQuizSet(request, env);
      }
      const teacherSet = url.pathname.match(/^\/api\/teacher\/sets\/(?<id>[a-f0-9-]{10,80})$/i);
      if (request.method === "PATCH" && teacherSet?.groups?.id) {
        return await updateTeacherQuizSet(request, env, teacherSet.groups.id);
      }

      const teacherState = url.pathname.match(new RegExp(`^/api/teacher/rooms/${ROOM_CODE}/state$`));
      if (request.method === "GET" && teacherState?.groups?.code) {
        return await forward(
          env,
          teacherState.groups.code,
          "/internal/state",
          request,
          { "x-room-teacher-email": (await requireTeacherSession(request, env)).email },
        );
      }

      const teacherControl = url.pathname.match(
        new RegExp(`^/api/teacher/rooms/${ROOM_CODE}/(?<action>start|finish)$`),
      );
      if (request.method === "POST" && teacherControl?.groups?.code) {
        const teacher = await requireTeacherSession(request, env, "mutation");
        return await forward(
          env,
          teacherControl.groups.code,
          `/internal/${teacherControl.groups.action}`,
          request,
          { "x-room-teacher-email": teacher.email },
          false,
        );
      }

      const teacherSocket = url.pathname.match(new RegExp(`^/api/teacher/rooms/${ROOM_CODE}/ws$`));
      if (request.method === "GET" && teacherSocket?.groups?.code) {
        const teacher = await requireTeacherSession(request, env, "websocket");
        if (!teacher.developmentBypass) {
          await registerTeacherRoomSession(env, teacher.sessionHash, teacherSocket.groups.code);
          if (!await getTeacherSessionByHash(env, teacher.sessionHash)) {
            await env.ROOMS.getByName(teacherSocket.groups.code).fetch("https://room/internal/revoke-teacher-session", {
              method: "POST",
              headers: { "x-room-teacher-session-hash": teacher.sessionHash },
            });
            throw new AuthError(401, "TEACHER_LOGIN_REQUIRED", "Teacher login required.");
          }
        }
        const internal = new URL("https://room/internal/ws");
        const headers = new Headers(request.headers);
        headers.set("x-room-teacher-email", teacher.email);
        headers.set("x-room-teacher-session-hash", teacher.sessionHash);
        headers.set("x-room-teacher-session-expires", String(teacher.expiresAt));
        const response = await env.ROOMS.getByName(teacherSocket.groups.code).fetch(new Request(internal, { headers }));
        if (!teacher.developmentBypass && !await getTeacherSessionByHash(env, teacher.sessionHash)) {
          await env.ROOMS.getByName(teacherSocket.groups.code).fetch("https://room/internal/revoke-teacher-session", {
            method: "POST",
            headers: { "x-room-teacher-session-hash": teacher.sessionHash },
          });
          throw new AuthError(401, "TEACHER_LOGIN_REQUIRED", "Teacher login required.");
        }
        return response;
      }

      const joinMatch = url.pathname.match(new RegExp(`^/api/rooms/${ROOM_CODE}/join$`));
      if (request.method === "POST" && joinMatch?.groups?.code) {
        return await forward(env, joinMatch.groups.code, "/internal/join", request);
      }

      const stateMatch = url.pathname.match(new RegExp(`^/api/rooms/${ROOM_CODE}/state$`));
      if (request.method === "GET" && stateMatch?.groups?.code) {
        const internal = new URL("https://room/internal/state");
        const playerId = url.searchParams.get("playerId");
        if (playerId) internal.searchParams.set("playerId", playerId);
        const headers = new Headers();
        const resumeToken = request.headers.get("x-resume-token");
        if (resumeToken) headers.set("x-resume-token", resumeToken);
        return env.ROOMS.getByName(stateMatch.groups.code).fetch(new Request(internal, { headers }));
      }

      const ticketMatch = url.pathname.match(
        new RegExp(`^/api/rooms/${ROOM_CODE}/socket-ticket$`),
      );
      if (request.method === "POST" && ticketMatch?.groups?.code) {
        return await forward(
          env,
          ticketMatch.groups.code,
          "/internal/socket-ticket",
          request,
          { "x-resume-token": request.headers.get("x-resume-token") ?? "" },
        );
      }

      const studentSocket = url.pathname.match(new RegExp(`^/api/rooms/${ROOM_CODE}/ws$`));
      if (request.method === "GET" && studentSocket?.groups?.code) {
        const internal = new URL("https://room/internal/ws");
        const ticket = url.searchParams.get("ticket");
        if (ticket) internal.searchParams.set("ticket", ticket);
        const headers = new Headers();
        const upgrade = request.headers.get("upgrade");
        if (upgrade) headers.set("upgrade", upgrade);
        return env.ROOMS.getByName(studentSocket.groups.code).fetch(
          new Request(internal, { headers }),
        );
      }

      const qrMatch = url.pathname.match(new RegExp(`^/api/rooms/${ROOM_CODE}/qr\\.svg$`));
      if (request.method === "GET" && qrMatch?.groups?.code) {
        const joinUrl = `${url.origin}/multiplayer/?room=${qrMatch.groups.code}`;
        return new Response(renderSVG(joinUrl, { ecc: "M", border: 3 }), {
          headers: {
            "content-type": "image/svg+xml; charset=utf-8",
            "cache-control": "public, max-age=300",
            "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
            "x-content-type-options": "nosniff",
            "x-join-url": joinUrl,
          },
        });
      }

      const reportMatch = url.pathname.match(new RegExp(`^/api/teacher/reports/${ROOM_CODE}$`));
      if (request.method === "GET" && reportMatch?.groups?.code) {
        return await teacherReport(env, reportMatch.groups.code, (await requireTeacherSession(request, env)).email);
      }

      if (url.pathname === "/" || url.pathname === "/multiplayer") {
        return Response.redirect(`${url.origin}/multiplayer/${url.search}`, 308);
      }
      if (env.ASSETS && request.method === "GET" && url.pathname.startsWith("/multiplayer/")) {
        const assetUrl = new URL(request.url);
        if (url.pathname === "/multiplayer/") {
          assetUrl.pathname = "/index.html";
          return env.ASSETS.fetch(new Request(assetUrl, request));
        }
        if (url.pathname === "/multiplayer/picture-word") {
          return Response.redirect(`${url.origin}/multiplayer/picture-word/${url.search}`, 308);
        }
        const assetPath = url.pathname === "/multiplayer/picture-word/"
          ? "/picture-word/index.html"
          : assetUrl.pathname.slice("/multiplayer".length) || "/";
        assetUrl.pathname = assetPath;
        return env.ASSETS.fetch(new Request(assetUrl, request));
      }
      return json({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      if (error instanceof AuthError) return json({ error: error.code, message: error.message }, error.status);
      if (error instanceof HttpError) return json({ error: error.code, message: error.message }, error.status);
      if (error instanceof SyntaxError) return json({ error: "INVALID_JSON" }, 400);
      console.error(error);
      return json({ error: "INTERNAL_ERROR" }, 500);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const cutoff = Date.now() - 90 * 24 * 60 * 60_000;
    await env.REPORTS.batch([
      env.REPORTS.prepare(
        "DELETE FROM player_results WHERE room_id IN (SELECT room_id FROM room_reports WHERE finished_at < ?)",
      ).bind(cutoff),
      env.REPORTS.prepare("DELETE FROM room_reports WHERE finished_at < ?").bind(cutoff),
    ]);
    await cleanupAuth(env);
  },
} satisfies ExportedHandler<Env>;

async function pictureWordRoute(request: Request, env: Env, url: URL): Promise<Response> {
  const root = "/api/picture-word/rooms";
  if (request.method === "POST" && url.pathname === root) {
    const { email: teacherEmail } = await requireTeacherSession(request, env, "mutation");
    const classroomDeck = parsePictureWordDeck(
      env.PICTURE_WORD_DECK_JSON,
      env.PICTURE_WORD_DECK_EXTRA_JSON,
      env.PICTURE_WORD_DECK_PART_3_JSON,
      env.PICTURE_WORD_DECK_PART_4_JSON,
      env.PICTURE_WORD_DECK_PART_5_JSON,
      env.PICTURE_WORD_DECK_PART_6_JSON,
    );
    let deck = classroomDeck;
    if (classroomDeck && env.ASSETS) {
      const shared = await env.ASSETS.fetch(new Request(new URL("/picture-word/solo-deck.json", url)));
      deck = shared.ok ? combinePictureWordDecks(classroomDeck, await shared.json().catch(() => null)) : null;
    }
    if (!deck) return json({ error: "DECK_UNAVAILABLE", message: "Classroom puzzles are unavailable." }, 503);
    const body = await pictureWordBody(request, 12 * 1024);
    const settings = pictureWordSettings(body, deck.length);
    if (!settings) return json({ error: "INVALID_SETTINGS", message: "Choose valid round and hint settings." }, 400);
    const available = settings.level === undefined ? deck : deck.filter((puzzle) => puzzle.level === settings.level);
    const seen = new Map<string, number>();
    if (Array.isArray(body.seenPuzzleIds)) {
      body.seenPuzzleIds.slice(-1000).forEach((id, i) => {
        if (typeof id === "string") seen.set(id, i);
      });
    }
    const draw = (pool: typeof deck, count: number) => {
      const fresh = pool.filter((puzzle) => !seen.has(puzzle.id));
      if (fresh.length >= count) return randomSample(fresh, count);
      const oldest = pool.filter((puzzle) => seen.has(puzzle.id))
        .sort((a, b) => seen.get(a.id)! - seen.get(b.id)!);
      return randomSample([...fresh, ...oldest.slice(0, count - fresh.length)], count);
    };
    const puzzles = settings.lesson
      ? Array.from({ length: PICTURE_WORD_LEVEL_COUNT }, (_, i) =>
        draw(deck.filter((puzzle) => puzzle.level === i + 1), 1)).flat()
      : draw(available, settings.rounds);
    if (puzzles.length !== settings.rounds) {
      return json({ error: "DECK_UNAVAILABLE", message: "Classroom puzzles are unavailable for these settings." }, 503);
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = randomCode();
      const response = await env.PICTURE_WORD_ROOMS.getByName(code).fetch("https://room/initialize", {
        method: "POST",
        body: JSON.stringify({ settings, puzzles, code, teacherEmail }),
      });
      if (response.status !== 409) return response;
    }
    return json({ error: "ROOM_CREATE_FAILED", message: "A room code could not be assigned. Try again." }, 503);
  }

  const match = url.pathname.match(/^\/api\/picture-word\/rooms\/(\d{6})(?:\/(join|start|hint|next|end-round|guess))?$/);
  if (!match) return json({ error: "NOT_FOUND" }, 404);
  const [, code, action = "state"] = match;
  if (request.method !== (action === "state" ? "GET" : "POST")) return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const headers = new Headers();
  if (action === "start" || action === "hint" || action === "next" || action === "end-round") {
    headers.set("x-picture-teacher", (await requireTeacherSession(request, env, "mutation")).email);
  } else if (action === "state" || action === "guess") {
    const authorization = request.headers.get("authorization");
    if (authorization) {
      const token = authorization.match(/^Bearer ([a-f0-9-]{36})$/i)?.[1];
      if (!token) return json({ error: "PLAYER_TOKEN_INVALID", message: "Player session is invalid." }, 401);
      headers.set("x-picture-player", token);
    } else if (action === "state") {
      try {
        headers.set("x-picture-teacher", (await requireTeacherSession(request, env)).email);
      } catch (error) {
        if (!(error instanceof AuthError) || error.code !== "TEACHER_LOGIN_REQUIRED") throw error;
      }
    }
  }
  const body = request.method === "POST" ? JSON.stringify(await pictureWordBody(request)) : undefined;
  return env.PICTURE_WORD_ROOMS.getByName(code).fetch(`https://room/${action}`, { method: request.method, headers, body });
}

async function pictureWordBody(request: Request, limit = 2048): Promise<Record<string, unknown>> {
  assertContentLength(request, limit);
  if (!request.body) return {};
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  const body: unknown = text ? JSON.parse(text) : {};
  if (!isPlainObject(body)) throw new HttpError(400, "INVALID_REQUEST", "Send a JSON object.");
  return body;
}

async function createRoom(request: Request, env: Env, origin: string): Promise<Response> {
  const teacherEmail = (await requireTeacherSession(request, env, "mutation")).email;
  assertContentLength(request, 3_000_000);
  const rawBody = await request.json<unknown>();
  if (!isPlainObject(rawBody)) {
    throw new HttpError(400, "INVALID_REQUEST", "Room settings must be a JSON object.");
  }
  const body = rawBody as {
    grade?: string;
    unitKey?: string;
    mode?: RoomMode;
    playStyle?: PlayStyle;
    teamCount?: number;
    setTitle?: string;
    customQuestions?: Array<{
      prompt?: string;
      question?: string;
      answer?: string;
      choices?: string[];
      image?: string;
    }>;
    durationSeconds?: number;
    kartLaps?: number;
    questionCount?: number;
    allowLateJoin?: boolean;
    shuffleQuestions?: boolean;
    allowSteal?: boolean;
    allowScoreSwap?: boolean;
  };
  const mode = body.mode ?? "score_race";
  if (!(ACTIVE_ROOM_MODES as readonly string[]).includes(mode)) {
    throw new HttpError(400, "INVALID_MODE", "Choose a valid game mode.");
  }
  if (body.kartLaps !== undefined && (mode !== "grammar_kart" || !validKartLaps(body.kartLaps))) {
    throw new HttpError(400, "INVALID_KART_LAPS", "Choose 1, 3, or 5 laps.");
  }
  const playStyle = body.playStyle ?? "individual";
  if (playStyle !== "individual" && playStyle !== "team") {
    throw new HttpError(400, "INVALID_PLAY_STYLE", "Choose individual or team play.");
  }
  if (mode === "grammar_kart" && playStyle !== "individual") {
    throw new HttpError(400, "INVALID_PLAY_STYLE", "Kart races are individual.");
  }
  if (playStyle === "team" && (!Number.isInteger(body.teamCount) || body.teamCount! < 2 || body.teamCount! > 4)) {
    throw new HttpError(400, "INVALID_TEAM_COUNT", "Team play requires 2 to 4 teams.");
  }
  if (playStyle === "individual" && body.teamCount !== undefined) {
    throw new HttpError(400, "INVALID_TEAM_COUNT", "Team count is only available for team play.");
  }
  if (![60, 180, 300, 420, 600].includes(body.durationSeconds ?? 0)) {
    throw new HttpError(400, "INVALID_DURATION", "Choose 1, 3, 5, 7, or 10 minutes.");
  }
  if (!Number.isInteger(body.questionCount) || (body.questionCount ?? 0) < 1) {
    throw new HttpError(400, "INVALID_QUESTION_COUNT", "Choose at least one question.");
  }
  if (body.allowLateJoin !== undefined && typeof body.allowLateJoin !== "boolean") {
    throw new HttpError(400, "INVALID_LATE_JOIN", "Late join setting must be true or false.");
  }
  if (body.shuffleQuestions !== undefined && typeof body.shuffleQuestions !== "boolean") {
    throw new HttpError(400, "INVALID_SHUFFLE", "Shuffle setting must be true or false.");
  }
  if (body.allowSteal !== undefined && typeof body.allowSteal !== "boolean") throw new HttpError(400, "INVALID_ROOM", "allowSteal must be boolean.");
  if (body.allowScoreSwap !== undefined && typeof body.allowScoreSwap !== "boolean") throw new HttpError(400, "INVALID_ROOM", "allowScoreSwap must be boolean.");
  const allowLateJoin = body.allowLateJoin ?? true;
  const shuffleQuestions = body.shuffleQuestions ?? true;
  if (body.customQuestions !== undefined && !Array.isArray(body.customQuestions)) {
    throw new HttpError(400, "INVALID_CUSTOM_SET", "Custom questions must be a list.");
  }
  const customQuestions = Array.isArray(body.customQuestions) ? normalizeCustomQuestions(body.customQuestions) : null;
  let grade: string;
  let unitKey: string;
  let setTitle = "";
  let questions: Question[];
  if (customQuestions) {
    if (customQuestions.length < 5) throw new HttpError(400, "INVALID_CUSTOM_SET", "Add at least five custom questions.");
    if (body.questionCount !== customQuestions.length) {
      throw new HttpError(400, "INVALID_QUESTION_COUNT", "Custom question count does not match.");
    }
    grade = "custom";
    unitKey = "custom-local";
    setTitle = String(body.setTitle || "내 퀴즈 세트").trim().slice(0, 80) || "내 퀴즈 세트";
    questions = customQuestions;
  } else {
    if (body.grade !== "g1" && body.grade !== "g2") throw new HttpError(400, "INVALID_GRADE", "Choose a valid grade.");
    if (typeof body.unitKey !== "string" || !body.unitKey.startsWith(`${body.grade}-`)) {
      throw new HttpError(400, "INVALID_UNIT", "Choose a unit in the selected grade.");
    }
    const pool = questionBank(env).units[body.unitKey];
    if (!pool?.length) throw new HttpError(400, "INVALID_UNIT", "Question unit not found.");
    if (body.questionCount! > pool.length) throw new HttpError(400, "INVALID_QUESTION_COUNT", "That unit has fewer questions.");
    grade = body.grade;
    unitKey = body.unitKey;
    questions = shuffleQuestions ? randomSample(pool, body.questionCount!) : pool.slice(0, body.questionCount!);
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = randomCode();
    const response = await env.ROOMS.getByName(code).fetch("https://room/internal/initialize", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        roomId: crypto.randomUUID(),
        code,
        teacherEmail,
        grade,
        unitKey,
        setTitle,
        durationSeconds: body.durationSeconds,
        kartLaps: body.kartLaps,
        allowLateJoin,
        shuffleQuestions,
        allowSteal: body.allowSteal ?? true,
        allowScoreSwap: body.allowScoreSwap ?? true,
        mode,
        playStyle,
        teamCount: playStyle === "team" ? body.teamCount : undefined,
        questions,
        createdAt: Date.now(),
        studentRecordRetention: env.STUDENT_RECORD_RETENTION === "session" ? "session" : "legacy",
      }),
    });
    if (response.status === 409) continue;
    if (!response.ok) return response;
    const payload = await response.json<{ state: unknown }>();
    return json({ code, joinUrl: `${origin}/multiplayer/?room=${code}`, state: payload.state }, 201);
  }
  throw new HttpError(503, "ROOM_CODE_UNAVAILABLE", "Try creating the room again.");
}

async function listTeacherQuizSets(request: Request, env: Env): Promise<Response> {
  const teacherEmail = (await requireTeacherSession(request, env)).email;
  const rows = await env.REPORTS.prepare(
    `SELECT id, teacher_email, title, questions_json, created_at, updated_at
     FROM teacher_quiz_sets
     WHERE teacher_email = ?
     ORDER BY updated_at DESC, created_at DESC`,
  ).bind(teacherEmail).all<TeacherQuizSetRow>();
  return json({ sets: rows.results.map(camelTeacherQuizSet) });
}

async function listTeacherQuizSetTemplates(request: Request, env: Env): Promise<Response> {
  await requireTeacherSession(request, env);
  const units = questionBank(env).units;
  return json({ templates: Object.entries(units).map(([unitKey, questions]) => ({
    id: `template-${unitKey}`,
    title: unitKey,
    grade: unitKey.startsWith("g2-") ? "g2" : "g1",
    unitKey,
    questions,
  })) });
}

async function createTeacherQuizSet(request: Request, env: Env): Promise<Response> {
  const teacherEmail = (await requireTeacherSession(request, env, "mutation")).email;
  const input = await parseTeacherQuizSet(request);
  const now = Date.now();
  const id = crypto.randomUUID();
  await env.REPORTS.prepare(
    `INSERT INTO teacher_quiz_sets
      (id, teacher_email, title, questions_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(id, teacherEmail, input.title, JSON.stringify(input.questions), now, now).run();
  return json({ set: camelTeacherQuizSet({
    id,
    teacher_email: teacherEmail,
    title: input.title,
    questions_json: JSON.stringify(input.questions),
    created_at: now,
    updated_at: now,
  }) }, 201);
}

async function updateTeacherQuizSet(request: Request, env: Env, id: string): Promise<Response> {
  const teacherEmail = (await requireTeacherSession(request, env, "mutation")).email;
  const input = await parseTeacherQuizSet(request);
  const now = Date.now();
  const result = await env.REPORTS.prepare(
    `UPDATE teacher_quiz_sets
     SET title = ?, questions_json = ?, updated_at = ?
     WHERE id = ? AND teacher_email = ?`,
  ).bind(input.title, JSON.stringify(input.questions), now, id, teacherEmail).run();
  if (!result.meta.changes) throw new HttpError(404, "QUIZ_SET_NOT_FOUND", "Quiz set not found.");
  const row = await env.REPORTS.prepare(
    `SELECT id, teacher_email, title, questions_json, created_at, updated_at
     FROM teacher_quiz_sets WHERE id = ? AND teacher_email = ?`,
  ).bind(id, teacherEmail).first<TeacherQuizSetRow>();
  if (!row) throw new HttpError(404, "QUIZ_SET_NOT_FOUND", "Quiz set not found.");
  return json({ set: camelTeacherQuizSet(row) });
}

async function parseTeacherQuizSet(request: Request): Promise<{ title: string; questions: Question[] }> {
  assertContentLength(request, 3_000_000);
  const rawBody = await request.json<unknown>();
  if (!isPlainObject(rawBody) || !Array.isArray(rawBody.questions)) {
    throw new HttpError(400, "INVALID_QUIZ_SET", "Quiz set title and questions are required.");
  }
  const questions = normalizeCustomQuestions(rawBody.questions);
  if (questions.length < 1) throw new HttpError(400, "INVALID_QUIZ_SET", "Add at least one question.");
  const title = String(rawBody.title || "내 퀴즈 세트").trim().slice(0, 80) || "내 퀴즈 세트";
  return { title, questions };
}

interface TeacherQuizSetRow {
  id: string;
  teacher_email: string;
  title: string;
  questions_json: string;
  created_at: number;
  updated_at: number;
}

function camelTeacherQuizSet(row: TeacherQuizSetRow): TeacherQuizSet {
  let questions: Question[];
  try {
    const parsed = JSON.parse(row.questions_json);
    questions = Array.isArray(parsed) ? parsed : [];
  } catch {
    questions = [];
  }
  return {
    id: row.id,
    teacherEmail: row.teacher_email,
    title: row.title,
    questions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeCustomQuestions(input: unknown[]): Question[] {
  if (input.length > 30) throw new HttpError(400, "INVALID_CUSTOM_SET", "Use 30 questions or fewer.");
  let imageBytes = 0;
  const base = input.map((item, index) => {
    if (!isPlainObject(item)) {
      throw new HttpError(400, "INVALID_CUSTOM_SET", `Question ${index + 1} is invalid.`);
    }
    const prompt = String(item.prompt || item.question || "").trim();
    const answer = String(item.answer || "").trim();
    if (!prompt || !answer || prompt.length > 500 || answer.length > 200) {
      throw new HttpError(400, "INVALID_CUSTOM_SET", `Question ${index + 1} is incomplete or too long.`);
    }
    const image = String(item.image || "");
    if (image) {
      if (!/^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(image) || image.length > 350_000) {
        throw new HttpError(400, "INVALID_CUSTOM_IMAGE", `Question ${index + 1} image is invalid or too large.`);
      }
      imageBytes += image.length;
    }
    return {
      id: `custom-${index + 1}`,
      kor: "",
      eng: prompt,
      ans: answer,
      opts: [...new Set((Array.isArray(item.choices) ? item.choices : []).map((value) => String(value).trim()).filter(Boolean))].slice(0, 4),
      level: "custom",
      type: "mcq",
      ...(image ? { image } : {}),
    } satisfies Question;
  });
  if (imageBytes > 2_500_000) throw new HttpError(400, "INVALID_CUSTOM_IMAGE", "Custom set images are too large together.");
  const answerPool = [...new Set(base.map((question) => question.ans))];
  return base.map((question) => {
    const opts = [...new Set([question.ans, ...question.opts, ...answerPool.filter((answer) => answer !== question.ans)])].slice(0, 4);
    if (opts.length < 2) throw new HttpError(400, "INVALID_CUSTOM_SET", "Custom questions need at least two different answers.");
    return { ...question, opts };
  });
}

async function forward(
  env: Env,
  code: string,
  path: string,
  source: Request,
  extraHeaders: Record<string, string> = {},
  includeBody = true,
): Promise<Response> {
  assertContentLength(source, 3_000_000);
  if (!includeBody && source.body) await source.arrayBuffer();
  const headers = new Headers(extraHeaders);
  const contentType = source.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  return env.ROOMS.getByName(code).fetch(`https://room${path}`, {
    method: source.method,
    headers,
    body: includeBody ? source.body : undefined,
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function assertContentLength(request: Request, maxBytes: number): void {
  const contentLength = request.headers.get("content-length");
  if (!contentLength) return;
  const length = Number(contentLength);
  if (!Number.isSafeInteger(length) || length < 0 || length > maxBytes) {
    throw new HttpError(413, "REQUEST_TOO_LARGE", "Request body is too large.");
  }
}

async function teacherReport(env: Env, code: string, email: string): Promise<Response> {
  const sessionReport = await env.ROOMS.getByName(code).fetch("https://room/internal/report", {
    headers: { "x-room-teacher-email": email },
  });
  if (sessionReport.ok || sessionReport.status === 403) return sessionReport;
  if (sessionReport.status !== 404) return json({ error: "REPORT_UNAVAILABLE" }, 503);
  const room = await env.REPORTS.prepare(
    `SELECT * FROM room_reports
     WHERE code = ? AND teacher_email = ?
     ORDER BY finished_at DESC, created_at DESC
     LIMIT 1`,
  ).bind(code, email).first<Record<string, unknown>>();
  if (!room) return json({ error: "REPORT_NOT_FOUND" }, 404);
  const players = await env.REPORTS.prepare(
    "SELECT * FROM player_results WHERE room_id = ? ORDER BY rank ASC",
  ).bind(room.room_id).all<Record<string, unknown>>();
  return json({
    room: camelRoom(room),
    players: players.results.map((row) => camelPlayer(row, code)),
  });
}

function camelRoom(row: Record<string, unknown>) {
  return {
    code: row.code,
    teacherEmail: row.teacher_email,
    grade: row.grade,
    unitKey: row.unit_key,
    mode: row.mode || "score_race",
    playStyle: row.play_style || "individual",
    teamCount: row.team_count || undefined,
    setTitle: row.set_title || "",
    durationSeconds: row.duration_seconds,
    questionCount: row.question_count,
    participantCount: row.participant_count,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
    ...(typeof row.escape_summary_json === "string" && row.escape_summary_json
      ? { escapeSummary: JSON.parse(row.escape_summary_json) }
      : {}),
  };
}

function camelPlayer(row: Record<string, unknown>, code: string) {
  return {
    roomCode: code,
    playerId: row.player_id,
    nickname: row.nickname,
    rank: row.rank,
    score: row.score,
    accuracy: row.accuracy,
    correctCount: row.correct_count,
    answeredCount: row.answered_count,
    averageResponseTimeMs: row.average_response_time_ms,
    teamId: row.team_id || undefined,
    teamNumber: row.team_number || undefined,
    ...(row.escape_rooms_cleared !== null && row.escape_rooms_cleared !== undefined
      ? {
          escape: {
            roomsCleared: row.escape_rooms_cleared,
            discoveredCount: row.escape_discovered_count,
            ...(row.escape_escaped_at !== null && row.escape_escaped_at !== undefined
              ? { escapedAt: row.escape_escaped_at }
              : {}),
          },
        }
      : {}),
  };
}

function questionBank(env: Env): QuestionBank {
  if (env.ENVIRONMENT !== "production" && env.QUESTION_BANK_JSON) {
    return JSON.parse(env.QUESTION_BANK_JSON) as QuestionBank;
  }
  return bundledQuestionBank as QuestionBank;
}

function randomCode(): string {
  return String((crypto.getRandomValues(new Uint32Array(1))[0] % 900_000) + 100_000);
}

function randomSample<T>(values: T[], count: number): T[] {
  const output = [...values];
  for (let index = output.length - 1; index > 0; index -= 1) {
    const random = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
    const swapIndex = Math.floor(random * (index + 1));
    [output[index], output[swapIndex]] = [output[swapIndex], output[index]];
  }
  return output.slice(0, count);
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}
