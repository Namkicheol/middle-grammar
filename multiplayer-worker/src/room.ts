import {
  EngineError,
  createRoomState,
  joinPlayer,
  normalizeNickname,
  publicRoomState,
  startRoom,
  prepareClassroomPlayer,
  releaseClassroomQuestion,
  submitAnswer,
  chooseTreasure,
  spaceAction,
  escapeAction,
  mazeMove,
  kartAction,
  settleKartRace,
  teacherRoomState,
  type RoomState,
} from "./room-engine";
import type { Env, RoomInitBody, RoomRecord, SocketAttachment } from "./types";
import { getTeacherSessionByHash } from "./auth";
import { advanceKart, type KartWeapon } from "./kart-game";

const RECORD_KEY = "room";
const MAX_PLAYERS = 60;
const MAX_PENDING_TICKETS_PER_PLAYER = 2;
const MAX_ACTIVE_STUDENT_SOCKETS_PER_PLAYER = 2;
const MAX_ACTIVE_SOCKETS_PER_ROOM = MAX_PLAYERS + 4;
const RECONNECT_WINDOW_MS = 60_000;
const TICKET_TTL_MS = 60_000;
const REPORT_RETRY_MS = 60_000;
const LOBBY_TTL_MS = 24 * 60 * 60_000;
const FINISHED_ROOM_TTL_MS = 24 * 60 * 60_000;
const SESSION_LOBBY_TTL_MS = 2 * 60 * 60_000;
const SESSION_FINISHED_TTL_MS = 30 * 60_000;

export class GameRoom implements DurableObject {
  private lastKartBroadcastAt = 0;
  constructor(
    private readonly ctx: DurableObjectState,
    private readonly env: Env,
  ) {}

  async fetch(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (request.method === "POST" && url.pathname === "/internal/initialize") {
        return await this.initialize(readObject(await request.json()) as unknown as RoomInitBody);
      }
      if (request.method === "POST" && url.pathname === "/internal/join") {
        return await this.join(readObject(await request.json()) as { nickname: string });
      }
      if (request.method === "POST" && url.pathname === "/internal/socket-ticket") {
        return await this.issueSocketTicket(request, readObject(await request.json()) as { playerId: string });
      }
      if (request.method === "GET" && url.pathname === "/internal/state") {
        return await this.state(request, url);
      }
      if (request.method === "GET" && url.pathname === "/internal/report") {
        const record = await this.requireRecord();
        this.assertTeacher(record, request.headers.get("x-room-teacher-email") ?? "");
        if (record.studentRecordRetention !== "session" || record.state.status !== "finished") {
          return json({ error: "REPORT_NOT_FOUND" }, 404);
        }
        return json(sessionReport(record));
      }
      if (request.method === "POST" && url.pathname === "/internal/start") {
        return await this.start(request);
      }
      if (request.method === "POST" && url.pathname === "/internal/finish") {
        return await this.finish(request);
      }
      if (request.method === "POST" && url.pathname === "/internal/treasure-choice") {
        return await this.treasureChoice(request, readObject(await request.json()) as { playerId: string; choiceId: string });
      }
      if (request.method === "POST" && url.pathname === "/internal/maze-move") {
        return await this.mazeMove(request, readObject(await request.json()) as { playerId: string; seq: number; direction: string });
      }
      if (request.method === "GET" && url.pathname === "/internal/ws") {
        return await this.openSocket(request, url);
      }
      if (request.method === "POST" && url.pathname === "/internal/revoke-teacher-session") {
        const hash = request.headers.get("x-room-teacher-session-hash");
        if (!hash) return json({ error: "INVALID_SESSION" }, 400);
        for (const socket of this.ctx.getWebSockets()) {
          const attachment = socket.deserializeAttachment() as SocketAttachment | null;
          if (attachment?.teacherSessionHash === hash) socket.close(1008, "Teacher session ended");
        }
        return json({ ok: true });
      }
      return json({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      return errorResponse(error);
    }
  }

  async alarm(): Promise<void> {
    await this.closeInvalidTeacherSockets();
    const record = await this.getRecord();
    if (!record) return;
    const now = Date.now();
    if (record.state.status === "lobby") {
      const lobbyTtl = record.studentRecordRetention === "session" ? SESSION_LOBBY_TTL_MS : LOBBY_TTL_MS;
      if (now >= record.state.createdAt + lobbyTtl) await this.cleanup();
      else await this.ctx.storage.setAlarm(this.nextAlarmAt(record.state.createdAt + lobbyTtl));
      return;
    }
    if (record.state.status === "playing") {
      const deadline = record.state.startedAt! + record.state.durationSeconds * 1_000;
      if (now >= deadline) await this.finishRoom(record, now);
      else if (record.state.mode === "grammar_kart") {
        record.state = settleKartRace(record.state, now);
        await this.putRecord(record);
        if (Object.values(record.state.players).length > 0 && Object.values(record.state.players).every((player) => Boolean(player.kart && advanceKart(player.kart, now).finishedAt))) {
          record.state.players = Object.fromEntries(Object.entries(record.state.players).map(([id, player]) =>
            [id, player.kart ? { ...player, kart: advanceKart(player.kart, now) } : player]));
          await this.putRecord(record);
          await this.finishRoom(record, now);
        } else {
          await this.broadcastState(record);
          await this.ctx.storage.setAlarm(this.nextAlarmAt(Math.min(deadline, now + 1000)));
        }
      } else {
        // A preparation barrier's first alarm also publishes the common start.
        await this.broadcastState(record);
        await this.ctx.storage.setAlarm(this.nextAlarmAt(deadline));
      }
      return;
    }
    if (!record.reportStored) {
      await this.finishRoom(record, record.state.finishedAt ?? now);
      return;
    }
    const finishedTtl = record.studentRecordRetention === "session" ? SESSION_FINISHED_TTL_MS : FINISHED_ROOM_TTL_MS;
    const cleanupAt = (record.state.finishedAt ?? now) + finishedTtl;
    if (now >= cleanupAt) await this.cleanup();
    else await this.ctx.storage.setAlarm(this.nextAlarmAt(cleanupAt));
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    if (attachment?.role === "teacher" && !(await this.teacherSocketValid(attachment))) {
      socket.close(1008, "Teacher session ended");
      return;
    }
    let record: RoomRecord | undefined;
    let payload: { type?: string; questionId?: string; occurrenceIndex?: number; answer?: string; timedOut?: boolean; choiceId?: string; seq?: number; lane?: number; weapon?: string; direction?: string; action?: string; hotspotId?: string; code?: string; planetId?: string; targetPlayerId?: string } = {};
    try {
      payload = JSON.parse(
        typeof message === "string" ? message : new TextDecoder().decode(message),
      ) as typeof payload;
      if (attachment?.role !== "student" || !attachment.playerId || !attachment.resumeTokenHash) {
        throw new EngineError("INVALID_ANSWER", "Invalid WebSocket message.");
      }
      record = await this.requireRecord();
      this.assertPlayerHash(record.state, attachment.playerId, attachment.resumeTokenHash);
      if (payload.type === "classroom_prepare" || payload.type === "classroom_ready") {
        const previous = record.state;
        record.state = prepareClassroomPlayer(previous, attachment.playerId, Date.now(), payload.type === "classroom_ready");
        if (record.state !== previous) {
          await this.putRecord(record);
          if (record.state.status === "playing" && previous.startedAt !== record.state.startedAt) {
            await this.ctx.storage.setAlarm(this.nextAlarmAt(record.state.startedAt! + record.state.durationSeconds * 1000));
            await this.broadcastState(record);
          }
        }
        return;
      }
      if (payload.type === "classroom_question") {
        const previous = record.state;
        record.state = releaseClassroomQuestion(previous, attachment.playerId, Date.now());
        if (record.state !== previous) await this.putRecord(record);
        socket.send(JSON.stringify({ type: "classroom_question", state: studentView(record, attachment.playerId) }));
        return;
      }
      if (payload.type === "treasure_choice") {
        if (typeof payload.choiceId !== "string" || !payload.choiceId) {
          throw new EngineError("TREASURE_NOT_AVAILABLE", "Invalid treasure choice.");
        }
        const chosen = chooseTreasure(record.state, {
          playerId: attachment.playerId,
          choiceId: payload.choiceId,
          serverNow: Date.now(),
        });
        record.state = chosen.state;
        await this.putRecord(record);
        socket.send(JSON.stringify({
          type: "treasure_result",
          result: chosen.result,
          state: studentView(record, attachment.playerId),
        }));
        await this.broadcastState(record);
        return;
      }
      if (payload.type === "maze_move") {
        if (!Number.isInteger(payload.seq) || typeof payload.direction !== "string") {
          throw new EngineError("INVALID_MAZE_MOVE", "Invalid maze move.");
        }
        const moved = mazeMove(record.state, {
          playerId: attachment.playerId,
          seq: payload.seq!,
          direction: payload.direction as "up" | "down" | "left" | "right",
          serverNow: Date.now(),
        });
        record.state = moved.state;
        await this.putRecord(record);
        socket.send(JSON.stringify({
          type: "maze_move_result",
          result: moved.result,
          state: studentView(record, attachment.playerId),
        }));
        await this.broadcastState(record);
        return;
      }
      if (payload.type === "kart_move" || payload.type === "kart_item" || payload.type === "kart_weapon") {
        const now = Date.now();
        const moved = kartAction(record.state, {
          playerId: attachment.playerId,
          action: payload.type === "kart_move" ? "move" : payload.type === "kart_item" ? "item" : "weapon",
          lane: payload.lane,
          seq: payload.seq,
          weapon: payload.weapon as KartWeapon | undefined,
          serverNow: now,
        });
        record.state = moved.state;
        await this.putRecord(record);
        socket.send(JSON.stringify({ type: "kart_result", result: moved.result, state: studentView(record, attachment.playerId) }));
        if (now - this.lastKartBroadcastAt >= 1000 || payload.type !== "kart_move" || moved.result.finishedAt) {
          this.lastKartBroadcastAt = now;
          await this.broadcastState(record);
        }
        if (Object.values(record.state.players).every((player) => Boolean(player.kart && advanceKart(player.kart, now).finishedAt))) {
          record.state.players = Object.fromEntries(Object.entries(record.state.players).map(([id, player]) =>
            [id, player.kart ? { ...player, kart: advanceKart(player.kart, now) } : player]));
          await this.putRecord(record);
          await this.finishRoom(record, now);
        }
        return;
      }
      if (payload.type === "space_action") {
        if (!Number.isInteger(payload.seq) || (payload.action !== "choose_planet" && payload.action !== "resolve_effect")) {
          throw new EngineError("INVALID_SPACE_ACTION", "Invalid space action.");
        }
        const acted = spaceAction(record.state, {
          playerId: attachment.playerId,
          action: payload.action,
          seq: payload.seq!,
          planetId: payload.planetId,
          targetPlayerId: payload.targetPlayerId,
          serverNow: Date.now(),
        });
        record.state = acted.state;
        await this.putRecord(record);
        socket.send(JSON.stringify({
          type: "space_result",
          result: acted.result,
          room: studentView(record, attachment.playerId),
        }));
        await this.broadcastState(record);
        return;
      }
      if (payload.type === "escape_action") {
        if (!Number.isInteger(payload.seq) ||
          (payload.action !== "inspect" && payload.action !== "unlock")) {
          throw new EngineError("INVALID_ESCAPE_ACTION", "Invalid escape action.");
        }
        const escaped = escapeAction(record.state, {
          playerId: attachment.playerId,
          action: payload.action,
          seq: payload.seq!,
          hotspotId: payload.hotspotId,
          code: payload.code,
          serverNow: Date.now(),
        });
        record.state = escaped.state;
        await this.putRecord(record);
        socket.send(JSON.stringify({
          type: "escape_result",
          result: escaped.result,
          room: studentView(record, attachment.playerId),
        }));
        await this.broadcastState(record);
        return;
      }
      if (
        payload.type !== "answer" ||
        typeof payload.questionId !== "string" ||
        !Number.isInteger(payload.occurrenceIndex) ||
        typeof payload.answer !== "string"
      ) {
        throw new EngineError("INVALID_ANSWER", "Invalid WebSocket message.");
      }
      const submitted = submitAnswer(record.state, {
        playerId: attachment.playerId,
        questionId: payload.questionId,
        occurrenceIndex: payload.occurrenceIndex!,
        answer: payload.answer,
        timedOut: payload.timedOut === true,
        serverNow: Date.now(),
      });
      record.state = submitted.state;
      await this.putRecord(record);
      socket.send(JSON.stringify({
        type: "answer_result",
        result: submitted.result,
        state: studentView(record, attachment.playerId),
      }));
      await this.broadcastState(record);
    } catch (error) {
      const response = errorPayload(error);
      if (payload?.type === "escape_action" && record && attachment?.playerId) {
        response.room = studentView(record, attachment.playerId);
      }
      if ((payload?.type === "kart_move" || payload?.type === "kart_item" || payload?.type === "kart_weapon") && record && attachment?.playerId) {
        response.room = studentView(record, attachment.playerId);
      }
      socket.send(JSON.stringify(response));
    }
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    if (attachment?.role !== "student" || !attachment.playerId) return;
    const hasAnotherSocket = this.ctx.getWebSockets().some((candidate) => {
      if (candidate === socket) return false;
      const other = candidate.deserializeAttachment() as SocketAttachment | null;
      return other?.role === "student" && other.playerId === attachment.playerId;
    });
    if (hasAnotherSocket) return;
    const record = await this.getRecord();
    if (!record) return;
    record.disconnectedAt[attachment.playerId] = Date.now();
    await this.putRecord(record);
  }

  private async initialize(body: RoomInitBody): Promise<Response> {
    if (await this.getRecord()) return json({ error: "ROOM_EXISTS" }, 409);
    const state = createRoomState({
      code: body.code,
      teacherEmail: body.teacherEmail,
      durationSeconds: body.durationSeconds,
      kartLaps: body.kartLaps,
      allowLateJoin: body.allowLateJoin,
      shuffleQuestions: body.shuffleQuestions,
      mode: body.mode,
      playStyle: body.playStyle,
      teamCount: body.teamCount,
      questions: body.questions,
      createdAt: body.createdAt,
    });
    const record: RoomRecord = {
      roomId: body.roomId,
      grade: body.grade,
      unitKey: body.unitKey,
      setTitle: body.setTitle,
      state,
      reportStored: false,
      studentRecordRetention: body.studentRecordRetention ?? "legacy",
      socketTickets: {},
      disconnectedAt: {},
    };
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(RECORD_KEY, record);
      const lobbyTtl = record.studentRecordRetention === "session" ? SESSION_LOBBY_TTL_MS : LOBBY_TTL_MS;
      await transaction.setAlarm(state.createdAt + lobbyTtl);
    });
    return json({ state: teacherView(record) }, 201);
  }

  private async join(body: { nickname: string; kartDesign?: string; kartColor?: string; classroomPrepare?: boolean }): Promise<Response> {
    if (typeof body.nickname !== "string") {
      throw new ResponseError(400, "INVALID_NICKNAME", "Enter a nickname.");
    }
    const playerId = crypto.randomUUID();
    const resumeToken = randomSecret();
    const resumeTokenHash = await sha256(resumeToken);
    const record = await this.requireRecord();
    if (Object.keys(record.state.players).length >= MAX_PLAYERS) {
      throw new ResponseError(409, "ROOM_FULL", "This room already has 60 players.");
    }
    const nickname = normalizeNickname(body.nickname);
    if (Object.values(record.state.players).some((player) => player.nickname === nickname)) {
      throw new ResponseError(409, "NICKNAME_TAKEN", "Choose a different nickname.");
    }
    const joined = joinPlayer(record.state, {
      id: playerId,
      nickname,
      kartDesign: body.kartDesign,
      kartColor: body.kartColor,
      classroomPrepare: body.classroomPrepare === true,
      resumeTokenHash,
      joinedAt: Date.now(),
    });
    record.state = joined.state;
    await this.putRecord(record);
    await this.broadcastState(record);
    return json({ playerId, resumeToken, state: studentView(record, playerId) }, 201);
  }

  private async issueSocketTicket(
    request: Request,
    body: { playerId: string },
  ): Promise<Response> {
    if (typeof body.playerId !== "string" || !body.playerId) {
      throw new ResponseError(400, "INVALID_PLAYER", "Player identity is invalid.");
    }
    const resumeTokenHash = await sha256(request.headers.get("x-resume-token") ?? "");
    const record = await this.requireRecord();
    this.assertPlayerHash(record.state, body.playerId, resumeTokenHash);
    const disconnectedAt = record.disconnectedAt[body.playerId];
    if (disconnectedAt !== undefined && Date.now() - disconnectedAt > RECONNECT_WINDOW_MS) {
      throw new ResponseError(410, "RECONNECT_EXPIRED", "The 60-second reconnect window expired.");
    }
    const now = Date.now();
    pruneTickets(record, now);
    const pendingForPlayer = Object.values(record.socketTickets)
      .filter((issued) => issued.playerId === body.playerId).length;
    if (pendingForPlayer >= MAX_PENDING_TICKETS_PER_PLAYER) {
      throw new ResponseError(429, "SOCKET_TICKET_LIMIT", "Too many pending socket tickets.");
    }
    const ticket = randomSecret();
    const expiresAt = now + TICKET_TTL_MS;
    record.socketTickets[ticket] = { playerId: body.playerId, expiresAt };
    await this.putRecord(record);
    return json({ ticket, expiresAt });
  }

  private async state(request: Request, url: URL): Promise<Response> {
    const playerId = url.searchParams.get("playerId") ?? undefined;
    const resumeTokenHash = playerId
      ? await sha256(request.headers.get("x-resume-token") ?? "")
      : undefined;
    const record = await this.requireRecord();
    const teacherEmail = request.headers.get("x-room-teacher-email");
    if (teacherEmail) {
      this.assertTeacher(record, teacherEmail);
      return json(teacherView(record));
    }
    if (!playerId) return json(studentView(record));
    this.assertPlayerHash(record.state, playerId, resumeTokenHash!);
    return json(studentView(record, playerId));
  }

  private async start(request: Request): Promise<Response> {
    const record = await this.requireRecord();
    this.assertTeacher(record, request.headers.get("x-room-teacher-email") ?? "");
    const startedAt = Date.now();
    record.state = startRoom(record.state, startedAt);
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(RECORD_KEY, record);
      await transaction.setAlarm(this.nextAlarmAt(record.state.mode === "grammar_kart" ? startedAt + 1000 :
        record.state.startedAt! > startedAt ? record.state.startedAt! : record.state.startedAt! + record.state.durationSeconds * 1_000));
    });
    await this.broadcast("start", record);
    return json({ state: teacherView(record) });
  }

  private async treasureChoice(
    request: Request,
    body: { playerId: string; choiceId: string },
  ): Promise<Response> {
    if (typeof body.playerId !== "string" || !body.playerId || typeof body.choiceId !== "string" || !body.choiceId) {
      throw new ResponseError(400, "INVALID_TREASURE_CHOICE", "Treasure choice is invalid.");
    }
    const resumeTokenHash = await sha256(request.headers.get("x-resume-token") ?? "");
    const record = await this.requireRecord();
    this.assertPlayerHash(record.state, body.playerId, resumeTokenHash);
    const chosen = chooseTreasure(record.state, {
      playerId: body.playerId,
      choiceId: body.choiceId,
      serverNow: Date.now(),
    });
    record.state = chosen.state;
    await this.putRecord(record);
    await this.broadcastState(record);
    return json({ result: chosen.result, state: studentView(record, body.playerId) });
  }

  private async mazeMove(
    request: Request,
    body: { playerId: string; seq: number; direction: string },
  ): Promise<Response> {
    if (
      typeof body.playerId !== "string" || !body.playerId ||
      !Number.isInteger(body.seq) ||
      !["up", "down", "left", "right"].includes(body.direction)
    ) {
      throw new ResponseError(400, "INVALID_MAZE_MOVE", "Maze move is invalid.");
    }
    const resumeTokenHash = await sha256(request.headers.get("x-resume-token") ?? "");
    const record = await this.requireRecord();
    this.assertPlayerHash(record.state, body.playerId, resumeTokenHash);
    const moved = mazeMove(record.state, {
      playerId: body.playerId,
      seq: body.seq,
      direction: body.direction as "up" | "down" | "left" | "right",
      serverNow: Date.now(),
    });
    record.state = moved.state;
    await this.putRecord(record);
    await this.broadcastState(record);
    return json({ result: moved.result, state: studentView(record, body.playerId) });
  }

  private async finish(request: Request): Promise<Response> {
    const record = await this.requireRecord();
    this.assertTeacher(record, request.headers.get("x-room-teacher-email") ?? "");
    await this.finishRoom(record, Date.now());
    return json({ state: teacherView(record) });
  }

  private async openSocket(request: Request, url: URL): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "UPGRADE_REQUIRED" }, 426);
    }
    const record = await this.requireRecord();
    let attachment: SocketAttachment;
    const teacherEmail = request.headers.get("x-room-teacher-email");
    if (teacherEmail) {
      this.assertTeacher(record, teacherEmail);
      const sessionHash = request.headers.get("x-room-teacher-session-hash") ?? "";
      const expiresAt = Number(request.headers.get("x-room-teacher-session-expires"));
      attachment = { role: "teacher", teacherSessionHash: sessionHash, teacherSessionExpiresAt: expiresAt };
      if (!(await this.teacherSocketValid(attachment, teacherEmail))) {
        throw new ResponseError(401, "TEACHER_LOGIN_REQUIRED", "Teacher login required.");
      }
    } else {
      const ticket = url.searchParams.get("ticket") ?? "";
      const issued = record.socketTickets[ticket];
      if (!issued || issued.expiresAt < Date.now()) {
        delete record.socketTickets[ticket];
        await this.putRecord(record);
        throw new ResponseError(401, "INVALID_SOCKET_TICKET", "Socket ticket is invalid or expired.");
      }
      const activeSockets = this.ctx.getWebSockets();
      if (activeSockets.length >= MAX_ACTIVE_SOCKETS_PER_ROOM) {
        throw new ResponseError(429, "SOCKET_LIMIT", "This room already has the maximum number of live connections.");
      }
      const activeForPlayer = activeSockets.filter((candidate) => {
        const other = candidate.deserializeAttachment() as SocketAttachment | null;
        return other?.role === "student" && other.playerId === issued.playerId;
      }).length;
      if (activeForPlayer >= MAX_ACTIVE_STUDENT_SOCKETS_PER_PLAYER) {
        throw new ResponseError(429, "SOCKET_LIMIT", "Too many live connections for this player.");
      }
      const player = record.state.players[issued.playerId];
      if (!player) throw new EngineError("UNKNOWN_PLAYER", "Player not found.");
      delete record.socketTickets[ticket];
      delete record.disconnectedAt[issued.playerId];
      attachment = { role: "student", playerId: issued.playerId, resumeTokenHash: player.resumeTokenHash };
      await this.putRecord(record);
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);
    if (attachment.role === "teacher" && attachment.teacherSessionExpiresAt) {
      const scheduled = await this.ctx.storage.getAlarm();
      await this.ctx.storage.setAlarm(this.nextAlarmAt(scheduled ?? record.state.createdAt + LOBBY_TTL_MS));
    }
    server.send(JSON.stringify({ type: "hello", state: this.viewFor(record, attachment) }));
    return new Response(null, { status: 101, webSocket: client });
  }

  private async finishRoom(record: RoomRecord, finishedAt: number): Promise<void> {
    const firstFinish = record.state.status !== "finished";
    if (firstFinish) record.state = { ...record.state, status: "finished", finishedAt };
    if (record.reportStored) return;
    if (record.studentRecordRetention === "session") {
      record.reportStored = true;
      await this.ctx.storage.transaction(async (transaction) => {
        await transaction.put(RECORD_KEY, record);
        await transaction.setAlarm(this.nextAlarmAt((record.state.finishedAt ?? finishedAt) + SESSION_FINISHED_TTL_MS));
      });
      if (firstFinish) await this.broadcast("finish", record);
      return;
    }
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put(RECORD_KEY, record);
      await transaction.setAlarm(this.nextAlarmAt(Date.now() + REPORT_RETRY_MS));
    });
    if (firstFinish) await this.broadcast("finish", record);
    try {
      await this.storeReport(record);
      record.reportStored = true;
      const cleanupAt = (record.state.finishedAt ?? finishedAt) + FINISHED_ROOM_TTL_MS;
      await this.ctx.storage.transaction(async (transaction) => {
        await transaction.put(RECORD_KEY, record);
        await transaction.setAlarm(this.nextAlarmAt(cleanupAt));
      });
      if (!firstFinish) await this.broadcast("finish", record);
    } catch (error) {
      await this.ctx.storage.setAlarm(this.nextAlarmAt(Date.now() + REPORT_RETRY_MS));
      throw error;
    }
  }

  private async storeReport(record: RoomRecord): Promise<void> {
    const normalized = normalizeLegacyRecord(record);
    const view = teacherRoomState(normalized.state);
    const escapeSummary = normalized.state.mode === "grammar_escape"
      ? JSON.stringify({
          escapedCount: view.leaderboard.filter((player) => player.escape?.escapedAt !== undefined).length,
          participantCount: view.participantCount,
          teams: view.teamLeaderboard?.map((team) => ({
            teamId: team.teamId,
            roomsCleared: team.escape?.roomsCleared ?? 0,
            discoveredCount: team.escape?.discoveredCount ?? 0,
            ...(team.escape?.escapedAt !== undefined ? { escapedAt: team.escape.escapedAt } : {}),
          })),
        })
      : null;
    const statements: D1PreparedStatement[] = [
      this.env.REPORTS.prepare(
        `INSERT INTO room_reports
          (room_id, code, teacher_email, grade, unit_key, mode, set_title, play_style, team_count,
           duration_seconds, question_count, participant_count, started_at, finished_at, created_at, escape_summary_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(room_id) DO UPDATE SET
           mode = excluded.mode,
           set_title = excluded.set_title,
           play_style = excluded.play_style,
           team_count = excluded.team_count,
           participant_count = excluded.participant_count,
           started_at = excluded.started_at,
           finished_at = excluded.finished_at,
           escape_summary_json = excluded.escape_summary_json`,
      ).bind(
        normalized.roomId,
        normalized.state.code,
        normalized.state.teacherEmail,
        normalized.grade,
        normalized.unitKey,
        normalized.state.mode,
        normalized.setTitle,
        normalized.state.playStyle,
        normalized.state.teamCount ?? null,
        normalized.state.durationSeconds,
        normalized.state.questions.length,
        view.participantCount,
        normalized.state.startedAt ?? null,
        normalized.state.finishedAt,
        normalized.state.createdAt,
        escapeSummary,
      ),
      this.env.REPORTS.prepare("DELETE FROM player_results WHERE room_id = ?").bind(record.roomId),
      ...view.leaderboard.map((player) =>
        this.env.REPORTS.prepare(
          `INSERT INTO player_results
            (room_id, player_id, nickname, rank, score, accuracy, correct_count,
            answered_count, average_response_time_ms, team_id, team_number,
            escape_rooms_cleared, escape_discovered_count, escape_escaped_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
        ).bind(
          record.roomId,
          player.playerId,
          player.nickname,
          player.rank,
          player.score,
          player.accuracy,
          player.correctCount,
          player.answeredCount,
          player.averageResponseTimeMs,
          player.teamId ?? null,
          player.teamNumber ?? null,
          player.escape?.roomsCleared ?? null,
          player.escape?.discoveredCount ?? null,
          player.escape?.escapedAt ?? null,
        ),
      ),
    ];
    await this.env.REPORTS.batch(statements);
  }

  private async broadcast(type: "start" | "finish", record: RoomRecord): Promise<void> {
    await this.sendEach(record, (attachment) => ({ type, state: this.viewFor(record, attachment) }));
  }

  private async broadcastState(record: RoomRecord): Promise<void> {
    await this.sendEach(record, (attachment) => ({ type: "room_state", state: this.viewFor(record, attachment) }));
  }

  private async sendEach(record: RoomRecord, payload: (attachment: SocketAttachment) => unknown): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment;
      try {
        if (attachment.role === "teacher" && !(await this.teacherSocketValid(attachment, record.state.teacherEmail))) {
          socket.close(1008, "Teacher session ended");
          continue;
        }
        socket.send(JSON.stringify(payload(attachment)));
      } catch {
        socket.close(1011, "Unable to update room");
      }
    }
  }

  private async teacherSocketValid(attachment: SocketAttachment, expectedEmail?: string): Promise<boolean> {
    const hash = attachment.teacherSessionHash;
    if (!hash) return false;
    if (this.env.ENVIRONMENT !== "production" && hash.startsWith("dev:")) return true;
    if (!attachment.teacherSessionExpiresAt || attachment.teacherSessionExpiresAt <= Date.now()) return false;
    try {
      const session = await getTeacherSessionByHash(this.env, hash);
      return Boolean(session && (!expectedEmail || session.email === expectedEmail));
    } catch {
      // Authentication storage failure must not stop student play or leak teacher updates.
      return false;
    }
  }

  private async closeInvalidTeacherSockets(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (attachment?.role === "teacher" && !(await this.teacherSocketValid(attachment))) {
        socket.close(1008, "Teacher session ended");
      }
    }
  }

  private nextAlarmAt(roomAlarm: number): number {
    let next = roomAlarm;
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      const expiresAt = attachment?.teacherSessionExpiresAt;
      if (attachment?.role === "teacher" && expiresAt && expiresAt > Date.now() && socket.readyState === WebSocket.OPEN) {
        next = Math.min(next, expiresAt);
      }
    }
    return next;
  }

  private viewFor(record: RoomRecord, attachment: SocketAttachment) {
    return attachment.role === "teacher" ? teacherView(record) : studentView(record, attachment.playerId);
  }

  private assertPlayerHash(state: RoomState, playerId: string, tokenHash: string): void {
    const player = state.players[playerId];
    if (!player || player.resumeTokenHash !== tokenHash) {
      throw new EngineError("UNKNOWN_PLAYER", "Reconnect identity is invalid.");
    }
  }

  private assertTeacher(record: RoomRecord, email: string): void {
    if (record.state.teacherEmail !== email.trim().toLowerCase()) {
      throw new ResponseError(403, "NOT_ROOM_OWNER", "This teacher does not own the room.");
    }
  }

  private async cleanup(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) socket.close(1001, "Room expired");
    await this.ctx.storage.deleteAll();
  }

  private async getRecord(): Promise<RoomRecord | undefined> {
    const record = await this.ctx.storage.get<RoomRecord>(RECORD_KEY);
    if (!record) return undefined;
    const normalized = normalizeLegacyRecord(record);
    if (normalized.studentRecordRetention === "session") {
      const now = Date.now();
      const expiredLobby = normalized.state.status === "lobby" && now >= normalized.state.createdAt + SESSION_LOBBY_TTL_MS;
      const expiredResult = normalized.state.status === "finished" &&
        now >= (normalized.state.finishedAt ?? now) + SESSION_FINISHED_TTL_MS;
      if (expiredLobby || expiredResult) {
        await this.cleanup();
        return undefined;
      }
    }
    return normalized;
  }

  private async requireRecord(): Promise<RoomRecord> {
    const record = await this.getRecord();
    if (!record) throw new ResponseError(404, "ROOM_NOT_FOUND", "Room not found.");
    record.socketTickets ??= {};
    record.disconnectedAt ??= {};
    return record;
  }

  private async putRecord(record: RoomRecord): Promise<void> {
    await this.ctx.storage.put(RECORD_KEY, record);
  }
}

function teacherView(record: RoomRecord) {
  const normalized = normalizeLegacyRecord(record);
  return {
    ...teacherRoomState(normalized.state),
    grade: normalized.grade,
    unitKey: normalized.unitKey,
    setTitle: normalized.setTitle,
    studentRecordRetention: normalized.studentRecordRetention,
    resultExpiresAt: sessionResultExpiresAt(normalized),
  };
}

function studentView(record: RoomRecord, playerId?: string) {
  const normalized = normalizeLegacyRecord(record);
  return {
    ...publicRoomState(normalized.state, playerId),
    grade: normalized.grade,
    unitKey: normalized.unitKey,
    setTitle: normalized.setTitle,
    studentRecordRetention: normalized.studentRecordRetention,
    resultExpiresAt: sessionResultExpiresAt(normalized),
  };
}

function sessionResultExpiresAt(record: RoomRecord): number | undefined {
  return record.studentRecordRetention === "session" && record.state.finishedAt !== undefined
    ? record.state.finishedAt + SESSION_FINISHED_TTL_MS
    : undefined;
}

function normalizeLegacyRecord(record: RoomRecord): RoomRecord {
  const legacyState = record.state as RoomState & { mode?: RoomState["mode"]; playStyle?: RoomState["playStyle"] };
  legacyState.mode ??= "score_race";
  legacyState.playStyle ??= "individual";
  if (legacyState.mode === "grammar_escape") legacyState.escapeRuns ??= {};
  record.setTitle ??= "";
  record.studentRecordRetention ??= "legacy";
  return record;
}

function sessionReport(record: RoomRecord) {
  const normalized = normalizeLegacyRecord(record);
  const view = teacherRoomState(normalized.state);
  return {
    room: {
      code: normalized.state.code,
      teacherEmail: normalized.state.teacherEmail,
      grade: normalized.grade,
      unitKey: normalized.unitKey,
      mode: normalized.state.mode,
      playStyle: normalized.state.playStyle,
      teamCount: normalized.state.teamCount,
      setTitle: normalized.setTitle ?? "",
      durationSeconds: normalized.state.durationSeconds,
      ...(normalized.state.mode === "grammar_kart" ? { kartLaps: normalized.state.kartLaps ?? 1 } : {}),
      questionCount: normalized.state.questions.length,
      participantCount: view.participantCount,
      startedAt: normalized.state.startedAt,
      finishedAt: normalized.state.finishedAt,
      createdAt: normalized.state.createdAt,
      studentRecordRetention: normalized.studentRecordRetention,
      resultExpiresAt: sessionResultExpiresAt(normalized),
      ...(normalized.state.mode === "grammar_escape" ? {
        escapeSummary: {
          escapedCount: view.leaderboard.filter((player) => player.escape?.escapedAt !== undefined).length,
          participantCount: view.participantCount,
          teams: view.teamLeaderboard?.map((team) => ({
            teamId: team.teamId,
            roomsCleared: team.escape?.roomsCleared ?? 0,
            discoveredCount: team.escape?.discoveredCount ?? 0,
            ...(team.escape?.escapedAt !== undefined ? { escapedAt: team.escape.escapedAt } : {}),
          })),
        },
      } : {}),
    },
    players: view.leaderboard.map((player) => ({ ...player, roomCode: normalized.state.code })),
  };
}

function pruneTickets(record: RoomRecord, now: number): void {
  for (const [ticket, value] of Object.entries(record.socketTickets)) {
    if (value.expiresAt < now) delete record.socketTickets[ticket];
  }
}

class ResponseError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function errorPayload(error: unknown): { type: "error"; error: string; message: string; room?: ReturnType<typeof studentView> } {
  if (error instanceof EngineError || error instanceof ResponseError) {
    return { type: "error", error: error.code, message: error.message };
  }
  console.error(error);
  return { type: "error", error: "INTERNAL_ERROR", message: "Unexpected room error." };
}

function errorResponse(error: unknown): Response {
  if (error instanceof SyntaxError) return json({ error: "INVALID_JSON", message: "Request body must be valid JSON." }, 400);
  if (error instanceof EngineError) {
    const status = error.code === "DUPLICATE_ANSWER" || error.code === "DUPLICATE_TREASURE_CHOICE" || error.code === "DUPLICATE_MAZE_MOVE"
      ? 409
      : error.code === "UNKNOWN_PLAYER"
        ? 401
        : error.code === "ROOM_STARTED" || error.code === "ROOM_EXPIRED"
          ? 409
          : 400;
    return json({ error: error.code, message: error.message }, status);
  }
  if (error instanceof ResponseError) return json({ error: error.code, message: error.message }, error.status);
  console.error(error);
  return json({ error: "INTERNAL_ERROR" }, 500);
}

function readObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ResponseError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomSecret(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}
