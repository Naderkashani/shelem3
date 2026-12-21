import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GameError, addOrReconnectPlayer, applyAction, applyThousandRule,
  botAction, buildDeck, checkGameEnd, createRoom, publicState, rankStrength, scoreHand,
  sortHand, startGame, startNextHand, suitOrderForHand, trickWinnerSeat,
} from "./game.js";

function room4() {
  const room = createRoom("TEST");
  for (let i = 0; i < 4; i++)
    addOrReconnectPlayer(room, { id: `player-${i}`, name: `P${i}` });
  return room;
}
const bySeat = (room, seat) => room.players.find((p) => p.seat === seat);

test("rank order in three modes", () => {
  assert.ok(rankStrength("A", "normal") > rankStrength("K", "normal"));
  assert.ok(rankStrength("2", "nares") > rankStrength("3", "nares"));
  assert.ok(rankStrength("K", "nares") > rankStrength("A", "nares"));
  assert.ok(rankStrength("A", "as-nares") > rankStrength("2", "as-nares"));
  assert.ok(rankStrength("2", "as-nares") > rankStrength("K", "as-nares"));
});

test("trick winner: trump cuts, nares has no trump", () => {
  const trick = [
    { seat: 0, card: { id: "hearts-A", suit: "hearts", rank: "A" } },
    { seat: 1, card: { id: "spades-2", suit: "spades", rank: "2" } },
    { seat: 2, card: { id: "hearts-K", suit: "hearts", rank: "K" } },
    { seat: 3, card: { id: "hearts-3", suit: "hearts", rank: "3" } },
  ];
  assert.equal(trickWinnerSeat(trick, "normal", "spades"), 1);
  assert.equal(trickWinnerSeat(trick, "nares", null), 3); // 3 beats K and A in nares
  assert.equal(trickWinnerSeat(trick, "as-nares", null), 0); // A highest
});

test("scoring per Nader rules", () => {
  assert.deepEqual(scoreHand({ amount: 120, kind: "normal" }, 135, 30),
    { hakem: 120, opp: 30, label: "موفق" });
  assert.equal(scoreHand({ amount: 120, kind: "normal" }, 165, 0).hakem, 240);
  assert.equal(scoreHand({ amount: 120, kind: "normal" }, 100, 65).hakem, -120);
  assert.equal(scoreHand({ amount: 120, kind: "normal" }, 80, 85).hakem, -240);
  assert.equal(scoreHand({ amount: 165, kind: "shalam" }, 165, 0).hakem, 330);
  assert.equal(scoreHand({ amount: 165, kind: "shalam" }, 140, 25).hakem, -165);
  assert.equal(scoreHand({ amount: 165, kind: "shalam" }, 80, 85).hakem, -330);
  assert.equal(scoreHand({ amount: 170, kind: "sarshalam" }, 165, 0).hakem, 660);
  assert.equal(scoreHand({ amount: 170, kind: "sarshalam" }, 100, 65).hakem, -660);
});

test("thousand rule and game end", () => {
  assert.deepEqual(applyThousandRule([1050, 200], 1, [50, 120]), [0, 120]);
  assert.deepEqual(applyThousandRule([1050, 200], 0, [-120, 30]), [-120, 30]);
  assert.deepEqual(applyThousandRule([1000, 1000], 0, [120, 30]), [120, 0]);
  assert.equal(checkGameEnd([1165, 0]), 0);
  assert.equal(checkGameEnd([200, -965]), 0);
  assert.equal(checkGameEnd([500, 400]), null);
});

test("hand order: spades, hearts, clubs, diamonds; ace to 2 in each suit", () => {
  const sorted = sortHand(buildDeck().reverse());
  assert.deepEqual([...new Set(sorted.map((c) => c.suit))],
    ["spades", "hearts", "clubs", "diamonds"]);
  assert.equal(sorted[0].id, "spades-A"); // راست‌ترین ورق روی صفحه
  assert.equal(sorted[13].id, "hearts-A");
  assert.equal(sorted[27].id, "clubs-K");
  assert.equal(sorted.at(-1).id, "diamonds-2"); // چپ‌ترین ورق روی صفحه
});

test("suit order alternates red/black even when a suit is missing", () => {
  const hand = (...suits) => suits.flatMap((suit) =>
    ["A", "7", "2"].map((rank) => ({ id: `${suit}-${rank}`, suit, rank })));
  // هر چهار خال: پیک، دل، خاج، خشت
  assert.deepEqual(suitOrderForHand(hand("diamonds", "clubs", "hearts", "spades")),
    ["spades", "hearts", "clubs", "diamonds"]);
  // دل نیست: پیک و خاج (مشکی) کنار هم نمی‌افتند
  assert.deepEqual(suitOrderForHand(hand("spades", "clubs", "diamonds")),
    ["spades", "diamonds", "clubs"]);
  // خاج نیست: دل و خشت (قرمز) کنار هم نمی‌افتند
  assert.deepEqual(suitOrderForHand(hand("spades", "hearts", "diamonds")),
    ["hearts", "spades", "diamonds"]);
  // پیک نیست / خشت نیست
  assert.deepEqual(suitOrderForHand(hand("hearts", "clubs", "diamonds")),
    ["hearts", "clubs", "diamonds"]);
  assert.deepEqual(suitOrderForHand(hand("spades", "hearts", "clubs")),
    ["spades", "hearts", "clubs"]);
  // فقط خال‌های هم‌رنگ: چاره‌ای نیست
  assert.deepEqual(suitOrderForHand(hand("clubs", "spades")), ["spades", "clubs"]);
  assert.deepEqual(suitOrderForHand(hand("diamonds", "hearts")), ["hearts", "diamonds"]);
  // داخل هر خال آس تا ۲، حتی با ترتیب تازه
  const sorted = sortHand(hand("spades", "clubs", "diamonds").reverse());
  assert.deepEqual(sorted.map((c) => c.id), [
    "spades-A", "spades-7", "spades-2",
    "diamonds-A", "diamonds-7", "diamonds-2",
    "clubs-A", "clubs-7", "clubs-2",
  ]);
});

test("host picks partner in lobby to set the teams", () => {
  const room = room4(); // P0 host seat0, P1 seat1, P2 seat2, P3 seat3
  const host = bySeat(room, 0);
  // P1 را یار می‌کند: روبه‌روی سازنده (صندلی ۲) می‌نشیند، P2 جای او می‌رود
  applyAction(room, host.id, { type: "setPartner", seat: 1 });
  assert.equal(bySeat(room, 2).id, "player-1");
  assert.equal(bySeat(room, 1).id, "player-2");
  assert.equal(bySeat(room, 3).id, "player-3");
  // انتخاب یار فعلی کاری نمی‌کند؛ غیرسازنده نمی‌تواند
  applyAction(room, host.id, { type: "setPartner", seat: 2 });
  assert.equal(bySeat(room, 2).id, "player-1");
  assert.throws(() => applyAction(room, "player-1", { type: "setPartner", seat: 3 }), GameError);
  assert.throws(() => applyAction(room, host.id, { type: "setPartner", seat: 0 }), GameError);
  // بعد از شروع بازی تیم‌ها عوض نمی‌شوند
  startGame(room, () => 0.42);
  assert.throws(() => applyAction(room, host.id, { type: "setPartner", seat: 1 }), GameError);
});

function roomAtHandEnd() {
  const room = room4();
  room.phase = "handEnd";
  room.status = "playing";
  room.handNumber = 2;
  room.dealerSeat = 1;
  room.scores = [200, 90];
  room.history = [
    { handNumber: 1, label: "موفق", delta: [120, 40], scores: [120, 40] },
    { handNumber: 2, label: "موفق", delta: [80, 50], scores: [200, 90] },
  ];
  room.lastResult = { handNumber: 2, delta: [80, 50], scores: [200, 90] };
  return room;
}

test("score correction edits the last row in place, no extra row", () => {
  const room = roomAtHandEnd();
  applyAction(room, room.hostId, { type: "editScore", team: 0, delta: -30 });
  assert.equal(room.history.length, 2); // ردیف «اصلاح» جدا نماند
  assert.deepEqual(room.history[1].delta, [50, 50]);
  assert.deepEqual(room.history[1].scores, [170, 90]); // فقط اصلاح‌شده + دست قبلی
  assert.deepEqual(room.scores, [170, 90]);
  assert.deepEqual(room.lastResult.delta, [50, 50]);
  assert.ok(room.history[1].label.includes("اصلاح‌شده"));
  // اصلاح دوم هم روی همان ردیف می‌نشیند
  applyAction(room, room.hostId, { type: "editScore", team: 1, delta: 10 });
  assert.equal(room.history.length, 2);
  assert.deepEqual(room.scores, [170, 100]);
  // غیرسازنده نمی‌تواند
  const nonHost = room.players.find((p) => p.id !== room.hostId);
  assert.throws(() => applyAction(room, nonHost.id,
    { type: "editScore", team: 0, delta: 5 }), GameError);
});

test("delete last hand reverts scores and replays same hand/dealer", () => {
  const room = roomAtHandEnd();
  const nonHost = room.players.find((p) => p.id !== room.hostId);
  assert.throws(() => applyAction(room, nonHost.id, { type: "deleteLastHand" }), GameError);
  applyAction(room, room.hostId, { type: "deleteLastHand" });
  assert.equal(room.history.length, 1);
  assert.deepEqual(room.scores, [120, 40]);
  assert.equal(room.lastResult, null);
  assert.equal(room.phase, "handEnd");
  // شروع دوباره: همان شماره دست و همان دیلر
  applyAction(room, room.hostId, { type: "nextHand" });
  assert.equal(room.handNumber, 2);
  assert.equal(room.dealerSeat, 1);
  assert.equal(room.phase, "bidding");
});

test("deleting the winning hand un-finishes the game", () => {
  const room = roomAtHandEnd();
  room.phase = "finished";
  room.status = "finished";
  room.winnerTeam = 0;
  room.scores = [1200, 90];
  room.history[1] = { handNumber: 2, label: "موفق", delta: [1080, 50], scores: [1200, 90] };
  applyAction(room, room.hostId, { type: "deleteLastHand" });
  assert.equal(room.phase, "handEnd");
  assert.equal(room.winnerTeam, null);
  assert.deepEqual(room.scores, [120, 40]);
});

test("full hand flow: bidding, exchange, mode, play, host starts next hand", () => {
  const room = room4();
  startGame(room, () => 0.42);
  assert.equal(room.phase, "bidding");
  const first = room.bidding.turnSeat;
  // first bidder jumps to 130, rest pass
  applyAction(room, bySeat(room, first).id, { type: "bid", kind: "normal", amount: 130 });
  for (let i = 0; i < 3; i++) {
    const seat = room.bidding.turnSeat;
    applyAction(room, bySeat(room, seat).id, { type: "bid", kind: "pass" });
  }
  assert.equal(room.phase, "exchange");
  assert.equal(room.hakemSeat, first);
  const hakem = bySeat(room, first);
  assert.equal(room.hands[hakem.id].length, 16);
  // چهار کارت زمین در دست حاکم مشخص‌اند و بقیه آن‌ها را نمی‌بینند
  const hakemView = publicState(room, hakem.id);
  assert.equal(hakemView.groundCardIds.length, 4);
  assert.ok(hakemView.groundCardIds.every((id) =>
    hakemView.hand.some((c) => c.id === id)));
  const other = room.players.find((p) => p.id !== hakem.id);
  assert.deepEqual(publicState(room, other.id).groundCardIds, []);
  applyAction(room, hakem.id, {
    type: "discard",
    cards: room.hands[hakem.id].slice(0, 4).map((c) => c.id),
  });
  assert.equal(room.phase, "mode");
  const suit = room.hands[hakem.id][0].suit;
  applyAction(room, hakem.id, { type: "chooseMode", mode: "normal", suit });
  assert.equal(room.phase, "playing");
  assert.equal(room.turnSeat, first);
  // play out: always first legal card
  let guard = 0;
  let collectChecked = false;
  while (room.phase === "playing" && guard++ < 100) {
    const p = bySeat(room, room.turnSeat);
    if (room.trickCollectUntil && Date.now() < room.trickCollectUntil) {
      // تا تریک قبلی جمع نشده، تریک بعدی شروع نمی‌شود
      assert.equal(room.trick.length, 0);
      assert.throws(
        () => applyAction(room, p.id, { type: "play", card: room.hands[p.id][0].id }),
        GameError);
      collectChecked = true;
      room.trickCollectUntil = Date.now() - 1; // رد کردن مکث در تست
    }
    const hand = room.hands[p.id];
    let card;
    if (room.trick.length === 0 && room.tricksWon[0] + room.tricksWon[1] === 0)
      card = hand.find((c) => c.suit === room.trump);
    else if (room.trick.length > 0) {
      const led = room.trick[0].card.suit;
      card = hand.find((c) => c.suit === led) || hand[0];
    } else card = hand[0];
    applyAction(room, p.id, { type: "play", card: card.id });
  }
  assert.equal(room.phase, "handEnd");
  assert.equal(collectChecked, true);
  assert.equal(room.lastResult.raw[0] + room.lastResult.raw[1], 165);
  assert.equal(room.tricksWonBySeat.reduce((a, b) => a + b, 0), 12);
  // دست بعدی خودکار شروع نمی‌شود؛ فقط سازنده‌ی اتاق تأیید می‌کند
  assert.equal(room.nextHandAt, null);
  const dealerBefore = room.dealerSeat;
  const nonHost = room.players.find((pl) => pl.id !== room.hostId);
  assert.throws(() => applyAction(room, nonHost.id, { type: "nextHand" }), GameError);
  assert.equal(room.phase, "handEnd");
  applyAction(room, room.hostId, { type: "nextHand" });
  assert.equal(room.dealerSeat, (dealerBefore + 1) % 4);
  assert.equal(room.phase, "bidding");
});

test("three opening passes redeal with same dealer", () => {
  const room = room4();
  startGame(room, () => 0.42);
  const dealer = room.dealerSeat;
  for (let i = 0; i < 3; i++) {
    const seat = room.bidding.turnSeat;
    applyAction(room, bySeat(room, seat).id, { type: "bid", kind: "pass" });
  }
  assert.equal(room.phase, "bidding");
  assert.equal(room.dealerSeat, dealer);
  assert.equal(room.bidding.current, null);
});

test("sarshalam ends bidding, ground seen not exchanged", () => {
  const room = room4();
  startGame(room, () => 0.42);
  const seat = room.bidding.turnSeat;
  applyAction(room, bySeat(room, seat).id, { type: "bid", kind: "sarshalam" });
  assert.equal(room.phase, "ground");
  assert.equal(room.hands[bySeat(room, seat).id].length, 12);
  applyAction(room, bySeat(room, seat).id, { type: "ackGround" });
  applyAction(room, bySeat(room, seat).id, { type: "chooseMode", mode: "nares" });
  assert.equal(room.trump, null);
  assert.equal(room.phase, "playing");
});

test("must follow suit; lower bid rejected", () => {
  const room = room4();
  startGame(room, () => 0.42);
  const s0 = room.bidding.turnSeat;
  applyAction(room, bySeat(room, s0).id, { type: "bid", kind: "normal", amount: 130 });
  const s1 = room.bidding.turnSeat;
  assert.throws(
    () => applyAction(room, bySeat(room, s1).id, { type: "bid", kind: "normal", amount: 125 }),
    GameError,
  );
});

test("host adds/removes bots; human takes a bot seat in lobby", () => {
  const room = createRoom("BOTS");
  addOrReconnectPlayer(room, { id: "human-1", name: "نادر" });
  const host = room.players[0];
  applyAction(room, host.id, { type: "addBot", seat: 2 });
  assert.equal(room.players.find((p) => p.seat === 2).isBot, true);
  applyAction(room, host.id, { type: "removeBot", seat: 2 });
  assert.equal(room.players.length, 1);
  applyAction(room, host.id, { type: "fillBots" });
  assert.equal(room.players.length, 4);
  // بازیکن واقعی که بیاید، جای یک بات می‌نشیند
  addOrReconnectPlayer(room, { id: "human-2", name: "دوست" });
  assert.equal(room.players.filter((p) => p.isBot).length, 2);
  assert.equal(room.players.length, 4);
  // غیرسازنده نمی‌تواند بات بیاورد
  assert.throws(
    () => applyAction(room, "human-2", { type: "removeBot", seat: 1 }), GameError);
});

test("bots play a whole game by themselves", () => {
  const room = createRoom("BOTGAME");
  addOrReconnectPlayer(room, { id: "human-1", name: "نادر" });
  applyAction(room, "human-1", { type: "fillBots" });
  room.players[0].isBot = true; // هر چهار صندلی بات برای شبیه‌سازی
  startGame(room, () => 0.42);
  let guard = 0;
  while (room.phase !== "finished" && guard++ < 20000) {
    if (room.phase === "handEnd") { startNextHand(room); continue; }
    if (room.trickCollectUntil) room.trickCollectUntil = Date.now() - 1;
    const move = botAction(room);
    assert.ok(move, `bot should act in phase ${room.phase}`);
    applyAction(room, move.playerId, move.action);
  }
  assert.equal(room.phase, "finished");
  assert.ok(room.history.length >= 2);
});
