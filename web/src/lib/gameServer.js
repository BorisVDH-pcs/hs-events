import { createContext, useContext } from 'react';
import {
  evidenceSourcesFor, gameAwards, regionsReplay, tileMark, tileMarks, teamRosters,
} from './supabase.js';
import { signedUrls, uploadEvidence } from './evidence.js';

/**
 * What the pieces of a game's screen ask the server for by themselves, rather
 * than being handed it. The real calls, unless something above them provides
 * others: a practice game (lib/practice.js) answers all of these itself.
 *
 * A new call made from inside a game's screen belongs in this list, and in the
 * practice game's own.
 */
export const LIVE_SERVER = {
  uploadEvidence, signedUrls, evidenceSourcesFor, tileMarks, tileMark, gameAwards, regionsReplay, teamRosters,
};

export const GameServerContext = createContext(LIVE_SERVER);
export const useGameServer = () => useContext(GameServerContext);
