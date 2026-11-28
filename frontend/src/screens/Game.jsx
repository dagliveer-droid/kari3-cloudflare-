import { useEffect, useState, useRef } from "react";
import { socket } from "../socket";
import Card from "../components/Card";
import BidOverlay from "../components/overlays/BidOverlay";
import TrumpOverlay from "../components/overlays/TrumpOverlay";
import PartnerOverlay from "../components/overlays/PartnerOverlay";
import GameOverOverlay from "../components/overlays/GameOverOverlay";
import PillButton from "../components/ui/PillButton";
import StatusBadge from "../components/ui/StatusBadge";
import PlayerBadge from "../components/ui/PlayerBadge";
import { SUIT_NAMES, formatCard } from "../constants";
import { initAudio, playUiSound } from "../audio";
import { preloadCards } from "../preloadCards";

const TRICK_ROTATIONS = [-5.5, 2.5, -2, 5.5, -4, 3.5, -3, 4.5, -1.5, 3, -4.5];

export default function Game({ roomCode, myId, myName, state, myHand, onLeaveRoom, onOpenRules }) {
  const [selectedCard, setSelectedCard] = useState(null);
  const [selectedCardIdx, setSelectedCardIdx] = useState(null);
  const [trickCards, setTrickCards] = useState([]);
  const [countdown, setCountdown] = useState(null);
  const [log, setLog] = useState([]);
  const [playingAtRevision, setPlayingAtRevision] = useState(null);
  const [reconnectedToast, setReconnectedToast] = useState(false);
  const trickTimeoutRef = useRef(null);
  const toastTimerRef = useRef(null);
  const prevPausedRef = useRef(Boolean(state.paused));
  const isPlayingCard = playingAtRevision !== null && playingAtRevision === state.revision;

  useEffect(() => {
    preloadCards();
  }, []);

  function addLog(message) {
    setLog(prev => [...prev.slice(-4), message]);
  }

  useEffect(() => {
    const handleSelectTrump = () => {
      initAudio();
      playUiSound("trump");
    };

    const handleSelectPartners = () => initAudio();
    const handlePartnersSet = () => {};

    const handleTrumpChosen = data => {
      const trumpName = data.trump ? SUIT_NAMES[data.trump] : "No Trump";
      addLog(`${data.name} chose ${trumpName}`);
      playUiSound("trump");
    };

    const handleCardPlayed = data => {
      if (trickTimeoutRef.current) {
        clearTimeout(trickTimeoutRef.current);
        trickTimeoutRef.current = null;
      }
      setTrickCards(data.trick);
      playUiSound("card");
    };

    const handleTrickResolved = data => {
      addLog(`${data.winnerName} wins the trick (+${data.points})`);
      playUiSound("trick");
      if (trickTimeoutRef.current) {
        clearTimeout(trickTimeoutRef.current);
      }
      trickTimeoutRef.current = setTimeout(() => {
        setTrickCards([]);
        trickTimeoutRef.current = null;
      }, 1400);
    };

    const handlePartnerRevealed = data => {
      const extra = data.totalNeeded > 1 ? ` (${data.revealedSoFar}/${data.totalNeeded})` : "";
      addLog(`${data.name} revealed as partner${extra}`);
      playUiSound("partner");
      if (data.allPartnersRevealed) addLog("All partners have been revealed");
    };

    const handleBidPlaced = data => {
      addLog(`${data.name} bid ${data.bid}`);
      playUiSound("bid");
    };

    const handleBidPassed = data => addLog(`${data.name} passed`);

    const handlePlayerLeft = data => {
      addLog(data.disconnected ? `${data.name} disconnected` : `${data.name} left`);
    };

    const handleViewingCountdown = ({ seconds }) => setCountdown(seconds);
    const handleGameOver = () => playUiSound("gameover");
    const handleRoomStateToast = next => {
      if (prevPausedRef.current && !next.paused && next.phase !== "waiting" && next.phase !== "gameover") {
        setReconnectedToast(true);
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setReconnectedToast(false), 2600);
      }
      prevPausedRef.current = Boolean(next.paused);
    };

    socket.on("select_trump", handleSelectTrump);
    socket.on("select_partners", handleSelectPartners);
    socket.on("partners_set", handlePartnersSet);
    socket.on("trump_chosen", handleTrumpChosen);
    socket.on("card_played", handleCardPlayed);
    socket.on("trick_resolved", handleTrickResolved);
    socket.on("partner_revealed", handlePartnerRevealed);
    socket.on("bid_placed", handleBidPlaced);
    socket.on("bid_passed", handleBidPassed);
    socket.on("player_left", handlePlayerLeft);
    socket.on("viewing_countdown", handleViewingCountdown);
    socket.on("game_over", handleGameOver);
    socket.on("room_state", handleRoomStateToast);

    return () => {
      if (trickTimeoutRef.current) {
        clearTimeout(trickTimeoutRef.current);
        trickTimeoutRef.current = null;
      }
      clearTimeout(toastTimerRef.current);
      socket.off("select_trump", handleSelectTrump);
      socket.off("select_partners", handleSelectPartners);
      socket.off("partners_set", handlePartnersSet);
      socket.off("trump_chosen", handleTrumpChosen);
      socket.off("card_played", handleCardPlayed);
      socket.off("trick_resolved", handleTrickResolved);
      socket.off("partner_revealed", handlePartnerRevealed);
      socket.off("bid_placed", handleBidPlaced);
      socket.off("bid_passed", handleBidPassed);
      socket.off("player_left", handlePlayerLeft);
      socket.off("viewing_countdown", handleViewingCountdown);
      socket.off("game_over", handleGameOver);
      socket.off("room_state", handleRoomStateToast);
    };
  }, []);

  function handleCardClick(card, idx) {
    if (isPlayingCard || !isMyTurn) return;
    initAudio();
    if (selectedCard === card && selectedCardIdx === idx) {
      setPlayingAtRevision(state.revision ?? 0);
      socket.emit("play_card", { roomCode, card });
      setSelectedCard(null);
      setSelectedCardIdx(null);
      return;
    }
    setSelectedCard(card);
    setSelectedCardIdx(idx);
  }

  const isMyTurn = state.currentTurn === myId && state.phase === "playing" && !state.paused;
  const trump = state.trump ? SUIT_NAMES[state.trump] : state.phase === "playing" ? "No Trump" : "—";
  const otherPlayers = (state.players || []).filter(player => player.id !== myId);
  const isSelectedCardValid = selectedCardIdx !== null && myHand[selectedCardIdx] === selectedCard;
  const showTrump = state.phase === "trump" && state.highestBidder === myId;
  const showPartner = state.phase === "partner" && state.highestBidder === myId;
  const partnerInfo = {
    count: state.config?.partners || 1,
    decks: state.config?.decks || 1,
  };

  const bidderNameVal = state.highestBidder
    ? (state.players?.find(p => p.id === state.highestBidder)?.name || "—")
    : "—";

  const hudItems = [
    { label: "Room", value: roomCode },
    { label: "Bidder", value: bidderNameVal },
    { label: "Bid", value: state.highestBid || "—" },
    { label: "Trump", value: trump },
    { label: "Phase", value: state.phase || "—" },
  ];

  const partnerTrackers = Object.entries(state.partnerCardTracker || {});

  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "0.75rem",
        paddingBottom: state.phase === "bidding" ? "7.5rem" : "1rem",
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
        maxWidth: "1260px",
        margin: "0 auto",
      }}
    >
      {/* Top HUD Bar */}
      <header
        className="kaari-surface"
        style={{
          borderRadius: "24px",
          padding: "0.7rem 1rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
          <span
            className="kaari-brand-title"
            style={{ fontSize: "1.1rem", letterSpacing: "0.14em", marginRight: "0.35rem", color: "var(--kaari-gold)" }}
          >
            KAARI 3
          </span>

          {hudItems.map(item => (
            <div
              key={item.label}
              style={{
                padding: "0.35rem 0.7rem",
                borderRadius: "14px",
                background: "rgba(28, 10, 16, 0.75)",
                border: "1px solid rgba(212, 175, 55, 0.2)",
                display: "flex",
                alignItems: "baseline",
                gap: "0.4rem",
              }}
            >
              <span style={{ fontSize: "0.66rem", color: "var(--kaari-muted)", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>
                {item.label}
              </span>
              <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--kaari-ivory)", textTransform: item.label === "Phase" ? "capitalize" : "none" }}>
                {item.value}
              </span>
            </div>
          ))}

          {partnerTrackers.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.45rem",
                padding: "0.28rem 0.65rem",
                borderRadius: "14px",
                background: "rgba(212, 175, 55, 0.1)",
                border: "1px solid rgba(212, 175, 55, 0.3)",
              }}
            >
              <span style={{ fontSize: "0.68rem", color: "var(--kaari-champagne)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Partners
              </span>
              {partnerTrackers.map(([card, tracker]) => (
                <span
                  key={card}
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    padding: "0.15rem 0.5rem",
                    borderRadius: "999px",
                    background: tracker.revealed >= tracker.needed ? "rgba(111, 168, 132, 0.25)" : "rgba(250, 244, 234, 0.12)",
                    color: tracker.revealed >= tracker.needed ? "#A7DFBA" : "var(--kaari-ivory)",
                  }}
                >
                  {formatCard(card)} {tracker.revealed}/{tracker.needed}
                </span>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <StatusBadge
            tone={isMyTurn ? "terracotta" : state.paused ? "terracotta" : "muted"}
            className={isMyTurn ? "kaari-turn-halo" : ""}
            style={{ padding: "0.42rem 0.85rem", fontSize: "0.8rem" }}
          >
            {isMyTurn ? "Your turn" : state.paused ? "Paused" : "Waiting"}
          </StatusBadge>

          {state.hostId === myId && !state.gameOver && (
            <PillButton
              variant="danger"
              onClick={() => {
                if (window.confirm("Are you sure you want to end this game for everyone at the table?")) {
                  socket.emit("end_game", { roomCode });
                }
              }}
              style={{ minHeight: "36px", padding: "0.35rem 0.85rem", fontSize: "0.78rem" }}
            >
              End Game
            </PillButton>
          )}

          <PillButton
            variant="ghost"
            onClick={onOpenRules}
            style={{ minHeight: "36px", padding: "0.35rem 0.85rem", fontSize: "0.78rem" }}
          >
            📖 Rules
          </PillButton>

          <PillButton
            variant="danger"
            onClick={() => {
              if (window.confirm("Are you sure you want to leave the active game?")) {
                onLeaveRoom();
              }
            }}
            style={{ minHeight: "36px", padding: "0.35rem 0.85rem", fontSize: "0.78rem" }}
          >
            Exit
          </PillButton>
        </div>
      </header>

      {state.phase === "viewing" && (
        <div
          className="kaari-surface kaari-fade-up"
          style={{
            borderRadius: "20px",
            padding: "0.75rem 1.1rem",
            textAlign: "center",
            fontWeight: 700,
            fontSize: "0.95rem",
            color: "var(--kaari-ivory)",
          }}
        >
          Study your cards. Bidding opens in{" "}
          <span style={{ color: "var(--kaari-gold)", fontFamily: "var(--kaari-font-display)", fontSize: "1.15rem" }}>
            {countdown !== null ? `${countdown}s` : "..."}
          </span>
        </div>
      )}

      {reconnectedToast && (
        <div
          role="status"
          className="kaari-fade-up"
          style={{
            borderRadius: "16px",
            padding: "0.6rem 1rem",
            textAlign: "center",
            background: "rgba(111, 168, 132, 0.2)",
            border: "1px solid rgba(111, 168, 132, 0.45)",
            color: "#A7DFBA",
            fontWeight: 700,
            fontSize: "0.88rem",
          }}
        >
          All players reconnected — table resumed
        </div>
      )}

      {state.paused && (
        <div
          role="alert"
          className="kaari-surface kaari-fade-up"
          style={{
            borderRadius: "24px",
            padding: "1rem 1.25rem",
            borderColor: "rgba(224, 109, 83, 0.55)",
            textAlign: "center",
            display: "grid",
            gap: "0.7rem",
          }}
        >
          <div style={{ color: "#FFB3A2", fontWeight: 700, fontSize: "0.96rem" }}>
            {state.pauseReason || "Game is paused while a player reconnects"}
          </div>
          {state.hostId === myId && !state.gameOver && (
            <div style={{ display: "flex", justifyContent: "center", gap: "0.55rem", flexWrap: "wrap" }}>
              {(state.players || [])
                .filter(p => p.connected === false)
                .map(p => (
                  <PillButton
                    key={p.id}
                    variant="danger"
                    onClick={() => {
                      if (
                        window.confirm(
                          `End this game, kick ${p.name}, and return everyone to a new waiting room?`
                        )
                      ) {
                        socket.emit("end_game_and_remove_player", {
                          roomCode,
                          targetPlayerId: p.id,
                        });
                      }
                    }}
                    style={{ minHeight: "38px", padding: "0.4rem 0.95rem", fontSize: "0.8rem" }}
                  >
                    Kick {p.name} &amp; New Lobby
                  </PillButton>
                ))}
            </div>
          )}
        </div>
      )}

      {state.phase === "bidding" && (
        <BidOverlay
          key={`${state.currentBidder}-${state.highestBid}-${state.revision}`}
          state={state}
          roomCode={roomCode}
          myId={myId}
        />
      )}
      {showTrump && state.highestBidder === myId && <TrumpOverlay roomCode={roomCode} />}
      {showPartner && state.highestBidder === myId && (
        <PartnerOverlay roomCode={roomCode} partnerCount={partnerInfo.count} maxDecks={partnerInfo.decks} />
      )}
      {state.gameOver && state.gameResult && (
        <GameOverOverlay
          result={state.gameResult}
          roomCode={roomCode}
          isHost={Boolean(myId && state.hostId === myId)}
          hostName={state.players?.find(player => player.id === state.hostId)?.name || "Host"}
          onLeaveRoom={onLeaveRoom}
        />
      )}

      {/* Velvet Oval Table Arena */}
      <section
        className={`kaari-arena ${state.paused ? "kaari-arena-paused" : ""}`}
        style={{
          padding: "clamp(1.1rem, 3vw, 2rem)",
          display: "grid",
          gap: "1.15rem",
          minHeight: "360px",
          alignContent: "space-between",
        }}
      >
        {/* Faint center suit watermark */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            pointerEvents: "none",
            fontSize: "clamp(4rem, 12vw, 7rem)",
            letterSpacing: "0.35em",
            color: "rgba(212, 175, 55, 0.045)",
            userSelect: "none",
          }}
        >
          ♠ ♥ ♣ ♦
        </div>

        {/* Other Players Ring / Grid */}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            display: "flex",
            flexWrap: "wrap",
            gap: "0.6rem",
            justifyContent: "center",
          }}
        >
          {otherPlayers.map(player => {
            const isActive = state.currentTurn === player.id && state.phase === "playing" && !state.paused;
            const isPartner = state.revealedPartners?.includes(player.id);
            const isBidder = state.highestBidder === player.id;
            const revealedCard = state.revealedPartnerCards?.[player.id];
            const partnerText = isPartner ? (revealedCard ? `Partner (${formatCard(revealedCard)})` : "Partner") : null;

            return (
              <PlayerBadge
                key={player.id}
                compact
                name={player.name}
                isHost={player.id === state.hostId}
                connected={player.connected !== false}
                isActive={isActive}
                isBidder={isBidder}
                partnerText={partnerText}
                score={state.scores?.[player.id] || 0}
              />
            );
          })}
        </div>

        {/* Center Trick Area */}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "0.85rem",
            minHeight: "155px",
            padding: "0.75rem 0.5rem",
          }}
        >
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center" }}>
            <StatusBadge tone="emerald" style={{ padding: "0.38rem 0.9rem", fontSize: "0.82rem" }}>
              Bid Team <strong>{state.teamScores?.bidTeam || 0}</strong> / {state.highestBid || "—"}
            </StatusBadge>
            <StatusBadge tone="terracotta" style={{ padding: "0.38rem 0.9rem", fontSize: "0.82rem" }}>
              Opp Team <strong>{state.teamScores?.oppTeam || 0}</strong>
            </StatusBadge>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.65rem",
              justifyContent: "center",
              alignItems: "center",
              minHeight: "128px",
            }}
          >
            {trickCards.length > 0 ? (
              trickCards.map((play, index) => {
                const playerName = state.players?.find(player => player.id === play.player)?.name || "?";
                const rot = TRICK_ROTATIONS[index % TRICK_ROTATIONS.length];
                return (
                  <div
                    key={`${play.player}-${index}`}
                    className="kaari-fade-up"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: "0.4rem",
                      transform: `rotate(${rot}deg)`,
                    }}
                  >
                    <Card card={play.card} small disabled />
                    <span
                      style={{
                        fontSize: "0.74rem",
                        fontWeight: 700,
                        color: "var(--kaari-champagne)",
                        background: "rgba(28, 10, 16, 0.85)",
                        border: "1px solid rgba(212, 175, 55, 0.25)",
                        borderRadius: "999px",
                        padding: "0.15rem 0.55rem",
                        maxWidth: "100px",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {playerName}
                    </span>
                  </div>
                );
              })
            ) : (
              <div style={{ color: "var(--kaari-muted)", fontStyle: "italic", fontSize: "0.92rem" }}>
                {state.phase === "playing" ? "Play a card to start the trick" : "Waiting for the next phase"}
              </div>
            )}
          </div>
        </div>

        {/* Recent Table Log */}
        {log.length > 0 && (
          <div style={{ position: "relative", zIndex: 2, display: "flex", justifyContent: "center", gap: "0.45rem", flexWrap: "wrap" }}>
            {log.slice(-3).map((message, index) => (
              <span
                key={`${message}-${index}`}
                className="kaari-fade-up"
                style={{
                  borderRadius: "999px",
                  padding: "0.3rem 0.75rem",
                  background: "rgba(28, 10, 16, 0.76)",
                  border: "1px solid rgba(212, 175, 55, 0.18)",
                  color: "var(--kaari-muted)",
                  fontSize: "0.78rem",
                }}
              >
                {message}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Player Hand Dock */}
      <section
        className="kaari-surface"
        style={{
          borderRadius: "28px",
          padding: "1rem 1.2rem",
          display: "grid",
          gap: "0.5rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <span style={{ fontFamily: "var(--kaari-font-display)", fontSize: "1.25rem", fontWeight: 700, color: "var(--kaari-ivory)" }}>
              {myName || "You"}
            </span>
            <span style={{ color: "var(--kaari-champagne)", fontSize: "0.82rem", fontWeight: 600 }}>
              {state.scores?.[myId] || 0} pts · {myHand.length} cards
            </span>
            {state.highestBidder === myId && <StatusBadge tone="gold">Bidder</StatusBadge>}
            {state.revealedPartners?.includes(myId) && (
              <StatusBadge tone="emerald">
                {state.revealedPartnerCards?.[myId] ? `Partner (${formatCard(state.revealedPartnerCards[myId])})` : "Partner"}
              </StatusBadge>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            {isSelectedCardValid && isMyTurn && (
              <PillButton
                variant="gold"
                onClick={() => handleCardClick(selectedCard, selectedCardIdx)}
                style={{ minHeight: "36px", padding: "0.35rem 0.95rem", fontSize: "0.8rem" }}
              >
                Play {formatCard(selectedCard)}
              </PillButton>
            )}
            <StatusBadge tone={isMyTurn ? "terracotta" : "muted"}>
              {isMyTurn ? "Select a card" : "Hold"}
            </StatusBadge>
          </div>
        </div>

        <div className="kaari-hand-fan">
          {myHand.map((card, index) => {
            const center = (myHand.length - 1) / 2;
            const offset = index - center;
            const archRotate = myHand.length > 1 ? offset * 1.4 : 0;
            const archY = Math.abs(offset) * Math.abs(offset) * 0.45;
            return (
              <div
                key={`${card}-${index}`}
                className="kaari-hand-card-wrap"
                style={{
                  zIndex: index + 1,
                  transform: `translateY(${archY}px) rotate(${archRotate}deg)`,
                }}
              >
                <Card
                  card={card}
                  selected={isSelectedCardValid && selectedCard === card && selectedCardIdx === index}
                  disabled={!isMyTurn || isPlayingCard}
                  onClick={() => handleCardClick(card, index)}
                />
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
