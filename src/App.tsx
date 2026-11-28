import { useEffect, useRef, useState } from "react";
import TOPICS from "./data/topics.json";
import styles from "./styles/styles.module.scss";
import {createGameTransport} from './adapters';
import {MODES,parseMode,type GameTransport,type Mode,type Session} from './adapters/types';
import {RoomTools} from './components/RoomTools';
import {HelpButton,Popup,GameSettingsForm} from './components/Dialogs';
import {API_URL,validGoogleUrl} from './adapters/google';

const NONE = "__NONE__";

const DEFAULT_SETTINGS = {
  topic: "Animals",
  chameleonCountMin: 1,
  chameleonCountMax: 1,

  // Compatibility with API versions that still expect one value.
  chameleonCount: 1,
  allowZeroChameleons: false,
  chameleonVotesCount: true,

  scoring: {
    correctVote: 1,
    chameleonEscapes: 2,
    chameleonSurvivesVote: 1,
    chameleonGuessesWord: 1,
    playersWhenChameleonGuesses: -1,
    abstain: 0,
    noneCorrect: 3,
    noneIncorrect: -2,
  },
};

const SCORE_FIELDS = [
  ["correctVote", "Player votes correctly"],
  ["chameleonEscapes", "Chameleon escapes"],
  ["chameleonSurvivesVote", "Chameleon survives a vote"],
  ["chameleonGuessesWord", "Chameleon guesses word"],
  [
    "playersWhenChameleonGuesses",
    "Players when Chameleon guesses word",
  ],
  ["abstain", "Abstain"],
  ["noneCorrect", "Player votes no one correctly"],
  ["noneIncorrect", "Player votes no one incorrectly"],
];

// ============================================================
// LOCAL IDENTITY
// ============================================================

function createId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

function getPlayerId() {
  let id =
    localStorage.getItem(
      "chameleon-player-id"
    );

  if (!id) {
    id = createId();

    localStorage.setItem(
      "chameleon-player-id",
      id
    );
  }

  return id;
}

function getRoomToken(
  roomId: string
) {
  const key =
    `chameleon-token:${roomId}`;

  let token =
    localStorage.getItem(key);

  if (!token) {
    token = createId();

    localStorage.setItem(
      key,
      token
    );
  }

  return token;
}

function createRoomCode() {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  return Array.from(
    { length: 4 },
    () =>
      alphabet[
        Math.floor(
          Math.random() *
            alphabet.length
        )
      ]
  ).join("");
}

// ============================================================
// DISPLAY HELPERS
// ============================================================

function scoreText(
  value: number
) {
  if (value > 0) {
    return `+${value}`;
  }

  return String(value);
}

// ============================================================
// COMPONENT
// ============================================================

export default function Chameleon() {
  const playerId =
    useRef(
      getPlayerId()
    ).current;

  const [name, setName] =
    useState(
      () =>
        localStorage.getItem(
          "chameleon-name"
        ) || ""
    );

  const [
    roomInput,
    setRoomInput,
  ] = useState(() => (new URLSearchParams(location.search).get('transport') === 'webrtc' ? '' : (new URLSearchParams(location.search).get('room') || '')).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12));
  const [mode,setMode] = useState<Mode>(()=>parseMode(new URLSearchParams(location.search).get('transport')));
  const [googleUrl,setGoogleUrl] = useState(()=>new URLSearchParams(location.search).get('google')||API_URL);
  const [status,setStatus] = useState('Connecting');
  const [
    session,
    setSession,
  ] = useState<Session|null>(()=>{try{const saved=JSON.parse(sessionStorage.getItem('chameleon-active-session')||'null') as Session|null;const params=new URLSearchParams(location.search);if(saved&&Object.prototype.hasOwnProperty.call(MODES,saved.mode)&&saved.playerId===playerId&&(!params.get('room')||params.get('room')===saved.roomId)&&(!params.get('transport')||params.get('transport')===saved.mode)&&(!params.get('room')||saved.mode!=='google'||(saved.googleUrl||API_URL)===(params.get('google')||API_URL)))return {...saved,creating:false};}catch{/* invalid or blocked session storage */}return null;});

  const [
    game,
    setGame,
  ] = useState<any>(null);

  const [
    card,
    setCard,
  ] = useState<any>(null);

  const [
    error,
    setError,
  ] = useState(() => new URLSearchParams(location.search).get('transport') === 'webrtc' ? 'This connection type was removed. Create or join a new room using one of the available options.' : '');

  const [
    loading,
    setLoading,
  ] = useState(false);

  const gameTransportRef =
    useRef<
      GameTransport | null
    >(null);

  // ============================================================
  // SINGLE SERVER-STATE ENTRY POINT
  //
  // Polling, WebSocket, SSE, etc. should ALL ultimately call this.
  // ============================================================

  function applyGameState(
    result: any | null
  ) {
    if (result === null) {
      setGame(null);
      setCard(null);
      return;
    }

    if (!result.ok) {
      if(result.removed){setGame(null);setCard(null);}
      setError(
        result.error ||
          "Could not load game."
      );

      return;
    }

    setError("");

    setGame(result.game);
    setCard(result.me);
  }

  // ============================================================
  // CONNECT TRANSPORT TO THIS SESSION
  // ============================================================

  useEffect(() => {
    if (!session) {return;}
    setMode(session.mode);setRoomInput(session.roomId);if(session.googleUrl)setGoogleUrl(session.googleUrl);
    try {sessionStorage.setItem('chameleon-active-session',JSON.stringify(session));}catch{/* storage unavailable */}
    let active = true;
    let transport: GameTransport;
    try {
      transport = createGameTransport({
        ...session,
        settings: DEFAULT_SETTINGS,
        onStatus: value => { if (active) setStatus(value); },
        onState: result => { if (active) applyGameState(result); },

        onError:
          syncError => {
            if (!active) return;
            setError(
              syncError instanceof
                Error
                ? syncError.message
                : String(
                    syncError
                  )
            );
          },
      });

    gameTransportRef.current =
      transport;

    transport.start();
    } catch (err) {
      gameTransportRef.current?.stop();
      gameTransportRef.current = null;
      setError(err instanceof Error ? err.message : String(err));
      setStatus('Connection needs attention');
      return () => { active = false; };
    }

    return () => {
      active = false;
      transport.stop();

      if (
        gameTransportRef.current ===
        transport
      ) {
        gameTransportRef.current =
          null;
      }
    };
  }, [session]);

  // ============================================================
  // TRANSPORT ACCESS
  // ============================================================

  function refresh() {
    return (
      gameTransportRef.current
        ?.refresh() ??
      Promise.resolve()
    );
  }

  async function act(
    action: string,
    extra: Record<
      string,
      unknown
    > = {}
  ) {
    if (!session) {
      return false;
    }

    try {
      setLoading(true);

      const transport =
        gameTransportRef.current;

      if (!transport) {
        throw new Error(
          "Game connection is not ready."
        );
      }

      await transport.sendAction(
        action,
        extra
      );
      return true;
    } catch (
      err: any
    ) {
      setError(
        err?.message ||
          String(err)
      );
      return false;
    } finally {
      setLoading(false);
    }
  }

  // ============================================================
  // GAME ACTIONS
  // ============================================================

  function updateSettings(
    patch: any
  ) {
    return act(
      "updateSettings",
      {
        patch,
      }
    );
  }

  function startRound() {
    if (!game) {
      return;
    }

    const topic =
      game.settings.topic;

    const options =
      (
        TOPICS as Record<
          string,
          string[]
        >
      )[topic];

    if (!options) {
      setError(
        `Unknown topic: ${topic}`
      );

      return;
    }

    return act(
      "startRound",
      {
        options,
      }
    );
  }

  function openVoting() {
    return act(
      "openVoting"
    );
  }

  function submitVote(
    choice: string
  ) {
    return act(
      "vote",
      {
        choice,
      }
    );
  }

  function submitGuess(
    word: string
  ) {
    return act(
      "guess",
      {
        word,
      }
    );
  }

  function revealRound() {
    return act(
      "reveal"
    );
  }

  function newRound() {
    return act(
      "newRound"
    );
  }

  function restartGame() {
    return act(
      "restart"
    );
  }

  function kickPlayer(
    targetPlayerId: string
  ) {
    return act(
      "kick",
      {
        playerId:
          targetPlayerId,
      }
    );
  }

  // ============================================================
  // JOIN / CREATE
  // ============================================================

  function validateName() {
    const clean =
      name
        .trim()
        .slice(0, 30);

    if (!clean) {
      setError(
        "Enter your name."
      );

      return null;
    }

    localStorage.setItem(
      "chameleon-name",
      clean
    );

    return clean;
  }

  function selectedGoogleUrl(): string|null {const url=validGoogleUrl(googleUrl);if(!url){setError('Enter a Google Apps Script web app URL ending in /exec.');return null;}if(url!==API_URL&&!window.confirm('Use this custom Google deployment? Only continue if you trust its owner. It can execute code in this page.'))return null;return url;}
  async function createGame() {
    const cleanName =
      validateName();

    if (!cleanName) {
      return;
    }

    try {
      setLoading(true);
      setError("");

      const roomId = mode === "google" ? createRoomCode() : (crypto.randomUUID().replace(/-/g, "").slice(0,12).toUpperCase());

      const token =
        getRoomToken(
          roomId
        );

      const endpoint=mode==='google'?selectedGoogleUrl():undefined;
      if(mode==='google'&&!endpoint)return;
      setRoomInput(roomId);
      setSession({roomId, token, playerId, name:cleanName, isHost:true, mode, creating:true, googleUrl:endpoint||undefined});
    } catch (
      err: any
    ) {
      setError(
        err?.message ||
          String(err)
      );
    } finally {
      setLoading(false);
    }
  }

  async function joinGame() {
    const cleanName =
      validateName();

    if (!cleanName) {
      return;
    }

    const roomId =
      roomInput
        .trim()
        .toUpperCase()
        .replace(
          /[^A-Z0-9]/g,
          ""
        );

    if (!roomId) {
      setError(
        "Enter a room code."
      );

      return;
    }

    try {
      setLoading(true);
      setError("");

      const token =
        getRoomToken(
          roomId
        );

      const endpoint=mode==='google'?selectedGoogleUrl():undefined;
      if(mode==='google'&&!endpoint)return;
      setSession({roomId,token,playerId,name:cleanName,isHost:false,mode,creating:false,googleUrl:endpoint||undefined});
    } catch (
      err: any
    ) {
      setError(
        err?.message ||
          String(err)
      );
    } finally {
      setLoading(false);
    }
  }

  function leaveGame() {
    try{sessionStorage.removeItem('chameleon-active-session');}catch{/* storage unavailable */}
    setSession(null);
    setMode('google');setGoogleUrl(API_URL);setRoomInput('');
    const u=new URL(location.href);for(const k of ['room','transport','google','signal'])u.searchParams.delete(k);history.replaceState(null,'',u);

    applyGameState(
      null
    );

    setError("");
  }

  // ============================================================
  // VIEW 1 — JOIN
  // ============================================================

  if (!session) {
    return (
      <div
        className={
          styles.chameleon
        }
      >
        <main
          className={`${styles.panel} ${styles["join-view"]}`}
        >
          <header className={styles.homeHeader}><h1>Chameleon</h1><div className={styles.homeTools}><HelpButton phase="home"/><Popup title="Connection settings" buttonText="Settings"><label>Google Apps Script URL<input type="url" value={googleUrl} onChange={e=>setGoogleUrl(e.target.value)} placeholder={API_URL}/></label><p className={styles.muted}>Use a trusted deployment ending in /exec.</p><button type="button" onClick={()=>setGoogleUrl(API_URL)}>Use default Google script</button></Popup></div></header>

          <label>Connection type
            <select value={mode} onChange={e=>setMode(parseMode(e.target.value))} disabled={loading}>
              {Object.entries(MODES).map(([value,label])=><option value={value} key={value}>{label}</option>)}
            </select>
          </label>
          {mode==='google'&&googleUrl!==API_URL&&<p className={styles.muted}>Custom Google script: {googleUrl}</p>}
          {mode!=='google' && <p className={styles.muted}>Browser-hosted game. Recovery requires a majority of players online (at least three players for one-host failure). Full backups contain hidden game information; play with trusted friends.</p>}
          <label>
            Your name

            <input
              value={name}
              placeholder="Name"
              maxLength={30}
              onChange={e =>
                setName(
                  e.target.value
                )
              }
            />
          </label>

          <button
            className={
              styles.primary
            }
            disabled={loading}
            onClick={
              createGame
            }
          >
            Create game
          </button>

          <div
            className={
              styles.divider
            }
          >
            or
          </div>

          <label>
            Room code

            <input
              value={
                roomInput
              }
              placeholder="ABCD"
              maxLength={12}
              onChange={e =>
                setRoomInput(
                  e.target.value
                    .toUpperCase()
                    .replace(
                      /[^A-Z0-9]/g,
                      ""
                    )
                )
              }
            />
          </label>

          <button
            disabled={loading}
            onClick={
              joinGame
            }
          >
            Join game
          </button>

          {error && (
            <div
              className={
                styles.error
              }
            >
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }

  // ============================================================
  // WAITING FOR INITIAL STATE
  // ============================================================

  if (!game) {
    return (
      <div
        className={
          styles.chameleon
        }
      >
        <main
          className={
            styles.panel
          }
        >
          <RoomTools session={session} status={status} onLeave={leaveGame} phase={game?.phase||'connecting'} />
          <small>
            ROOM
          </small>

          <h2>
            {session.roomId}
          </h2>

          <p
            className={
              styles.muted
            }
          >
            Loading game…
          </p>

          <button
            onClick={
              refresh
            }
          >
            Refresh
          </button>

          <button
            onClick={
              leaveGame
            }
          >
            Leave
          </button>

          {error && (
            <div
              className={
                styles.error
              }
            >
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }

  // Only the current authoritative view grants host controls.
  const isHost = card?.isHost === true;

  const hasVoted =
    Boolean(
      card?.hasVoted
    );

  const voteNumber =
    game.voteNumber ?? 1;

  const chameleonVotesCount =
    game.settings
      .chameleonVotesCount ??
    true;

  const canVote =
    card?.canVote ??
    (!card?.isEliminated &&
      (chameleonVotesCount ||
        !card?.isChameleon));

  const canGuessWord =
    card?.canGuessWord ??
    (game.phase === "voting" &&
      voteNumber === 1 &&
      card?.isChameleon &&
      !card?.guessSubmitted);

  const eliminatedPlayerIds =
    Array.isArray(
      game.eliminatedPlayerIds
    )
      ? game.eliminatedPlayerIds
      : [];

  const eligibleVoters =
    game.players.filter(
      (player: any) =>
        !eliminatedPlayerIds.includes(
          player.id
        )
    );

  const eligibleVoteTargets =
    eligibleVoters.filter(
      (player: any) =>
        player.id !== playerId
    );

  function playerName(
    id: string | null
  ) {
    if (!id) {
      return "No one";
    }

    return (
      game.players.find(
        (player: any) =>
          player.id === id
      )?.name || "Unknown player"
    );
  }

  // ============================================================
  // SHARED — PLAYERS
  // ============================================================

  function Players({
    kickable = false,
  }: {
    kickable?: boolean;
  }) {
    return (
      <section>
        <div
          className={
            styles[
              "section-heading"
            ]
          }
        >
          <h3>
            Players
          </h3>

          <span>
            {
              game.players.length
            }{" "}
            joined
          </span>
        </div>

        <div
          className={
            styles.players
          }
        >
          {game.players.map(
            (
              player: any
            ) => (
              <div
                className={
                  styles.player
                }
                key={
                  player.id
                }
              >
                <span
                  className={
                    styles.dot
                  }
                />

                <span
                  className={
                    styles[
                      "player-name"
                    ]
                  }
                >
                  {
                    player.name
                  }

                  {player.id === playerId && " (you)"}
                  {player.connected===false && " (offline)"}
                </span>

                <span
                  className={
                    styles[
                      "player-score"
                    ]
                  }
                >
                  {
                    player.score
                  }{" "}
                  pts
                </span>

                {player.isHost && (
                  <span
                    className={
                      styles.tag
                    }
                  >
                    host
                  </span>
                )}

                {isHost && game.phase==='voting' && player.connected===false && !eliminatedPlayerIds.includes(player.id) && !game.skippedVoterIds?.includes(player.id) && (
                  <button className={styles.kick} disabled={loading} onClick={()=>{if(window.confirm(`Skip missing votes/guess from ${player.name} for this ballot?`))void act('skipPlayer',{playerId:player.id});}}>Skip</button>
                )}
                {kickable &&
                  isHost &&
                  !player.isHost && (
                    <button
                      className={
                        styles.kick
                      }
                      disabled={
                        loading
                      }
                      onClick={() =>
                        kickPlayer(
                          player.id
                        )
                      }
                    >
                      Kick
                    </button>
                  )}
              </div>
            )
          )}
        </div>
      </section>
    );
  }

  // ============================================================
  // SHARED — SCORING RULES
  // ============================================================

  function ScoreRules() {
    return (
      <section>
        <h3>
          Points
        </h3>

        <div
          className={
            styles[
              "score-rules"
            ]
          }
        >
          {SCORE_FIELDS.map(
            ([
              key,
              label,
            ]) => (
              <div
                className={
                  styles[
                    "score-rule"
                  ]
                }
                key={key}
              >
                <span>
                  {label}
                </span>

                <strong>
                  {scoreText(
                    game.settings
                      .scoring[
                      key
                    ]
                  )}
                </strong>
              </div>
            )
          )}
        </div>
      </section>
    );
  }

  // ============================================================
  // VIEW 2 — LOBBY
  // ============================================================

  if (
    game.phase ===
    "lobby"
  ) {
    return (
      <div
        className={
          styles.chameleon
        }
      >
        <main
          className={`${styles.panel} ${styles.wide}`}
        >
          <RoomTools session={session} status={status} onLeave={leaveGame} phase={game?.phase||'connecting'} />
          <header
            className={
              styles[
                "game-header"
              ]
            }
          >
            <div>
              <small>
                ROOM
              </small>

              <h2>
                {
                  game.roomId
                }
              </h2>

              {isHost && (
                <button
                  type="button"
                  onClick={
                    restartGame
                  }
                  disabled={
                    loading
                  }
                >
                  Restart game
                </button>
              )}
            </div>

            <div>
              <button
                onClick={
                  refresh
                }
              >
                Refresh
              </button>

              <button
                onClick={
                  leaveGame
                }
              >
                Leave
              </button>
            </div>
          </header>

          <Players
            kickable
          />

          {isHost ? (
            <>
              <button
                className={`${styles.primary} ${styles.big}`}
                disabled={
                  loading
                }
                onClick={
                  startRound
                }
              >
                Start game
              </button>

              <Popup title="Game settings" buttonText="Game settings" dismissText="Cancel">{close=><GameSettingsForm settings={game.settings} topics={Object.keys(TOPICS)} scoreFields={SCORE_FIELDS} playerCount={game.players.length} save={updateSettings} close={close}/>}</Popup>
            </>
          ) : (
            <>
              <section
                className={
                  styles[
                    "topic-box"
                  ]
                }
              >
                <small>
                  CURRENT TOPIC
                </small>

                <h1>
                  {
                    game.settings
                      .topic
                  }
                </h1>
              </section>

              <Popup title="Points" buttonText="Points"><ScoreRules /></Popup>
            </>
          )}

          {error && (
            <div
              className={
                styles.error
              }
            >
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }

  // ============================================================
  // VIEW 3 — PLAYING
  // ============================================================

  if (
    game.phase ===
    "playing"
  ) {
    return (
      <div
        className={
          styles.chameleon
        }
      >
        <main
          className={`${styles.panel} ${styles.wide}`}
        >
          <RoomTools session={session} status={status} onLeave={leaveGame} phase={game?.phase||'connecting'} />
          <header
            className={
              styles[
                "game-header"
              ]
            }
          >
            <div>
              <small>
                ROUND{" "}
                {
                  game.round
                }
              </small>

              <h2>
                {
                  game.settings
                    .topic
                }
              </h2>
            </div>

            <button
              onClick={
                refresh
              }
            >
              Refresh
            </button>
          </header>

          {!card ? (
            <section
              className={
                styles[
                  "role-card"
                ]
              }
            >
              <h2>
                Loading your role…
              </h2>
            </section>
          ) : card.isChameleon ? (
            <section
              className={`${styles["role-card"]} ${styles["chameleon-card"]}`}
            >
              <small>
                YOUR ROLE
              </small>

              <h1>
                You are the
                Chameleon
              </h1>

              <p>
                Figure out the
                secret word
                without getting
                caught.
              </p>
            </section>
          ) : (
            <section
              className={`${styles["role-card"]} ${styles["word-card"]}`}
            >
              <small>
                SECRET WORD
              </small>

              <h1>
                {card.word}
              </h1>
            </section>
          )}

          <section>
            <h3>
              Possible words
            </h3>

            <div
              className={
                styles.options
              }
            >
              {(game.options as string[] | undefined)?.map(
                option => (
                  <div
                    key={
                      option
                    }
                    className={
                      card &&
                      !card.isChameleon &&
                      card.word ===
                        option
                        ? `${styles.option} ${styles.selected}`
                        : styles.option
                    }
                  >
                    {
                      option
                    }
                  </div>
                )
              )}
            </div>
          </section>

          {isHost && (
            <button
              className={`${styles.primary} ${styles.big}`}
              disabled={
                loading
              }
              onClick={
                openVoting
              }
            >
              Vote
            </button>
          )}

          {error && (
            <div
              className={
                styles.error
              }
            >
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }

  // ============================================================
  // VIEW 4 — VOTING
  // ============================================================

  if (
    game.phase ===
    "voting"
  ) {
    return (
      <div
        className={
          styles.chameleon
        }
      >
        <main
          className={`${styles.panel} ${styles.wide}`}
        >
          <RoomTools session={session} status={status} onLeave={leaveGame} phase={game?.phase||'connecting'} />
          <header
            className={
              styles[
                "game-header"
              ]
            }
          >
            <div>
              <small>
                ROUND{" "}
                {
                  game.round
                }
              </small>

              <h2>
                Vote{" "}
                {voteNumber}
              </h2>
            </div>

            <span>
              {
                game
                  .votedPlayerIds
                  .length
              }
              /
              {
                (game.eligibleVoterCount ?? eligibleVoters.length)
              }{" "}
              voted
            </span>
          </header>

          {canVote ? (
            <section>
              <h3>
                Who is the Chameleon?
              </h3>

              {hasVoted ? (
                <div
                  className={
                    styles.submitted
                  }
                >
                  Vote submitted
                </div>
              ) : (
                <div
                  className={
                    styles[
                      "vote-grid"
                    ]
                  }
                >
                  {eligibleVoteTargets
                    .map(
                      (
                        player: any
                      ) => (
                        <button
                          key={
                            player.id
                          }
                          disabled={
                            loading
                          }
                          onClick={() =>
                            submitVote(
                              player.id
                            )
                          }
                        >
                          {
                            player.name
                          }
                        </button>
                      )
                    )}

                  <button
                    className={
                      styles.none
                    }
                    disabled={
                      loading
                    }
                    onClick={() =>
                      submitVote(
                        NONE
                      )
                    }
                  >
                    {game.settings
                      .allowZeroChameleons
                      ? "No one"
                      : "No one / abstain"}
                  </button>
                </div>
              )}
            </section>
          ) : card?.voteSkipped ? <p className={styles.muted}>Your vote was skipped by the host.</p> : card?.isEliminated ? (
            <div
              className={
                styles[
                  "eliminated-notice"
                ]
              }
            >
              You are out of the
              remaining votes.
            </div>
          ) : null}

          {card?.isChameleon &&
            voteNumber === 1 &&
            (canGuessWord ||
              card.guessSubmitted) && (
            <section
              className={
                styles[
                  "guess-box"
                ]
              }
            >
              <h3>
                Guess the secret
                word
              </h3>

              <p
                className={
                  styles.muted
                }
              >
                Submit a guess before the first ballot closes. Your guess stays hidden until the reveal.
              </p>

              {card.guessSubmitted ? (
                <div
                  className={
                    styles.submitted
                  }
                >
                  Guess submitted
                </div>
              ) : canGuessWord ? (
                <div
                  className={
                    styles[
                      "guess-buttons"
                    ]
                  }
                >
                  {(game.options as string[] | undefined)?.map(
                    option => (
                      <button
                        key={
                          option
                        }
                        disabled={
                          loading
                        }
                        onClick={() =>
                          submitGuess(
                            option
                          )
                        }
                      >
                        {
                          option
                        }
                      </button>
                    )
                  )}
                </div>
              ) : null}
            </section>
          )}

          <Players />

          {isHost && (
            <button
              onClick={
                revealRound
              }
              disabled={
                loading ||
                !game.allVotesSubmitted
              }
            >
              {game.allVotesSubmitted
                ? "Reveal"
                : `Waiting for votes / guesses (${game.votedPlayerIds.length}/${game.eligibleVoterCount ?? eligibleVoters.length})`}
            </button>
          )}

          {error && (
            <div
              className={
                styles.error
              }
            >
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }

  // ============================================================
  // VIEW 5 — RESULT BETWEEN VOTES
  // ============================================================

  if (
    game.phase ===
    "voteResult"
  ) {
    const voteResult =
      game.voteResult;

    const tiedNames =
      (voteResult
        ?.tiedChoiceIds || [])
        .map((id: string) =>
          id === NONE
            ? "No one"
            : playerName(id)
        )
        .join(", ");

    const caughtChameleons =
      game.players.filter(
        (player: any) =>
          game.caughtChameleonIds?.includes(
            player.id
          )
      );

    const resultVotes =
      voteResult?.votes || {};

    const resultVoters =
      game.players.filter(
        (player: any) =>
          Object.prototype.hasOwnProperty.call(
            resultVotes,
            player.id
          )
      );

    return (
      <div
        className={
          styles.chameleon
        }
      >
        <main
          className={`${styles.panel} ${styles.wide}`}
        >
          <RoomTools session={session} status={status} onLeave={leaveGame} phase={game?.phase||'connecting'} />
          <header
            className={
              styles[
                "game-header"
              ]
            }
          >
            <div>
              <small>
                VOTE{" "}
                {voteResult
                  ?.voteNumber ||
                  game.voteNumber}
              </small>

              <h2>
                Vote result
              </h2>
            </div>

            <button
              onClick={refresh}
            >
              Refresh
            </button>
          </header>

          <section
            className={`${styles["result-hero"]} ${
              voteResult
                ?.selectedWasChameleon
                ? styles[
                    "found-result"
                  ]
                : ""
            }`}
          >
            {voteResult?.tied ? (
              <>
                <small>
                  TIE
                </small>

                <h1>
                  Vote again
                </h1>

                <p>
                  Tied: {tiedNames}. No one is eliminated.
                </p>
              </>
            ) : voteResult
                ?.selectedWasChameleon ? (
              <>
                <small>
                  CHAMELEON FOUND
                </small>

                <h1>
                  {playerName(
                    voteResult.selectedPlayerId
                  )}
                </h1>

                <p>
                  {voteResult.anotherChameleonExists
                    ? "Another Chameleon is still hiding."
                    : "There are no more Chameleons hiding."}
                </p>
              </>
            ) : (
              <>
                <small>
                  NOT A CHAMELEON
                </small>

                <h1>
                  {playerName(
                    voteResult?.selectedPlayerId ||
                      null
                  )}
                </h1>

                <p>
                  Continue to the
                  next vote.
                </p>
              </>
            )}
          </section>

          <section>
            <h3>
              Chameleons caught so
              far
            </h3>

            <div
              className={
                styles[
                  "caught-summary"
                ]
              }
            >
              {caughtChameleons.length >
              0
                ? caughtChameleons
                    .map(
                      (
                        player: any
                      ) =>
                        player.name
                    )
                    .join(", ")
                : "None"}
            </div>
          </section>

          <section>
            <h3>
              Who voted for whom
            </h3>

            <div
              className={
                styles[
                  "results-list"
                ]
              }
            >
              {resultVoters.map(
                (voter: any) => {
                  const choice =
                    resultVotes[
                      voter.id
                    ];

                  return (
                    <div
                      className={
                        styles[
                          "result-row"
                        ]
                      }
                      key={voter.id}
                    >
                      <span>
                        {voter.name}
                      </span>

                      <span>
                        →{" "}
                        {choice === NONE
                          ? "No one"
                          : playerName(
                              choice
                            )}
                      </span>
                    </div>
                  );
                }
              )}
            </div>
          </section>

          <Players />

          {isHost &&
            voteResult
              ?.moreVotesRequired && (
              <button
                className={`${styles.primary} ${styles.big}`}
                disabled={loading}
                onClick={openVoting}
              >
                {voteResult.tied
                  ? "Vote again"
                  : `Start vote ${voteResult.nextVoteNumber}`}
              </button>
            )}

          {!isHost &&
            voteResult
              ?.moreVotesRequired && (
              <p
                className={
                  styles.muted
                }
              >
                Waiting for the host
                to open the next vote…
              </p>
            )}

          {error && (
            <div
              className={
                styles.error
              }
            >
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }

  // ============================================================
  // VIEW 6 — RESULTS
  // ============================================================

  if (
    game.phase ===
    "revealed"
  ) {
    const reveal =
      game.reveal;

    const voteHistory =
      Array.isArray(
        reveal.voteHistory
      ) &&
      reveal.voteHistory.length >
        0
        ? reveal.voteHistory
        : [
            {
              voteNumber: 1,
              votes:
                reveal.votes ||
                {},
            },
          ];

    const chameleons =
      game.players.filter(
        (
          player: any
        ) =>
          reveal.chameleonIds
            .includes(
              player.id
            )
      );

    return (
      <div
        className={
          styles.chameleon
        }
      >
        <main
          className={`${styles.panel} ${styles.wide}`}
        >
          <RoomTools session={session} status={status} onLeave={leaveGame} phase={game?.phase||'connecting'} />
          <header
            className={
              styles[
                "game-header"
              ]
            }
          >
            <div>
              <small>
                ROUND{" "}
                {
                  game.round
                }
              </small>

              <h2>
                Results
              </h2>
            </div>
          </header>

          <section
            className={
              styles[
                "result-hero"
              ]
            }
          >
            {chameleons.length ===
            0 ? (
              <>
                <small>
                  THE TWIST
                </small>

                <h1>
                  There was no
                  Chameleon
                </h1>
              </>
            ) : (
              <>
                <small>
                  CHAMELEON
                  {chameleons.length >
                  1
                    ? "S"
                    : ""}
                </small>

                <h1>
                  {chameleons
                    .map(
                      (
                        player: any
                      ) =>
                        player.name
                    )
                    .join(", ")}
                </h1>
              </>
            )}

            <p>
              The word was{" "}
              <strong>
                {
                  reveal.word
                }
              </strong>
            </p>
          </section>

          <section>
            <h3>
              Voting history
            </h3>

            {voteHistory.map(
              (
                ballot: any,
                index: number
              ) => (
                <div
                  className={
                    styles[
                      "ballot-result"
                    ]
                  }
                  key={`${ballot.voteNumber || index + 1}-${index}`}
                >
                  <div
                    className={
                      styles[
                        "ballot-heading"
                      ]
                    }
                  >
                    <strong>
                      Vote{" "}
                      {ballot.voteNumber ||
                        index + 1}
                      {ballot.tied
                        ? " — tie"
                        : ""}
                    </strong>

                    {!ballot.tied &&
                      ballot.selectedPlayerId && (
                        <span>
                          {playerName(
                            ballot.selectedPlayerId
                          )}
                          {ballot.selectedWasChameleon
                            ? ballot.anotherChameleonExists
                              ? " was a Chameleon; another is still hiding"
                              : " was a Chameleon; no more are hiding"
                            : " was not a Chameleon"}
                        </span>
                      )}

                    {!ballot.tied &&
                      !ballot.selectedPlayerId && (
                        <span>
                          No one selected
                        </span>
                      )}
                  </div>

                  <div
                    className={
                      styles[
                        "results-list"
                      ]
                    }
                  >
                    {game.players.map(
                      (
                        voter: any
                      ) => {
                        const choice =
                          ballot.votes?.[
                            voter.id
                          ];

                        const wasCounted =
                          !ballot.countedVotes ||
                          Object.prototype.hasOwnProperty.call(
                            ballot.countedVotes,
                            voter.id
                          );

                        return (
                          <div
                            className={
                              styles[
                                "result-row"
                              ]
                            }
                            key={
                              voter.id
                            }
                          >
                            <span>
                              {
                                voter.name
                              }
                            </span>

                            <span>
                              →{" "}

                              {choice ===
                              NONE
                                ? "No one"
                                : choice
                                  ? playerName(
                                      choice
                                    )
                                  : "No vote"}

                              {!wasCounted &&
                                " (not counted)"}
                            </span>
                          </div>
                        );
                      }
                    )}
                  </div>
                </div>
              )
            )}
          </section>

          {chameleons.length >
            0 && (
            <section>
              <h3>
                Chameleon
                guesses
              </h3>

              <div
                className={
                  styles[
                    "results-list"
                  ]
                }
              >
                {chameleons.map(
                  (
                    player: any
                  ) => {
                    const guess =
                      reveal
                        .wordGuesses[
                        player.id
                      ];

                    const correct =
                      guess ===
                      reveal.word;

                    return (
                      <div
                        className={
                          styles[
                            "result-row"
                          ]
                        }
                        key={
                          player.id
                        }
                      >
                        <span>
                          {
                            player.name
                          }
                        </span>

                        <strong>
                          {guess ||
                            "No guess"}

                          {guess &&
                            (correct
                              ? " ✓"
                              : " ✕")}
                        </strong>
                      </div>
                    );
                  }
                )}
              </div>
            </section>
          )}

          <section>
            <h3>
              Scores
            </h3>

            <div
              className={
                styles.scoreboard
              }
            >
              {[...game.players]
                .sort(
                  (
                    a: any,
                    b: any
                  ) =>
                    b.score -
                    a.score
                )
                .map(
                  (
                    player: any
                  ) => (
                    <div
                      className={
                        styles[
                          "scoreboard-row"
                        ]
                      }
                      key={
                        player.id
                      }
                    >
                      <strong>
                        {
                          player.name
                        }
                      </strong>

                      <span
                        className={
                          styles[
                            "round-score"
                          ]
                        }
                      >
                        {scoreText(
                          reveal
                            .roundScores[
                            player.id
                          ] || 0
                        )}{" "}
                        this round
                      </span>

                      <span
                        className={
                          styles[
                            "total-score"
                          ]
                        }
                      >
                        {
                          player.score
                        }{" "}
                        total
                      </span>
                    </div>
                  )
                )}
            </div>
          </section>

          {isHost && (
            <div
              className={
                styles[
                  "end-controls"
                ]
              }
            >
              <button
                className={`${styles.primary} ${styles.big}`}
                disabled={
                  loading
                }
                onClick={
                  newRound
                }
              >
                New round
              </button>

              <button
                disabled={
                  loading
                }
                onClick={
                  restartGame
                }
              >
                Restart game
                / reset scores
              </button>
            </div>
          )}

          {error && (
            <div
              className={
                styles.error
              }
            >
              {error}
            </div>
          )}
        </main>
      </div>
    );
  }

  // ============================================================
  // UNKNOWN STATE
  // ============================================================

  return (
    <div
      className={
        styles.chameleon
      }
    >
      <main
        className={
          styles.panel
        }
      >
        <RoomTools session={session} status={status} onLeave={leaveGame} phase={game?.phase||'connecting'} />
        <h2>
          Unknown game state
        </h2>

        <p>
          {game.phase}
        </p>

        <button
          onClick={
            refresh
          }
        >
          Refresh
        </button>

        <button
          onClick={
            leaveGame
          }
        >
          Leave
        </button>

        {error && (
          <div
            className={
              styles.error
            }
          >
            {error}
          </div>
        )}
      </main>
    </div>
  );
}
