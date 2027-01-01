/** One icon set, one stroke weight. Paths are drawn on a 24-unit grid. */
const PATHS = {
  today: "M4 5h16v14H4zM8 12l3 3 5-6",
  sources: "M4 5h6l2 2h8v12H4z",
  notes: "M6 3h9l4 4v14H6zM9 11h7M9 15h7",
  formula: "M17 5H7l6 7-6 7h10",
  live: "M3 5h18v11H3zM8 21l4-5 4 5M7 12l3-3 2 2 4-4",
  chat: "M4 5h16v11H11l-4 4v-4H4z",
  podcast: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z",
  cards: "M8 4h12v12H8zM4 8v12h12",
  quiz: "M5 6l2 2 3-4M5 16l2 2 3-4M13 7h7M13 17h7",
  solve: "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3",
  test: "M6 3h12v18H6zM9 8h6M9 12h6M9 16h3",
  exam: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  mindmap: "M9 12a3 3 0 1 1 6 0 3 3 0 1 1-6 0M9.500 10L5 6M14.500 10L19 6M9.500 14L5 18M14.500 14L19 18",
  teach: "M7 8a3 3 0 1 1 .1 0M2 20v-3a5 5 0 0 1 10 0v3M14 4h7v7h-4l-3 3z",
  mistakes: "M5 4h14v16H5zM9 9l6 6M15 9l-6 6",
  syllabus: "M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9",
  gate: "M6 3h12v18H6zM9 8h.01M12 8h3M9 12h.01M12 12h3M9 16h.01M12 16h3",
  viva: "M3 4h12v9H9l-3 3v-3H3zM18 9h3v9h-2v3l-3-3h-5v-2",
  picture: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.1",
  share: "M12 15V4M8 8l4-4 4 4M6 12H4v8h16v-8h-2",
  focus: "M12 5a8 8 0 1 1-.1 0M12 9v4l3 2M9 2h6",
  map: "M4 6h16M4 12h10M4 18h6",
  progress: "M4 20V4M4 20h16M8 16l4-5 3 3 5-7",
  play: "M7 4l13 8-13 8z",
  pause: "M8 5v14M16 5v14",
  prev: "M18 5l-10 7 10 7zM6 5v14",
  next: "M6 5l10 7-10 7zM18 5v14",
  hand: "M8 12V5.500a1.500 1.500 0 0 1 3 0V11m0-6.500a1.500 1.500 0 0 1 3 0V11m0-4.500a1.500 1.500 0 0 1 3 0V14a7 7 0 0 1-7 7c-3 0-4.500-1.500-6-4l-2-3.500a1.500 1.500 0 0 1 2.600-1.500L8 14",
  mic: "M12 4a3 3 0 0 1 3 3v4a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4",
  camera: "M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.500 3.500 0 1 1-.1 0",
  record: "M12 6a6 6 0 1 1-.1 0",
  plus: "M12 5v14M5 12h14",
  arrow: "M5 12h14M13 6l6 6-6 6",
  back: "M19 12H5M11 6l-6 6 6 6",
  check: "M5 13l4 4L19 7",
  cross: "M6 6l12 12M18 6L6 18",
  gear: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6",
  voice: "M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11",
  menu: "M4 7h16M4 12h16M4 17h16",
  slide: "M3 4h18v12H3zM12 16v4M8 20h8",
  find: "M11 4a7 7 0 1 0 .1 0M16 16l5 5",
  down: "M6 9l6 6 6-6",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  pin: "M9 4h6l-1 6 3 3H7l3-3zM12 13v7",
  bin: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  panel: "M4 5h16v14H4zM9 5v14",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16",
  numericals: "M5 3h14v18H5zM8 6.500h8v3H8zM8.500 13.500h.01M12 13.500h.01M15.500 13.500h.01M8.500 17.500h.01M12 17.500h.01M15.500 17.500h.01",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  moon: "M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z",
  sun: "M12 8a4 4 0 1 1-.1 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M5 19l1.500-1.500M17.500 6.500L19 5",
  again: "M5 12a7 7 0 1 0 2-5L4 10M4 4v6h6",
  upload: "M12 16V4M7 9l5-5 5 5M4 16v4h16v-4",
  download: "M12 4v12M7 11l5 5 5-5M4 16v4h16v-4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
