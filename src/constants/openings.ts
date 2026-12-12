export const openingMap: Record<string, string> = {
  // King's Pawn (1. e4 e5)
  'e4 e5 Nf3 Nc6 Bc4 Bc5': 'Italian Game: Giuoco Piano',
  'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5': 'Italian Game: Fried Liver Attack',
  'e4 e5 Nf3 Nc6 Bc4 Nf6': 'Italian Game: Two Knights Defense',
  'e4 e5 Nf3 Nc6 Bc4 Bc5 b4': 'Italian Game: Evans Gambit',
  'e4 e5 Nf3 Nc6 Bc4': 'Italian Game',
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6': 'Ruy Lopez: Morphy Defense',
  'e4 e5 Nf3 Nc6 Bb5 Nf6': 'Ruy Lopez: Berlin Defense',
  'e4 e5 Nf3 Nc6 Bb5 a6': 'Ruy Lopez: Morphy Defense',
  'e4 e5 Nf3 Nc6 Bb5': 'Ruy Lopez',
  'e4 e5 Nf3 Nc6 d4': 'Scotch Game',
  'e4 e5 Nf3 Nc6 Nc3 Nf6': 'Four Knights Game',
  'e4 e5 Nc3': 'Vienna Game',
  'e4 e5 Bc4': "Bishop's Opening",
  'e4 e5 Nf3 d6': 'Philidor Defense',
  'e4 e5 Nf3 Nf6': "Petrov's Defense",
  'e4 e5 f4': "King's Gambit",

  // Sicilian Defense (1. e4 c5)
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6': 'Sicilian Defense: Najdorf',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6': 'Sicilian Defense: Dragon',
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4': 'Sicilian Defense: Open',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4': 'Sicilian Defense: Open',
  'e4 c5 c3': 'Sicilian Defense: Alapin',
  'e4 c5 Nc3': 'Closed Sicilian',
  'e4 c5 d4 cxd4 c3': 'Sicilian Defense: Smith-Morra Gambit',
  'e4 c5': 'Sicilian Defense',

  // French, Caro-Kann, Scandinavian & Semi-Open
  'e4 e6 d4 d5 e5': 'French Defense: Advance',
  'e4 e6 d4 d5 exd5': 'French Defense: Exchange',
  'e4 e6 d4 d5 Nc3 Bb4': 'French Defense: Winawer',
  'e4 e6 d4 d5 Nd2': 'French Defense: Tarrasch',
  'e4 e6': 'French Defense',
  'e4 c6 d4 d5 e5': 'Caro-Kann Defense: Advance',
  'e4 c6 d4 d5 exd5': 'Caro-Kann Defense: Exchange',
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5': 'Caro-Kann Defense: Classical',
  'e4 c6': 'Caro-Kann Defense',
  'e4 d5 exd5 Qxd5 Nc3': 'Scandinavian Defense: Main Line',
  'e4 d5 exd5 Nf6': 'Scandinavian Defense: Modern',
  'e4 d5': 'Scandinavian Defense',
  'e4 d6 d4 Nf6 Nc3 g6': 'Pirc Defense',
  'e4 g6': 'Modern Defense',
  'e4 Nf6': "Alekhine's Defense",
  'e4 Nc6': 'Nimzowitsch Defense',

  // Queen's Pawn (1. d4)
  'd4 d5 c4 e6 Nc3 Nf6': "Queen's Gambit Declined",
  'd4 d5 c4 e6': "Queen's Gambit Declined",
  'd4 d5 c4 dxc4': "Queen's Gambit Accepted",
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6': 'Semi-Slav Defense',
  'd4 d5 c4 c6': 'Slav Defense',
  'd4 d5 c4': "Queen's Gambit",
  'd4 d5 Bf4': 'London System',
  'd4 Nf6 Nf3 g6 Bf4': 'London System',
  'd4 Nf6 Bf4': 'London System',
  'd4 d5 Nf3 Nf6 e3': 'Colle System',
  'd4 Nf6 Bg5': 'Trompowsky Attack',
  'd4 d5': "Queen's Pawn Game",

  // Indian Defenses & Closed Games (1. d4 Nf6)
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6': "King's Indian Defense",
  'd4 Nf6 c4 g6 Nc3 d5': 'Grünfeld Defense',
  'd4 Nf6 c4 e6 Nc3 Bb4': 'Nimzo-Indian Defense',
  'd4 Nf6 c4 e6 Nf3 b6': "Queen's Indian Defense",
  'd4 Nf6 c4 e6 g3': 'Catalan Opening',
  'd4 Nf6 c4 c5 d5 b5': 'Benko Gambit',
  'd4 Nf6 c4 c5 d5 e6': 'Modern Benoni Defense',
  'd4 Nf6 c4 c5 d5': 'Benoni Defense',
  'd4 Nf6': 'Indian Defenses',
  'd4 f5': 'Dutch Defense',

  // Flank Openings
  'c4 c5': 'English Opening: Symmetrical',
  'c4 e5': 'English Opening: Reversed Sicilian',
  'c4': 'English Opening',
  'Nf3 d5': 'Reti Opening',
  'Nf3': 'Reti Opening',
  'g3': "King's Indian Attack",
  'f4': "Bird's Opening",
  'b3': "Larsen's Opening",
};

export function getOpeningName(moveHistory: string[]): string | null {
  // Check progressively longer prefixes
  for (let i = moveHistory.length; i > 0; i--) {
    const key = moveHistory.slice(0, i).join(' ');
    if (openingMap[key]) return openingMap[key];
  }
  return null;
}
