import assert from "node:assert/strict";

const origin = "http://127.0.0.1:8787";
const teacher = { "X-Dev-Teacher-Email": "teacher@local.test" };
async function api(path, body, headers = {}) {
  const response = await fetch(origin + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  assert(response.ok, `${response.status} ${JSON.stringify(data)}`);
  return data;
}
const room = await api("/teacher/rooms", {
  mode: "score_race", durationSeconds: 60, questionCount: 5, shuffleQuestions: false,
  customQuestions: Array.from({length:5},(_,index)=>({
    prompt:`I ___ student ${index+1}.`,answer:"am",choices:["am","is","are","be"]
  })),
}, teacher);
const path = `/rooms/${room.code}`;
const players = [];
const sockets = [];
const view = player => api(`${path}/state?role=student&playerId=${encodeURIComponent(player.playerId)}`,
  undefined, { "X-Resume-Token": player.resumeToken });
try {
  for (let i=0;i<5;i++) players.push(await api(path+"/join",{nickname:`QA 순위 ${i+1}`}));
  await api(`/teacher/rooms/${room.code}/start`,{},teacher);
  const initial = await view(players[4]);
  assert(initial.leaderboard.length < 5,"Live ranking must retain neighboring-player visibility");
  const student = players[4];
  const {ticket} = await api(path+"/socket-ticket",{playerId:student.playerId},{"X-Resume-Token":student.resumeToken});
  const socket = new WebSocket(origin.replace("http:","ws:")+"/api"+path+"/ws?ticket="+encodeURIComponent(ticket));
  sockets.push(socket);
  function nextMessage(type) {
    return new Promise((resolve,reject)=>{
      const timer = setTimeout(()=>{socket.removeEventListener("message",receive);reject(Error(type+" timeout"));},8000);
      function receive(event){
        const message=JSON.parse(String(event.data));
        if(message.type!==type)return;
        clearTimeout(timer);socket.removeEventListener("message",receive);resolve(message);
      }
      socket.addEventListener("message",receive);
    });
  }
  await nextMessage("hello");
  const q=(await view(student)).self.currentQuestion;
  const answerResult=nextMessage("answer_result");
  socket.send(JSON.stringify({type:"answer",questionId:q.id,occurrenceIndex:q.occurrenceIndex,answer:"am"}));
  assert.equal((await answerResult).result.correct,true);
  const teacherState=await api(`/teacher/rooms/${room.code}/state`,undefined,teacher);
  assert.equal(teacherState.leaderboard[0].nickname,"QA 순위 5");
  assert.equal(teacherState.leaderboard[0].score,100);
  await api(`/teacher/rooms/${room.code}/finish`,{},teacher);
  for (const player of players) {
    const result=await view(player);
    assert.equal(result.status,"finished");
    assert.equal(result.leaderboard.length,5);
    assert.equal(result.leaderboard[0].nickname,"QA 순위 5");
    assert.equal(result.leaderboard.filter(p=>p.isSelf).length,1);
    for(const entry of result.leaderboard){
      assert.deepEqual(Object.keys(entry).sort(),["isSelf","nickname","rank","score"]);
    }
  }
  console.log("PASS: 5 students, live neighboring ranks, authoritative score changes, full sanitized final ranks");
} finally {
  for(const socket of sockets) socket.close();
  await api(`/teacher/rooms/${room.code}/finish`,{},teacher).catch(()=>{});
}
