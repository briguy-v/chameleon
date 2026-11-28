const ZERO_CHAMELEON_CHANCE = 0.25;
const NONE = "__NONE__";

// DEBUG:
// Leave at 1 while testing alone.
// Change to 3 when you're ready for normal play.
const MIN_PLAYERS = 1;

const CACHE_TTL_SECONDS = 600;

const DEFAULT_SETTINGS = {
  topic: "Animals",

  chameleonCount: 1,
  allowZeroChameleons: false,

  scoring: {
    correctVote: 1,
    chameleonEscapes: 2,
    chameleonGuessesWord: 1,
    playersWhenChameleonGuesses: -1,
    abstain: 0,
    noneCorrect: 3,
    noneIncorrect: -2,
  },
};


// ============================================================
// HTTP
// ============================================================

function doGet(e) {
  e = e || {
    parameter: {},
  };

  const callback = safeCallback(
    e.parameter.callback
  );

  try {
    const roomId =
      cleanRoom(
        e.parameter.room
      );

    const token =
      String(
        e.parameter.token || ""
      );

    const game =
      loadGame(roomId);

    if (!game) {
      return jsonp(
        callback,
        {
          ok: false,
          error: "Room not found",
        }
      );
    }

    if (
      game.kickedTokens.includes(
        token
      )
    ) {
      return jsonp(
        callback,
        {
          ok: false,
          error:
            "You were removed from this game.",
        }
      );
    }

    const player =
      findPlayerByToken(
        game,
        token
      );

    if (!player) {
      return jsonp(
        callback,
        {
          ok: false,
          error:
            "You are not joined to this game.",
        }
      );
    }

    return jsonp(
      callback,
      {
        ok: true,

        game:
          publicGame(game),

        me:
          privatePlayerView(
            game,
            player
          ),

        // Only the host gets backend
        // debugging errors.
        backendError:
          player.isHost
            ? getLastError(
                roomId
              )
            : null,
      }
    );
  } catch (error) {
    return jsonp(
      callback,
      {
        ok: false,

        error:
          error.message ||
          String(error),
      }
    );
  }
}


function doPost(e) {
  e = e || {
    parameter: {},
  };

  const lock =
    LockService.getScriptLock();

  let payload = null;

  try {
    lock.waitLock(5000);

    payload =
      JSON.parse(
        e.parameter.payload ||
          "{}"
      );

    handleAction(
      payload
    );

    if (payload.room) {
      clearLastError(
        payload.room
      );
    }

    return text("ok");
  } catch (error) {
    if (
      payload &&
      payload.room
    ) {
      saveLastError(
        payload.room,
        {
          action:
            payload.action ||
            null,

          message:
            error.message ||
            String(error),

          stack:
            error.stack ||
            null,

          time:
            new Date()
              .toISOString(),
        }
      );
    }

    console.error(
      "ACTION ERROR:",
      error.stack || error
    );

    // Keep Apps Script showing Failed
    // while we're debugging.
    throw error;
  } finally {
    if (
      lock.hasLock()
    ) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// ACTION ROUTER
// ============================================================

function handleAction(
  payload
) {
  const action =
    String(
      payload.action || ""
    );

  switch (action) {
    case "create":
      return createGame(
        payload
      );

    case "join":
      return joinGame(
        payload
      );

    case "updateSettings":
      return updateSettings(
        payload
      );

    case "kick":
      return kickPlayer(
        payload
      );

    case "startRound":
      return startRound(
        payload
      );

    case "openVoting":
      return openVoting(
        payload
      );

    case "vote":
      return vote(
        payload
      );

    case "guess":
      return guessWord(
        payload
      );

    case "reveal":
      return revealRound(
        payload
      );

    case "newRound":
      return newRound(
        payload
      );

    case "restart":
      return restartGame(
        payload
      );

    default:
      throw new Error(
        "Unknown action: " +
          action
      );
  }
}


// ============================================================
// CREATE / JOIN
// ============================================================

function createGame(
  payload
) {
  const roomId =
    cleanRoom(
      payload.room
    );

  if (
    loadGame(roomId)
  ) {
    throw new Error(
      "Room already exists"
    );
  }

  const playerId =
    cleanId(
      payload.playerId
    );

  const token =
    cleanToken(
      payload.token
    );

  const name =
    cleanName(
      payload.name
    );

  const game = {
    roomId,

    phase: "lobby",
    round: 0,

    settings:
      normalizeSettings(
        payload.settings ||
          DEFAULT_SETTINGS
      ),

    players: [
      {
        id: playerId,
        token,
        name,

        isHost: true,
        score: 0,
      },
    ],

    kickedIds: [],
    kickedTokens: [],

    roundOptions: [],

    secretWord: null,
    chameleonIds: [],
    firstCluePlayerId: null,

    votes: {},
    guesses: {},

    reveal: null,
  };

  saveGame(game);
}


function joinGame(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  const playerId =
    cleanId(
      payload.playerId
    );

  const token =
    cleanToken(
      payload.token
    );

  const name =
    cleanName(
      payload.name
    );

  if (
    game.kickedIds.includes(
      playerId
    ) ||
    game.kickedTokens.includes(
      token
    )
  ) {
    throw new Error(
      "You were removed from this game."
    );
  }

  const existing =
    game.players.find(
      player =>
        player.id ===
        playerId
    );

  if (existing) {
    if (
      existing.token !==
      token
    ) {
      throw new Error(
        "Player identity mismatch"
      );
    }

    existing.name =
      name;

    saveGame(game);

    return;
  }

  if (
    game.phase !==
    "lobby"
  ) {
    throw new Error(
      "Game already started"
    );
  }

  game.players.push({
    id: playerId,
    token,
    name,

    isHost: false,
    score: 0,
  });

  saveGame(game);
}


// ============================================================
// SETTINGS
// ============================================================

function updateSettings(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requireHost(
    game,
    payload.token
  );

  requirePhase(
    game,
    "lobby"
  );

  const patch =
    payload.patch || {};

  if (
    typeof patch.topic ===
    "string"
  ) {
    game.settings.topic =
      patch.topic
        .trim()
        .slice(
          0,
          50
        );
  }

  if (
    patch.chameleonCount !==
    undefined
  ) {
    const count =
      Number(
        patch.chameleonCount
      );

    if (
      Number.isFinite(
        count
      )
    ) {
      game.settings
        .chameleonCount =
        Math.max(
          1,
          Math.floor(
            count
          )
        );
    }
  }

  if (
    typeof patch.allowZeroChameleons ===
    "boolean"
  ) {
    game.settings
      .allowZeroChameleons =
      patch.allowZeroChameleons;
  }

  if (
    patch.scoring
  ) {
    Object.keys(
      game.settings.scoring
    ).forEach(
      key => {
        if (
          patch.scoring[
            key
          ] === undefined
        ) {
          return;
        }

        const value =
          Number(
            patch.scoring[
              key
            ]
          );

        if (
          Number.isFinite(
            value
          )
        ) {
          game.settings
            .scoring[
            key
          ] =
            Math.max(
              -100,
              Math.min(
                100,
                value
              )
            );
        }
      }
    );
  }

  saveGame(game);
}


// ============================================================
// KICK
// ============================================================

function kickPlayer(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requireHost(
    game,
    payload.token
  );

  requirePhase(
    game,
    "lobby"
  );

  const playerId =
    cleanId(
      payload.playerId
    );

  const player =
    game.players.find(
      candidate =>
        candidate.id ===
        playerId
    );

  if (!player) {
    return;
  }

  if (
    player.isHost
  ) {
    throw new Error(
      "Cannot kick host"
    );
  }

  game.kickedIds.push(
    player.id
  );

  game.kickedTokens.push(
    player.token
  );

  game.players =
    game.players.filter(
      candidate =>
        candidate.id !==
        playerId
    );

  saveGame(game);
}


// ============================================================
// START ROUND
// ============================================================

function startRound(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requireHost(
    game,
    payload.token
  );

  requirePhase(
    game,
    "lobby"
  );

  if (
    game.players.length <
    MIN_PLAYERS
  ) {
    throw new Error(
      "Need at least " +
        MIN_PLAYERS +
        " player(s)"
    );
  }

  const options =
    cleanOptions(
      payload.options
    );

  if (
    options.length < 2
  ) {
    throw new Error(
      "Topic needs at least 2 options"
    );
  }

  let count =
    Math.floor(
      Number(
        game.settings
          .chameleonCount
      )
    );

  /*
   * IMPORTANT:
   *
   * Your previous code used:
   *
   * count >= game.players.length
   *
   * That means:
   *
   * 1 player
   * 1 chameleon
   *
   * always failed.
   *
   * For single-player debugging,
   * equality must be allowed.
   */
  if (
    count < 1 ||
    count >
      game.players.length
  ) {
    throw new Error(
      "Invalid chameleon count: " +
        count +
        " for " +
        game.players.length +
        " player(s)"
    );
  }

  if (
    game.settings
      .allowZeroChameleons &&
    Math.random() <
      ZERO_CHAMELEON_CHANCE
  ) {
    count = 0;
  }

  const ids =
    shuffle(
      game.players.map(
        player =>
          player.id
      )
    );

  game.round += 1;

  game.phase =
    "playing";

  game.roundOptions =
    options;

  game.secretWord =
    randomItem(
      options
    );

  game.chameleonIds =
    ids.slice(
      0,
      count
    );

  game.firstCluePlayerId =
    ids[0];

  game.votes = {};
  game.guesses = {};

  game.reveal = null;

  saveGame(game);

  // Temporary debugging assertion.
  // Once things are stable you can
  // remove this extra read.
  const saved =
    loadGame(
      game.roomId
    );

  if (
    !saved ||
    saved.phase !==
      "playing"
  ) {
    throw new Error(
      "startRound saved unexpected phase: " +
        (
          saved
            ? saved.phase
            : "missing game"
        )
    );
  }
}


// ============================================================
// VOTING
// ============================================================

function openVoting(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requireHost(
    game,
    payload.token
  );

  requirePhase(
    game,
    "playing"
  );

  game.phase =
    "voting";

  saveGame(game);
}


function vote(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requirePhase(
    game,
    "voting"
  );

  const voter =
    requirePlayer(
      game,
      payload.token
    );

  if (
    Object.prototype
      .hasOwnProperty
      .call(
        game.votes,
        voter.id
      )
  ) {
    return;
  }

  const choice =
    String(
      payload.choice || ""
    );

  if (
    choice === voter.id
  ) {
    throw new Error(
      "Cannot vote for yourself"
    );
  }

  const valid =
    choice === NONE ||
    game.players.some(
      player =>
        player.id ===
        choice
    );

  if (!valid) {
    throw new Error(
      "Invalid vote"
    );
  }

  game.votes[
    voter.id
  ] = choice;

  saveGame(game);
}


// ============================================================
// WORD GUESS
// ============================================================

function guessWord(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requirePhase(
    game,
    "voting"
  );

  const player =
    requirePlayer(
      game,
      payload.token
    );

  if (
    !game.chameleonIds
      .includes(
        player.id
      )
  ) {
    throw new Error(
      "Not a chameleon"
    );
  }

  if (
    Object.prototype
      .hasOwnProperty
      .call(
        game.guesses,
        player.id
      )
  ) {
    return;
  }

  const word =
    String(
      payload.word || ""
    );

  if (
    !game.roundOptions
      .includes(
        word
      )
  ) {
    throw new Error(
      "Invalid word"
    );
  }

  game.guesses[
    player.id
  ] = word;

  saveGame(game);
}


// ============================================================
// REVEAL + SCORING
// ============================================================

function revealRound(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requireHost(
    game,
    payload.token
  );

  requirePhase(
    game,
    "voting"
  );

  const scoring =
    game.settings.scoring;

  const roundScores = {};

  game.players.forEach(
    player => {
      roundScores[
        player.id
      ] = 0;
    }
  );


  // ----------------------------------------------------------
  // INDIVIDUAL VOTES
  // ----------------------------------------------------------

  game.players.forEach(
    player => {
      const playerVote =
        game.votes[
          player.id
        ];

      if (
        playerVote ===
        undefined
      ) {
        return;
      }

      if (
        playerVote ===
        NONE
      ) {
        if (
          game.settings
            .allowZeroChameleons
        ) {
          roundScores[
            player.id
          ] +=
            game.chameleonIds
              .length === 0
              ? scoring
                  .noneCorrect
              : scoring
                  .noneIncorrect;
        } else {
          roundScores[
            player.id
          ] +=
            scoring
              .abstain;
        }

        return;
      }

      if (
        game.chameleonIds
          .includes(
            playerVote
          )
      ) {
        roundScores[
          player.id
        ] +=
          scoring
            .correctVote;
      }
    }
  );


  // ----------------------------------------------------------
  // COUNT VOTES
  // ----------------------------------------------------------

  const voteCounts = {};

  Object.values(
    game.votes
  ).forEach(
    choice => {
      voteCounts[
        choice
      ] =
        (
          voteCounts[
            choice
          ] || 0
        ) + 1;
    }
  );

  const highest =
    Math.max(
      0,
      ...Object.values(
        voteCounts
      )
    );


  // ----------------------------------------------------------
  // WHICH CHAMELEONS WERE CAUGHT
  // ----------------------------------------------------------

  const caughtChameleonIds =
    game.chameleonIds.filter(id => {
      if (!highest || voteCounts[id] !== highest) {
        return false;
      }

      const tiedForHighest =
        Object.values(voteCounts)
          .filter(count => count === highest)
          .length > 1;

      return !tiedForHighest;
    });

  // ----------------------------------------------------------
  // ESCAPED CHAMELEONS
  // ----------------------------------------------------------

  game.chameleonIds
    .forEach(
      id => {
        if (
          !caughtChameleonIds
            .includes(id)
        ) {
          roundScores[
            id
          ] +=
            scoring
              .chameleonEscapes;
        }
      }
    );


  // ----------------------------------------------------------
  // SECRET WORD GUESSES
  // ----------------------------------------------------------

  const correctGuessers =
    caughtChameleonIds
      .filter(
        id =>
          game.guesses[
            id
          ] ===
          game.secretWord
      );

  correctGuessers
    .forEach(
      id => {
        roundScores[
          id
        ] +=
          scoring
            .chameleonGuessesWord;

        game.players
          .forEach(
            player => {
              if (
                !game.chameleonIds
                  .includes(
                    player.id
                  )
              ) {
                roundScores[
                  player.id
                ] +=
                  scoring
                    .playersWhenChameleonGuesses;
              }
            }
          );
      }
    );


  // ----------------------------------------------------------
  // UPDATE TOTAL SCORES
  // ----------------------------------------------------------

  game.players.forEach(
    player => {
      player.score +=
        roundScores[
          player.id
        ] || 0;
    }
  );


  // ----------------------------------------------------------
  // REVEAL
  // ----------------------------------------------------------

  game.phase =
    "revealed";

  game.reveal = {
    word:
      game.secretWord,

    chameleonIds:
      game.chameleonIds
        .slice(),

    caughtChameleonIds,

    votes:
      Object.assign(
        {},
        game.votes
      ),

    wordGuesses:
      Object.assign(
        {},
        game.guesses
      ),

    correctGuessers,

    roundScores,
  };

  saveGame(game);
}


// ============================================================
// NEW ROUND / RESTART
// ============================================================

function newRound(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requireHost(
    game,
    payload.token
  );

  resetToLobby(
    game
  );

  saveGame(game);
}

function allPlayersVoted(game) {
  return game.players.every(
    player =>
      Object.prototype
        .hasOwnProperty
        .call(
          game.votes,
          player.id
        ) ||
      Object.prototype
        .hasOwnProperty
        .call(
          game.guesses,
          player.id
        )
  );
}

function restartGame(
  payload
) {
  const game =
    requireGame(
      payload.room
    );

  requireHost(
    game,
    payload.token
  );

  game.players.forEach(
    player => {
      player.score = 0;
    }
  );

  game.round = 0;

  resetToLobby(
    game
  );

  saveGame(game);
}


function resetToLobby(
  game
) {
  game.phase =
    "lobby";

  game.roundOptions = [];

  game.secretWord =
    null;

  game.chameleonIds = [];

  game.firstCluePlayerId = null;

  game.votes = {};
  game.guesses = {};

  game.reveal = null;
}


// ============================================================
// CLIENT-SAFE GAME STATE
// ============================================================

function publicGame(
  game
) {
  return {
    roomId:
      game.roomId,

    phase:
      game.phase,

    round:
      game.round,

    settings:
      game.settings,

    players:
      game.players.map(
        player => ({
          id:
            player.id,

          name:
            player.name,

          isHost:
            player.isHost,

          score:
            player.score,

          connected: true,
        })
      ),

    firstCluePlayerId:
      game.firstCluePlayerId,

    options:
      game.roundOptions,

    votedPlayerIds:
    [
      ...new Set([
        ...Object.keys(
          game.votes
        ),

        ...Object.keys(
          game.guesses
        ),
      ]),
    ],
      
    allVotesSubmitted:
      allPlayersVoted(game),

    reveal:
      game.phase ===
      "revealed"
        ? game.reveal
        : null,
  };
}


function privatePlayerView(
  game,
  player
) {
  const active =
    game.phase ===
      "playing" ||
    game.phase ===
      "voting";

  const isChameleon =
    game.chameleonIds
      .includes(
        player.id
      );

  return {
    id:
      player.id,

    name:
      player.name,

    isHost:
      player.isHost,

    score:
      player.score,

    isChameleon:
      active
        ? isChameleon
        : false,

    word:
      active &&
      !isChameleon
        ? game.secretWord
        : null,

    hasVoted:
      Object.prototype
        .hasOwnProperty
        .call(
          game.votes,
          player.id
        ),

    guessSubmitted:
      Object.prototype
        .hasOwnProperty
        .call(
          game.guesses,
          player.id
        ),
  };
}


// ============================================================
// STORAGE
// ============================================================

function gameKey(
  roomId
) {
  return (
    "room:" +
    roomId
  );
}


function loadGame(
  roomId
) {
  if (!roomId) {
    return null;
  }

  const key =
    gameKey(
      roomId
    );

  const cache =
    CacheService
      .getScriptCache();

  const cached =
    cache.get(key);

  if (cached) {
    return JSON.parse(
      cached
    );
  }

  const raw =
    PropertiesService
      .getScriptProperties()
      .getProperty(
        key
      );

  if (!raw) {
    return null;
  }

  cache.put(
    key,
    raw,
    CACHE_TTL_SECONDS
  );

  return JSON.parse(
    raw
  );
}


function saveGame(
  game
) {
  const key =
    gameKey(
      game.roomId
    );

  const raw =
    JSON.stringify(
      game
    );

  PropertiesService
    .getScriptProperties()
    .setProperty(
      key,
      raw
    );

  CacheService
    .getScriptCache()
    .put(
      key,
      raw,
      CACHE_TTL_SECONDS
    );
}


// ============================================================
// BACKEND ERROR REPORTING
// ============================================================

function debugKey(
  roomId
) {
  return (
    "debug:" +
    cleanRoom(
      roomId
    )
  );
}


function saveLastError(
  roomId,
  errorData
) {
  const key =
    debugKey(
      roomId
    );

  const raw =
    JSON.stringify(
      errorData
    );

  PropertiesService
    .getScriptProperties()
    .setProperty(
      key,
      raw
    );

  CacheService
    .getScriptCache()
    .put(
      key,
      raw,
      CACHE_TTL_SECONDS
    );
}


function getLastError(
  roomId
) {
  const key =
    debugKey(
      roomId
    );

  const cache =
    CacheService
      .getScriptCache();

  const cached =
    cache.get(key);

  if (cached) {
    return JSON.parse(
      cached
    );
  }

  const raw =
    PropertiesService
      .getScriptProperties()
      .getProperty(
        key
      );

  if (!raw) {
    return null;
  }

  cache.put(
    key,
    raw,
    CACHE_TTL_SECONDS
  );

  return JSON.parse(
    raw
  );
}


function clearLastError(
  roomId
) {
  const key =
    debugKey(
      roomId
    );

  PropertiesService
    .getScriptProperties()
    .deleteProperty(
      key
    );

  CacheService
    .getScriptCache()
    .remove(
      key
    );
}


// ============================================================
// VALIDATION / AUTH
// ============================================================

function requireGame(
  roomId
) {
  const game =
    loadGame(
      cleanRoom(
        roomId
      )
    );

  if (!game) {
    throw new Error(
      "Room not found"
    );
  }

  return game;
}


function requirePlayer(
  game,
  token
) {
  const player =
    findPlayerByToken(
      game,
      cleanToken(
        token
      )
    );

  if (!player) {
    throw new Error(
      "Invalid player"
    );
  }

  return player;
}


function requireHost(
  game,
  token
) {
  const player =
    requirePlayer(
      game,
      token
    );

  if (!player.isHost) {
    throw new Error(
      "Host only"
    );
  }

  return player;
}


function requirePhase(
  game,
  phase
) {
  if (
    game.phase !==
    phase
  ) {
    throw new Error(
      "Invalid game phase: expected " +
        phase +
        ", got " +
        game.phase
    );
  }
}


function findPlayerByToken(
  game,
  token
) {
  return (
    game.players.find(
      player =>
        player.token ===
        token
    ) || null
  );
}


// ============================================================
// INPUT CLEANING
// ============================================================

function cleanRoom(
  value
) {
  const room =
    String(
      value || ""
    )
      .toUpperCase()
      .replace(
        /[^A-Z0-9]/g,
        ""
      )
      .slice(
        0,
        12
      );

  if (!room) {
    throw new Error(
      "Invalid room"
    );
  }

  return room;
}


function cleanId(
  value
) {
  const id =
    String(
      value || ""
    ).slice(
      0,
      100
    );

  if (!id) {
    throw new Error(
      "Invalid player id"
    );
  }

  return id;
}


function cleanToken(
  value
) {
  const token =
    String(
      value || ""
    ).slice(
      0,
      200
    );

  if (!token) {
    throw new Error(
      "Invalid token"
    );
  }

  return token;
}


function cleanName(
  value
) {
  const name =
    String(
      value || ""
    )
      .trim()
      .slice(
        0,
        30
      );

  if (!name) {
    throw new Error(
      "Invalid name"
    );
  }

  return name;
}


function cleanOptions(
  options
) {
  if (
    !Array.isArray(
      options
    )
  ) {
    return [];
  }

  return options
    .slice(
      0,
      32
    )
    .map(
      option =>
        String(option)
          .trim()
          .slice(
            0,
            60
          )
    )
    .filter(
      Boolean
    );
}


function normalizeSettings(
  input
) {
  const settings =
    JSON.parse(
      JSON.stringify(
        DEFAULT_SETTINGS
      )
    );

  input =
    input || {};

  if (
    typeof input.topic ===
    "string"
  ) {
    settings.topic =
      input.topic
        .trim()
        .slice(
          0,
          50
        );
  }

  if (
    Number.isFinite(
      Number(
        input.chameleonCount
      )
    )
  ) {
    settings.chameleonCount =
      Math.max(
        1,

        Math.floor(
          Number(
            input.chameleonCount
          )
        )
      );
  }

  settings.allowZeroChameleons =
    Boolean(
      input.allowZeroChameleons
    );

  if (
    input.scoring
  ) {
    Object.keys(
      settings.scoring
    ).forEach(
      key => {
        const value =
          Number(
            input.scoring[
              key
            ]
          );

        if (
          Number.isFinite(
            value
          )
        ) {
          settings.scoring[
            key
          ] = value;
        }
      }
    );
  }

  return settings;
}


// ============================================================
// RANDOM
// ============================================================

function randomItem(
  items
) {
  return items[
    Math.floor(
      Math.random() *
        items.length
    )
  ];
}


function shuffle(
  items
) {
  const result =
    items.slice();

  for (
    let i =
      result.length - 1;
    i > 0;
    i--
  ) {
    const j =
      Math.floor(
        Math.random() *
          (i + 1)
      );

    const temp =
      result[i];

    result[i] =
      result[j];

    result[j] =
      temp;
  }

  return result;
}


// ============================================================
// RESPONSES
// ============================================================

function safeCallback(
  value
) {
  const callback =
    String(
      value ||
      "callback"
    );

  if (
    !/^[A-Za-z_$][A-Za-z0-9_$]*$/
      .test(
        callback
      )
  ) {
    return "callback";
  }

  return callback;
}


function jsonp(
  callback,
  data
) {
  return ContentService
    .createTextOutput(
      callback +
        "(" +
        JSON.stringify(
          data
        ) +
        ");"
    )
    .setMimeType(
      ContentService
        .MimeType
        .JAVASCRIPT
    );
}


function text(
  value
) {
  return ContentService
    .createTextOutput(
      String(
        value
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .TEXT
    );
}