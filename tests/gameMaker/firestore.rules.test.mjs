import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, doc, documentId, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp,
  arrayRemove, arrayUnion, deleteDoc, deleteField, updateDoc, where, writeBatch,
} from "firebase/firestore";
import { reconcileGameClassAccess, reconcileAllTeachers } from "../../src/features/gameMaker/services/gameClassAccessService.js";
import { reportPage, loadReport, reviewMistakes } from "../../src/features/gameMaker/services/gameReportService.js";
import { launchGame, hostAction, clockOffset, enrolledPlayers } from "../../src/features/gameMaker/services/gameSessionService.js";
import { DEFAULT_GAME_SETTINGS } from "../../src/features/gameMaker/constants.js";
import { joinSession, submitAnswer, watchClassGames, selections } from "../../src/features/gameMaker/services/gamePlayerService.js";
import { changeLibraryGame, fetchGames, saveQuiz, loadQuiz } from "../../src/features/gameMaker/services/gameLibraryService.js";

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const loopback = /^(?:127\.0\.0\.1|localhost):\d+$/.test(emulator || "");
const classId = "grade-7-science";
const classTag = `teacher_${classId}`;
const className = "Grade 7 - Science";
const assignments = [{ grade: "Grade 7", subject: "Science" }];
const title = "Planets";
const question = {
  id: "q1", type: "multiple_choice", prompt: "Closest planet to the Sun?",
  options: ["Earth", "Mercury"], correctIndex: 1, durationSec: 60, points: 1000, image: null,
};

test("Phase 1 Firestore authorization", { skip: !loopback && "Requires a loopback Firestore Emulator" }, async (t) => {
  const [host, port] = emulator.split(":");
  const env = await initializeTestEnvironment({
    projectId: "demo-wsi-game-maker",
    firestore: { host, port: Number(port), rules: await readFile(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
  t.after(() => env.cleanup());
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all(Object.entries({
      admin: { role: "admin" },
      teacher: { role: "teacher", assignments },
      otherTeacher: { role: "teacher", assignments: [] },
      studentA: { role: "student", name: "Son Yejun", internationalName: "Jam", enrolledClasses: [classTag] },
      studentB: { role: "student", name: "Mina", enrolledClasses: [classTag] },
      outsider: { role: "student", name: "Other", enrolledClasses: [], classId },
    }).map(([uid, profile]) => setDoc(doc(db, "users", uid), profile)));
  });
  const admin = env.authenticatedContext("admin").firestore();
  const teacher = env.authenticatedContext("teacher").firestore();
  const otherTeacher = env.authenticatedContext("otherTeacher").firestore();
  const studentA = env.authenticatedContext("studentA").firestore();
  const studentB = env.authenticatedContext("studentB").firestore();
  const outsider = env.authenticatedContext("outsider").firestore();
  const anonymous = env.unauthenticatedContext().firestore();
  const adminUser = { role: "admin", id: "admin" };

  const gameRef = (db) => doc(db, "games", "game");
  const contentRef = (db) => doc(gameRef(db), "content", "quiz");
  const sessionRef = (db) => doc(db, "gameSessions", "session");
  const answerRef = (db, answerId) => doc(sessionRef(db), "answers", answerId);
  const playerRef = (db, uid) => doc(sessionRef(db), "players", uid);
  const lockRef = (db) => doc(db, "activeGames", classTag);
  const expiry = Timestamp.fromMillis(Date.now() + 2 * 60 * 60 * 1000);
  const responseExpiry = Timestamp.fromMillis(expiry.toMillis() + 24 * 60 * 60 * 1000);
  const { id: questionId, correctIndex, ...publicFields } = question;
  const activeQuestion = { index: 0, ...publicFields };

  function saveGame(db, ownerId) {
    const batch = writeBatch(db);
    batch.set(gameRef(db), {
      schemaVersion: 1, gameType: "live_quiz", ownerId, title, titleNormalized: "planets", subject: "Science",
      classTags: [classTag], questionCount: 1, state: "ready", revision: 1,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    batch.set(contentRef(db), { schemaVersion: 1, revision: 1, questions: [question] });
    return batch.commit();
  }

  function launch(db, target = classTag) {
    const batch = writeBatch(db);
    batch.set(sessionRef(db), {
      schemaVersion: 1, gameType: "live_quiz", gameId: "game", sourceRevision: 1,
      hostId: "teacher", classId, classTag: target, className, title,
      settings: { showQuestionsOnStudentScreens: true, shuffleOptions: false, soundEnabled: false },
      status: "active", phase: "lobby", version: 1, questionCount: 1, qIndex: -1, activeQuestion: null,
      questionStartedAt: null, acceptingAnswers: false, closedAt: null, eligiblePlayerIds: [], standings: [],
      result: null, accuracy: [], scoredThrough: -1, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      finishedAt: null, expiresAt: expiry,
    });
    batch.set(doc(sessionRef(db), "private", "quiz"), {
      questions: [question], sourceRevision: 1, createdAt: serverTimestamp(), expiresAt: responseExpiry,
    });
    batch.set(doc(db, "activeGames", target), {
      sessionId: "session", hostId: "teacher", classTag: target, className, title,
      createdAt: serverTimestamp(), expiresAt: expiry,
    });
    return batch.commit();
  }

  function join(db, studentId, displayName) {
    return setDoc(playerRef(db, studentId), {
      studentId, displayName, avatarUrl: null, state: "joined",
      joinedAt: serverTimestamp(), expiresAt: responseExpiry,
    });
  }

  function answer(db, studentId, selectedIndex = 1) {
    return setDoc(answerRef(db, `0_${studentId}`), {
      studentId, qIndex: 0, selectedIndex, submittedAt: serverTimestamp(), expiresAt: responseExpiry,
    });
  }

  await t.test("profile editor, student avatar upload and teacher preferences", async () => {
    for (const [db, uid] of [[admin, "admin"], [teacher, "teacher"], [studentB, "studentB"]]) {
      const ref = doc(db, "users", uid);
      const photo = "https://example.test/photo.jpg";
      await assertSucceeds(updateDoc(ref, {
        name: "Mina", photoURL: photo, avatar: photo, updatedAt: new Date().toISOString(),
      }));
      for (const field of ["role", "id", "assignments", "enrolledClasses", "enrolledTeachers",
        "classId", "teacherId", "studentCode", "defaultPin", "email", "access"]) {
        await assertFails(updateDoc(ref, { name: "Changed", [field]: "forbidden" }));
      }
      await assertFails(updateDoc(ref, { role: deleteField() }));
      await assertFails(deleteDoc(ref));
      await assertSucceeds(updateDoc(ref, { avatar: "", photoURL: "" }));
    }
    const photo = "data:image/jpeg;base64,AAAA";
    await assertSucceeds(updateDoc(doc(studentB, "users", "studentB"), {
      avatar: photo, photoURL: photo, updatedAt: new Date().toISOString(),
    }));
    await assertSucceeds(updateDoc(doc(studentB, "users", "studentB"), { avatar: "", photoURL: "" }));
    const prefs = { classroomTabOrder: ["attendance", "tasks"], diaryCommentTemplates: { diary: {} },
      vocabCommentTemplates: { A: ["Good work"] } };
    await assertSucceeds(updateDoc(doc(teacher, "users", "teacher"), prefs));
    await assertFails(updateDoc(doc(studentB, "users", "studentB"), prefs));
    await assertFails(updateDoc(doc(teacher, "users", "teacher"), { name: 42 }));
    await assertFails(updateDoc(doc(anonymous, "users", "studentA"), { name: "Changed" }));
    await assertFails(setDoc(doc(env.authenticatedContext("new").firestore(), "users", "new"), { role: "teacher" }));
  });

  await t.test("admin account management and teacher classroom enrollment", async () => {
    const ref = doc(admin, "users", "managed");
    const roster = doc(teacher, "users", "managed");
    await assertSucceeds(setDoc(ref, { role: "student", enrolledClasses: ["otherTeacher_art"], enrolledTeachers: ["otherTeacher"] }));
    await assertSucceeds(updateDoc(ref, { grade: "Grade 7" }));
    await assertSucceeds(updateDoc(roster, { enrolledClasses: arrayUnion(classTag), enrolledTeachers: arrayUnion("teacher") }));
    await assertFails(updateDoc(roster, { enrolledClasses: arrayRemove("otherTeacher_art") }));
    await assertFails(updateDoc(roster, { enrolledClasses: arrayUnion("otherTeacher_english") }));
    await assertFails(updateDoc(roster, { role: "admin" }));
    await assertFails(updateDoc(doc(teacher, "users", "otherTeacher"), { assignments: [] }));
    await assertSucceeds(updateDoc(roster, { enrolledClasses: arrayRemove(classTag), enrolledTeachers: arrayRemove("teacher"),
      teacherId: "unassigned", classId: "unassigned" }));
    await assertSucceeds(updateDoc(ref, { enrolledClasses: arrayUnion(classTag, "teacher_grade-7-art"),
      enrolledTeachers: arrayUnion("teacher") }));
    await assertSucceeds(updateDoc(roster, { enrolledClasses: arrayRemove(classTag, "teacher_grade-7-art"),
      enrolledTeachers: arrayRemove("teacher") }));
    assert.deepEqual((await getDoc(ref)).data().enrolledClasses, ["otherTeacher_art"]);
    await assertSucceeds(deleteDoc(ref));
  });

  await t.test("only administrators reconcile, with collision detection and idempotent updates", async () => {
    const owned = db => getDocs(query(collection(db, "gameClassAccess"), where("teacherId", "==", "teacher")));
    const selected = () => getDocs(query(collection(teacher, "gameClassAccess"),
      where("teacherId", "==", "teacher"), where("classTag", "==", classTag)));
    assert.equal((await selected()).size, 0);
    assert.equal((await owned(teacher)).size, 0);
    await assertFails(owned(otherTeacher));
    await assertFails(setDoc(doc(teacher, "gameClassAccess", classTag), {
      teacherId: "teacher", classId, classTag, className, enabled: true, updatedAt: serverTimestamp(),
    }));
    await assert.rejects(() => reconcileGameClassAccess(teacher, { id: "teacher", role: "teacher" }, "teacher"), /Administrator/);
    assert.deepEqual(await reconcileGameClassAccess(admin, adminUser, "teacher", [...assignments, ...assignments]),
      { changed: 1, ambiguous: 1 });
    await reconcileGameClassAccess(admin, adminUser, "teacher", assignments);
    assert.equal((await owned(teacher)).docs.find(d => d.id === classTag).data().enabled, true);
    assert.equal((await selected()).size, 1);
    assert.deepEqual(await reconcileGameClassAccess(admin, adminUser, "teacher"), { changed: 0, ambiguous: 0 });
    await assert.rejects(reconcileAllTeachers(teacher, { role: "teacher", id: "teacher" }), /Administrator/);
    const all = await reconcileAllTeachers(admin, adminUser);
    assert.ok(all.total >= 2);
    assert.equal(all.completed, all.total);
    assert.deepEqual(all.failed, []);
    assert.equal((await reconcileAllTeachers(admin, adminUser)).changed, 0);
    await assertFails(updateDoc(doc(studentA, "users", "studentA"), { role: "admin" }));
  });

  await t.test("automatic faculty sync backfills, skips unchanged records and revokes stale classes", async () => {
    const ref = doc(admin, "users", "otherTeacher");
    const access = doc(admin, "gameClassAccess", "otherTeacher_" + classId);
    await updateDoc(ref, { assignments });
    assert.equal((await reconcileAllTeachers(admin, adminUser)).changed, 1);
    const first = (await getDoc(access)).data();
    assert.equal(first.enabled, true);
    assert.equal((await reconcileAllTeachers(admin, adminUser)).changed, 0);
    assert.deepEqual((await getDoc(access)).data().updatedAt, first.updatedAt);
    await updateDoc(ref, { assignments: [] });
    assert.equal((await reconcileAllTeachers(admin, adminUser)).changed, 1);
    assert.equal((await getDoc(access)).data().enabled, false);
  });

  await t.test("library reads and atomic revisions are restricted to their teacher owner", async () => {
    await assertFails(saveGame(otherTeacher, "teacher"));
    await assertSucceeds(saveGame(teacher, "teacher"));
    await assertSucceeds(getDocs(query(collection(teacher, "games"), where("ownerId", "==", "teacher"))));
    await assertFails(getDocs(collection(teacher, "games")));
    await assertFails(getDoc(gameRef(otherTeacher)));
    await assertFails(getDoc(contentRef(studentA)));
    await assertFails(getDoc(contentRef(anonymous)));
    await assertFails(updateDoc(gameRef(teacher), { ownerId: "otherTeacher" }));
    await assertFails(updateDoc(contentRef(teacher), { revision: 2 }));
  });

  await t.test("library pagination, combined filters and atomic duplicate/delete", async () => {
    const filters = { search: "", subject: "", classTag: "" };
    const [game] = (await fetchGames(teacher, "teacher", filters)).games;
    await assertFails(fetchGames(studentA, "studentA", filters));
    assert.equal((await fetchGames(otherTeacher, "otherTeacher", filters)).games.length, 0);
    await changeLibraryGame(teacher, "teacher", game, "duplicate");
    const copies = await fetchGames(teacher, "teacher", { search: "  COPY   of ", subject: "Science", classTag });
    assert.equal(copies.games.length, 1);
    const copy = copies.games[0];
    const copyContent = doc(teacher, "games", copy.id, "content", "quiz");
    assert.deepEqual((await getDoc(copyContent)).data().questions, [question]);
    await changeLibraryGame(teacher, "teacher", copy, "delete");
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      assert.equal((await getDoc(doc(db, copyContent.path))).exists(), false);
      assert.equal((await getDoc(doc(db, "games", copy.id))).exists(), false);
      const batch = writeBatch(db);
      const metadata = (await getDoc(gameRef(db))).data();
      for (let i = 0; i < 20; i++) batch.set(doc(db, "games", "seed" + i), metadata);
      await batch.commit();
    });
    const first = await fetchGames(teacher, "teacher", filters);
    const second = await fetchGames(teacher, "teacher", filters, first.next);
    assert.equal(first.games.length, 20);
    assert.equal(second.next, null);
    assert.equal(new Set([...first.games, ...second.games].map((g) => g.id)).size, 21);
  });

  await t.test("builder saves drafts and ready revisions atomically and detects stale tabs", async () => {
    const draft = { title: "", subject: "Science", classTags: [classTag], questions: [{ ...question, correctIndex: null }] };
    const { id } = await saveQuiz(teacher, "teacher", null, 0, draft, "draft");
    const first = await loadQuiz(teacher, "teacher", id);
    assert.deepEqual(first.quiz, draft);
    await assert.rejects(saveQuiz(teacher, "teacher", id, 1, draft, "ready"), /title/);
    const ready = { ...draft, title: "Solar system", questions: [question, {
      ...question, id: "q2", type: "true_false", prompt: "Earth is a planet.", options: ["True", "False"], correctIndex: 0,
      image: { url: "https://example.test/earth.jpg", key: "task-media/earth.jpg", alt: "Earth" },
    }] };
    await saveQuiz(teacher, "teacher", id, 1, ready, "ready");
    await assert.rejects(saveQuiz(teacher, "teacher", id, 1, draft, "draft"), /Another tab/);
    assert.deepEqual(await loadQuiz(teacher, "teacher", id), { quiz: ready, state: "ready", revision: 2 });
    await assertFails(loadQuiz(studentA, "studentA", id));
    await assertFails(loadQuiz(studentB, "studentB", id));
    await assertFails(loadQuiz(otherTeacher, "otherTeacher", id));
  });

  await t.test("host runs a private, resumable quiz through podium and releases the class", async () => {
    const multi = { ...question, id: "multi", type: "multi_select", richText: true,
      options: ["<p>Earth</p>", "", "<p>Sun</p>"], correctIndices: [0, 1], correctIndex: null,
      optionImages: [null, { url: "https://example.test/mars", alt: "Mars", key: "task-media/mars" }, null] };
    const photo = multi.optionImages[1];
    const pictures = { ...question, options: ["", "", "", ""], optionImages: Array(4).fill(photo) };
    const quiz = { title, subject: "Science", classTags: [classTag], questions: [multi, pictures] };
    const game = await saveQuiz(teacher, "teacher", null, 0, quiz, "ready");
    const start = () => launchGame(teacher, "teacher", game.id, classTag,
      { ...DEFAULT_GAME_SETTINGS, showQuestionsOnStudentScreens: false });
    const id = await start();
    const active = await getDocs(query(collection(teacher, "activeGames"), where("hostId", "==", "teacher")));
    assert.equal(active.docs[0].data().sessionId, id);
    await assert.rejects(start(), /already/);
    const ref = doc(teacher, "gameSessions", id);
    const read = async () => ({ id, ...(await getDoc(ref)).data() });
    const act = async (action, uid) => hostAction(teacher, "teacher", await read(), action, uid);
    assert.ok(Number.isFinite(await clockOffset(ref, "teacher")));
    await act("sound");
    await assert.rejects(act("next"), /Wait for/);
    const expiresAt = Timestamp.fromMillis((await read()).expiresAt.toMillis() + 86400000);
    const studentRef = doc(studentB, "gameSessions", id);
    await setDoc(doc(studentRef, "players", "studentB"), {
      studentId: "studentB", displayName: "Mina", avatarUrl: null, state: "joined", joinedAt: serverTimestamp(), expiresAt,
    });
    const joined = enrolledPlayers([{studentId:"studentB"},{studentId:"removed"}], [
      ...(await getDocs(collection(ref,"players"))).docs.map(d=>d.data()),
      {studentId:"removed",state:"removed"},{studentId:"notEnrolled",state:"joined"}
    ]);
    assert.deepEqual(joined.map(p=>p.studentId),["studentB"]);
    await hostAction(teacher,"teacher",await read(),"next",undefined,{
      id,classTag,joined,questions:(await getDoc(doc(ref,"private","quiz"))).data().questions
    });
    const live = (await getDoc(studentRef)).data().activeQuestion;
    assert.equal(live.prompt, null);
    assert.equal(live.optionImages[1].alt, "Mars");
    assert.ok(!("correctIndices" in live) && !("correctIndex" in live));
    const submit = selectedIndices => setDoc(doc(studentRef, "answers", "0_studentB"),
      { studentId: "studentB", qIndex: 0, submittedAt: serverTimestamp(), expiresAt, selectedIndices });
    await assertFails(submit([1, 1]));
    await assertFails(submit([1, 3]));
    await assertSucceeds(submit([1, 0]));
    await act("close");
    const closed = await read();
    await act("score");
    await assert.rejects(hostAction(teacher, "teacher", closed, "score"), /changed/);
    assert.equal((await read()).result.correctCount, 1);
    await act("leaders");
    await act("next");
    await act("close");
    await act("score");
    await act("leaders");
    await act("finish");
    assert.equal((await read()).status, "finished");
    assert.equal((await read()).standings[0].streak, 0);
    assert.equal((await getDoc(lockRef(teacher))).exists(), false);
    const second = await start();
    const secondRef = doc(studentB, "gameSessions", second);
    const secondExpiry = (await getDoc(doc(teacher, "gameSessions", second))).data().expiresAt;
    await setDoc(doc(secondRef, "players", "studentB"), {
      studentId: "studentB", displayName: "Mina", avatarUrl: null, state: "joined", joinedAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(secondExpiry.toMillis() + 86400000),
    });
    await hostAction(teacher, "teacher", { id: second, version: 1 }, "remove", "studentB");
    assert.equal((await getDoc(doc(secondRef, "players", "studentB"))).data().state, "removed");
    await hostAction(teacher, "teacher", { id: second, version: 1 }, "abandon");
  });

  await t.test("student discovery, rejoin, single-tap races and late multi-select rounds", async () => {
    const multi = { ...question, id: "two", type: "multi_select", correctIndex: null, correctIndices: [0, 1] };
    const game = await saveQuiz(teacher, "teacher", null, 0,
      { title: "Late join planets", subject: "Science", classTags: [classTag], questions: [question, multi, { ...question, id: "third" }] }, "ready");
    const id = await launchGame(teacher, "teacher", game.id, classTag, DEFAULT_GAME_SETTINGS);
    const games = await new Promise((resolve, reject) => {
      const stop = watchClassGames(studentA, [classTag], rows => {
        if (rows.length) { stop(); resolve(rows); }
      }, reject);
      t.after(stop);
    });
    assert.equal(games[0].sessionId, id);
    const ref = db => doc(db, "gameSessions", id);
    const read = async db => ({ id, ...(await getDoc(ref(db))).data() });
    const act = async action => hostAction(teacher, "teacher", await read(teacher), action);
    const me = await joinSession(studentA, id, "studentA");
    assert.equal(me.displayName, "Jam (Son Yejun)");
    assert.equal((await joinSession(studentA, id, "studentA")).state, "joined");
    await assertFails(joinSession(outsider, id, "outsider"));
    await assertSucceeds(clockOffset(ref(studentA), "studentA"));
    const lobby = query(collection(ref(studentA), "players"), where("state", "==", "joined"));
    assert.equal((await getDocs(lobby)).size, 1);
    await act("next");
    await assertFails(getDocs(lobby));
    await joinSession(studentB, id, "studentB");
    const first = await read(studentA);
    assert.throws(() => submitAnswer(studentB, id, "studentB", first, [1]), /unavailable/);
    const attempts = await Promise.all([0, 1].map(i => submitAnswer(studentA, id, "studentA", first, [i])));
    assert.deepEqual(attempts[0], attempts[1]);
    const saved = (await getDoc(doc(ref(studentA), "answers", "0_studentA"))).data();
    assert.deepEqual(selections(saved), attempts[0]);
    await act("close");
    await act("score");
    await act("leaders");
    await act("next");
    const second = await read(studentB);
    await submitAnswer(studentA, id, "studentA", second, [0]);
    assert.deepEqual(await submitAnswer(studentB, id, "studentB", second, [1, 0]), [1, 0]);
    await act("close");
    await act("score");
    assert.deepEqual((await read(studentB)).result.correctIds, ["studentB"]);
    await act("leaders");
    await act("next");
    const third = await read(studentA);
    await act("close");
    await assertFails(submitAnswer(studentA, id, "studentA", third, [1]));
    await act("score");
    await act("leaders");
    await act("finish");
    assert.equal((await joinSession(studentB, id, "studentB")).state, "joined");
    assert.equal((await read(studentA)).phase, "finished");
    assert.ok((await reportPage(teacher, "teacher")).rows.some(row => row.id === id));
    await assertFails(reportPage(studentA, "teacher"));
    await assertFails(loadReport(otherTeacher, "otherTeacher", id));
    const report = await loadReport(teacher, "teacher", id);
    assert.equal(report.students.find(r => r.studentId === "studentB").percent, 50);
    assert.equal(report.rounds[1].wrong, 1);
    assert.equal(report.rounds[1].options[0].votes, 2);
    const filters = { search: "Late join planets", subject: "Science", classTag };
    const before = await fetchGames(teacher, "teacher", filters);
    const source = before.games.find(row => row.id === game.id);
    assert.ok(source);
    await changeLibraryGame(teacher, "teacher", source, "delete");
    assert.ok((await reportPage(teacher, "teacher")).rows.some(row => row.id === id));
    assert.equal((await loadReport(teacher, "teacher", id)).questions.length, 3);
    assert.ok(!(await fetchGames(teacher, "teacher", filters)).games.some(row => row.id === game.id));
    const libraryIds = async () => (await fetchGames(teacher, "teacher", {})).games.map(row => row.id);
    const ids = await libraryIds();
    const review = reviewMistakes(report);
    assert.ok(review.some(round => round.index === 1 && round.options.every(o => o.correct)));
    assert.deepEqual(reviewMistakes(report), review);
    assert.deepEqual(await libraryIds(), ids);
    await assertSucceeds(getDoc(doc(ref(studentA), "players", "studentB")));
  });

  await t.test("early finish scores once, shows both podiums and saves only played rounds", async () => {
    const game = await saveQuiz(teacher, "teacher", null, 0, {
      title, subject: "Science", classTags: [classTag], questions: [question, { ...question, id: "unused",options:["","","",""], image:{url:"https://example.test/img",key:"task-media/img",alt:"test"},optionImages:Array(4).fill({url:"https://example.test/img",key:"task-media/img",alt:"test"}) }],
    }, "ready");
    for (const mode of ["speed_race","team_battle"]) {
      const id = await launchGame(teacher,"teacher",game.id,classTag,DEFAULT_GAME_SETTINGS,mode,2,"island",[2,3]);
      const read = async () => ({id,...(await getDoc(doc(teacher,"gameSessions",id))).data()});
      const act = async (action,data)=>hostAction(teacher,"teacher",await read(),action,data);
      await joinSession(studentA,id,"studentA");
      if(mode==="team_battle"){
        assert.deepEqual((await read()).modeSettings.kingdoms,[2,3]);
        await assert.rejects(act("next"),/Each team/);
        await joinSession(studentB,id,"studentB");
        await act("teams",{studentA:1,studentB:0});
        const patch={version:(await read()).version+1,updatedAt:serverTimestamp()};
        await assertFails(updateDoc(doc(studentA,"gameSessions",id),{...patch,teamState:{studentA:0,studentB:1}}));
        await assertFails(updateDoc(doc(teacher,"gameSessions",id),{...patch,teamState:{studentA:4,studentB:1}}));
        await assertFails(updateDoc(doc(teacher,"gameSessions",id),{...patch,mode:"speed_race"}));
      }
      if(mode==="speed_race"){
        const ref=doc(studentA,"gameSessions",id,"players","studentA");
        await assertFails(updateDoc(ref,{vehicleId:8,paintId:1}));
        await assertFails(updateDoc(ref,{vehicleId:1,paintId:1,displayName:"Other"}));
        await assertFails(updateDoc(doc(studentB,"gameSessions",id,"players","studentA"),{vehicleId:1,paintId:2}));
        await updateDoc(ref,{vehicleId:7,paintId:2});
        await act("countdown");
        await assertFails(updateDoc(ref,{paintId:4}));
        await assertFails(act("next"));
        await new Promise(resolve=>setTimeout(resolve,3100));
      }else await assertFails(updateDoc(doc(studentA,"gameSessions",id,"players","studentA"),{vehicleId:1,paintId:1}));
      await act("next");
      await submitAnswer(studentA,id,"studentA",await read(),[1]);
      if(mode==="team_battle"){
        await assertFails(updateDoc(doc(teacher,"gameSessions",id),{version:(await read()).version+1,updatedAt:serverTimestamp(),teamState:{studentA:0,studentB:1}}));
        await act("close");
        await act("score");
        await act("leaders");
        await act("next");
      }
      await act("endEarly");
      const done = await read();
      assert.equal(done.mode,mode);
      if(mode==="speed_race") assert.ok(done.standings[0].distance>0);
      else {assert.ok(done.accuracy[0].teamPoints[1]>0); assert.deepEqual(done.accuracy[0].teamBuild,[0,1]);}
    }
    for (const phase of ["question", "reveal", "leaderboard"]) {
      const id = await launchGame(teacher, "teacher", game.id, classTag, DEFAULT_GAME_SETTINGS);
      const read = async db => ({ id, ...(await getDoc(doc(db, "gameSessions", id))).data() });
      const act = async action => hostAction(teacher, "teacher", await read(teacher), action);
      await joinSession(studentA, id, "studentA");
      await act("next");
      const open = await read(studentA);
      if (phase !== "leaderboard") await submitAnswer(studentA, id, "studentA", open, [1]);
      if (phase !== "question") {
        await act("close");
        await act("score");
        if (phase === "leaderboard") await act("leaders");
      }
      await act("endEarly");
      await hostAction(teacher, "teacher", open, "endEarly");
      assert.equal((await read(studentA)).phase, "finished");
      assert.equal((await read(teacher)).status, "finished");
      assert.equal((await getDoc(lockRef(teacher))).exists(), false);
      const report = await loadReport(teacher, "teacher", id);
      assert.equal(report.rounds.length, 1);
      assert.equal(report.students[0].attempts, 1);
      assert.equal(report.students[0].correctCount, phase === "leaderboard" ? 0 : 1);
    }
  });

  await t.test("returning to the library sees a deletion from another browser", async () => {
    const filters = { search: "Cache regression", subject: "", classTag: "" };
    const saved = await saveQuiz(teacher, "teacher", null, 0, {
      title: filters.search, subject: "Science", classTags: [classTag], questions: [question],
    }, "ready");
    assert.equal((await fetchGames(teacher, "teacher", filters)).games.length, 1);
    const otherTab = env.authenticatedContext("teacher").firestore();
    const ref = doc(otherTab, "games", saved.id);
    const batch = writeBatch(otherTab);
    batch.delete(doc(ref, "content", "quiz"));
    batch.delete(ref);
    await batch.commit();
    await reportPage(teacher, "teacher");
    assert.equal((await fetchGames(teacher, "teacher", filters)).games.length, 0);
  });

  await t.test("launch and discovery are scoped to the canonical class", async () => {
    await assertFails(launch(teacher, "teacher_grade-7-other"));
    await assertSucceeds(launch(teacher));
    await assertFails(launch(teacher));
    const discovery = (db, tags) => getDocs(query(collection(db, "activeGames"), where(documentId(), "in", tags)));
    assert.equal((await assertSucceeds(discovery(studentA, [classTag]))).size, 1);
    await assertFails(discovery(studentA, [classTag, "teacher_grade-7-other"]));
    await assertFails(discovery(outsider, [classTag]));
    await assertFails(getDoc(lockRef(anonymous)));
    await assertSucceeds(getDoc(doc(sessionRef(teacher), "private", "quiz")));
    await assertFails(getDoc(doc(sessionRef(studentA), "private", "quiz")));
    await assertFails(getDoc(sessionRef(outsider)));
  });

  await t.test("two students join with their own profile and the host cannot publish keys early", async () => {
    await assertFails(join(studentA, "studentB", "Mina"));
    await assertFails(join(studentA, "studentA", "A different name"));
    await assertFails(join(outsider, "outsider", "Other"));
    await assertSucceeds(join(studentA, "studentA", "Jam (Son Yejun)"));
    await assertSucceeds(join(studentB, "studentB", "Mina"));
    await assertFails(updateDoc(sessionRef(teacher), { phase: "leaderboard", version: 2, updatedAt: serverTimestamp() }));
    const opening = {
      phase: "question", qIndex: 0, acceptingAnswers: true, questionStartedAt: serverTimestamp(),
      eligiblePlayerIds: ["studentA", "studentB"], version: 2, updatedAt: serverTimestamp(),
    };
    await assertFails(updateDoc(sessionRef(teacher), { ...opening, activeQuestion: { ...activeQuestion, correctIndex } }));
    await assertSucceeds(updateDoc(sessionRef(teacher), { ...opening, activeQuestion }));
    const view = await assertSucceeds(getDoc(sessionRef(studentA)));
    assert.equal(Object.hasOwn(view.data().activeQuestion, "correctIndex"), false, questionId);
  });

  await t.test("one server-timed answer per player, with removed and expired submissions rejected", async () => {
    await assertFails(answer(studentA, "studentA", 2));
    await assertSucceeds(answer(studentA, "studentA"));
    await assertFails(answer(studentA, "studentA", 0));
    await assertFails(getDoc(answerRef(studentB, "0_studentA")));
    await assertSucceeds(getDoc(answerRef(studentA, "0_studentA")));
    await assertFails(getDocs(collection(sessionRef(studentA), "answers")));
    await assertSucceeds(getDocs(query(collection(sessionRef(teacher), "answers"), where("qIndex", "==", 0))));
    const opened = (await getDoc(sessionRef(teacher))).data().questionStartedAt;
    await env.withSecurityRulesDisabled((context) => updateDoc(sessionRef(context.firestore()), {
      questionStartedAt: Timestamp.fromMillis(Date.now() - 70_000),
    }));
    await assertFails(answer(studentB, "studentB"));
    await env.withSecurityRulesDisabled((context) => updateDoc(sessionRef(context.firestore()), {
      questionStartedAt: opened,
    }));
    await assertSucceeds(updateDoc(playerRef(teacher, "studentB"), { state: "removed" }));
    await assertFails(answer(studentB, "studentB"));
    await assertFails(join(studentB, "studentB", "Mina"));
  });

  await t.test("revoking an assignment atomically disables access and removes its live game", async () => {
    await reconcileGameClassAccess(admin, adminUser, "teacher", []);
    assert.equal((await getDoc(doc(admin, "gameClassAccess", classTag))).data().enabled, false);
    assert.equal((await getDoc(sessionRef(admin))).data().status, "abandoned");
    assert.equal((await getDoc(lockRef(admin))).exists(), false);
    await assertFails(getDoc(sessionRef(studentA)));
    assert.deepEqual((await getDoc(doc(admin, "users", "teacher"))).data().assignments, []);
  });

  await t.test("teacher batch-creates archived finished reports without live locks and rejects invalid writes", async () => {
    const pastCreated = Timestamp.fromMillis(Date.now() - 2 * 60 * 60 * 1000);
    const pastFinished = Timestamp.fromMillis(Date.now() - 60 * 60 * 1000);
    const reportExpiry = Timestamp.fromMillis(Date.now() + 29 * 24 * 60 * 60 * 1000);
    const reportPrivateExpiry = Timestamp.fromMillis(reportExpiry.toMillis() + 24 * 60 * 60 * 1000);

    const buildSession = (overrides = {}) => ({
      schemaVersion: 1,
      gameType: "live_quiz",
      gameId: "deleted-source-quiz",
      sourceRevision: 9,
      hostId: "teacher",
      classId,
      classTag,
      className,
      title,
      settings: { showQuestionsOnStudentScreens: true, shuffleOptions: false, soundEnabled: true },
      status: "finished",
      phase: "finished",
      version: 5,
      questionCount: 1,
      qIndex: 0,
      activeQuestion,
      questionStartedAt: pastCreated,
      acceptingAnswers: false,
      closedAt: pastFinished,
      eligiblePlayerIds: ["studentA", "studentB"],
      standings: [
        { studentId: "studentA", rank: 1, score: 1000, streak: 1, attempts: 1, correctCount: 1, responses: 1, answeredMs: 1200, lastPoints: 1000 },
        { studentId: "studentB", rank: 2, score: 0, streak: 0, attempts: 1, correctCount: 0, responses: 1, answeredMs: 2500, lastPoints: 0 },
      ],
      result: {
        index: 0,
        correctIndex: 1,
        distribution: [1, 1],
        answeredIds: ["studentA", "studentB"],
        correctIds: ["studentA"],
        answeredCount: 2,
        correctCount: 1,
        eligibleCount: 2,
      },
      accuracy: [{ index: 0, answeredCount: 2, correctCount: 1, eligibleCount: 2, teamPoints: [0, 1000], teamBuild: [0, 1] }],
      scoredThrough: 0,
      createdAt: pastCreated,
      updatedAt: serverTimestamp(),
      finishedAt: pastFinished,
      expiresAt: reportExpiry,
      mode: "team_battle",
      modeSettings: { max: 1000, count: 2, kingdoms: [2, 3] },
      teamState: { studentA: 1, studentB: 0 },
      ...overrides,
    });

    const archivedPlayers = [
      { studentId: "studentA", displayName: "Jam (Son Yejun)", avatarUrl: null },
      { studentId: "studentB", displayName: "Mina", avatarUrl: null },
    ];

    const buildPrivateQuiz = (overrides = {}) => ({
      questions: [question],
      players: archivedPlayers,
      sourceRevision: 9,
      createdAt: serverTimestamp(),
      expiresAt: reportPrivateExpiry,
      ...overrides,
    });

    const commitArchive = (db, id, sessionOverrides = {}, privateOverrides = {}) => {
      const batch = writeBatch(db);
      const ref = doc(db, "gameSessions", id);
      batch.set(ref, buildSession(sessionOverrides));
      batch.set(doc(ref, "private", "quiz"), buildPrivateQuiz(privateOverrides));
      return batch.commit();
    };

    // Disabled class access must reject archived report creation.
    await assertFails(commitArchive(teacher, "archived-disabled"));

    // Re-enable class access (with no activeGames lock and no games/deleted-source-quiz doc).
    await reconcileGameClassAccess(admin, adminUser, "teacher", assignments);

    // Valid team_battle archived report with historical createdAt < finishedAt <= request.time and players list.
    await assertSucceeds(commitArchive(teacher, "archived-team-battle"));
    const savedSession = (await getDoc(doc(teacher, "gameSessions", "archived-team-battle"))).data();
    assert.equal(savedSession.status, "finished");
    assert.equal(savedSession.phase, "finished");
    assert.deepEqual(savedSession.teamState, { studentA: 1, studentB: 0 });
    const savedQuiz = (await getDoc(doc(teacher, "gameSessions", "archived-team-battle", "private", "quiz"))).data();
    assert.equal(savedQuiz.players.length, 2);
    assert.equal((await getDoc(lockRef(teacher))).exists(), false);

    // Read-spike protection: students and otherTeacher cannot read archived session or private/quiz.
    await assertFails(getDoc(doc(studentA, "gameSessions", "archived-team-battle")));
    await assertFails(getDoc(doc(otherTeacher, "gameSessions", "archived-team-battle")));
    await assertFails(getDoc(doc(studentA, "gameSessions", "archived-team-battle", "private", "quiz")));
    await assertFails(getDoc(doc(otherTeacher, "gameSessions", "archived-team-battle", "private", "quiz")));
    await assertFails(updateDoc(doc(teacher, "gameSessions", "archived-team-battle"), { title: "Tampered" }));

    // Reject unauthorized creators.
    await assertFails(commitArchive(otherTeacher, "archived-other-spoof"));
    await assertFails(commitArchive(otherTeacher, "archived-other-own", {
      hostId: "otherTeacher",
      classTag: `otherTeacher_${classId}`,
    }));
    await assertFails(commitArchive(studentA, "archived-student", {
      hostId: "studentA",
      classTag: `studentA_${classId}`,
    }));

    // Reject omitting private/quiz or omitting parent gameSessions doc.
    await assertFails(setDoc(doc(teacher, "gameSessions", "archived-no-private"), buildSession()));
    await assertFails(setDoc(doc(teacher, "gameSessions", "archived-no-parent", "private", "quiz"), buildPrivateQuiz()));

    // Reject invalid timestamps and bounds.
    const future = Timestamp.fromMillis(Date.now() + 10 * 60 * 1000);
    await assertFails(commitArchive(teacher, "archived-future-finish", { finishedAt: future }));
    await assertFails(commitArchive(teacher, "archived-before-created", {
      createdAt: pastFinished,
      finishedAt: pastCreated,
    }));
    await assertFails(commitArchive(teacher, "archived-too-far-expiry", {
      expiresAt: Timestamp.fromMillis(Date.now() + 31 * 24 * 60 * 60 * 1000),
    }));

    // Reject negative qIndex, mismatched scoredThrough/accuracy, invalid teamState, and oversized players list.
    await assertFails(commitArchive(teacher, "archived-neg-qindex", {
      qIndex: -1, scoredThrough: -1, accuracy: [], activeQuestion: null, result: null,
    }));
    await assertFails(commitArchive(teacher, "archived-bad-scored", { scoredThrough: -1 }));
    await assertFails(commitArchive(teacher, "archived-bad-teams", { teamState: { studentA: 4 } }));
    await assertFails(commitArchive(teacher, "archived-too-many-players", {}, {
      players: Array.from({ length: 51 }, (_, i) => ({ studentId: `s${i}`, displayName: `S${i}`, avatarUrl: null })),
    }));
  });
});
