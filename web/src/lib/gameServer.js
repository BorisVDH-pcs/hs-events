import { createContext, useContext } from 'react';
import {
  claimTile, evidenceSourcesFor, fireTile, gameAwards, openBingoTile, placeFleet, regionsReplay, regionsXp, regionsXpUpdateMe, renameTeam,
  settleBingo, snakesOpenTile, snakesRoll, snakesSpendRollback, spendPetJar, teamRosters, tileMark, tileMarks,
} from './supabase.js';
import { signedUrls, tradePet, uploadEvidence } from './evidence.js';
import { gameHistory, replayEvents, subscribeToGameEvents } from './gameEvents.js';
import { uploadPetJar } from './petJar.js';

/**
 * What the pieces of a game's screen ask the server for by themselves, rather
 * than being handed it. The real calls, unless something above them provides
 * others: a practice game (lib/practice.js) answers the ones its screens use, and
 * refuses the rest (components/practice/PracticeFrame.jsx).
 *
 * A new call made from inside a game's screen belongs in this list, and in that
 * game's practice game.
 */
export const LIVE_SERVER = {
  // any game
  uploadEvidence, signedUrls, evidenceSourcesFor, tileMarks, tileMark, gameAwards, teamRosters, renameTeam,
  regionsReplay, regionsXp, regionsXpUpdateMe, replayEvents,
  openBingoTile, settleBingo,
  snakesRoll, snakesOpenTile, snakesSpendRollback, tradePet,
  // battleships
  placeFleet, claimTile, fireTile, uploadPetJar, spendPetJar, gameHistory, watchGame: subscribeToGameEvents,
};

export const GameServerContext = createContext(LIVE_SERVER);
export const useGameServer = () => useContext(GameServerContext);
