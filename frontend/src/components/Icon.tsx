const paths = {
  plus: "M12 5v14M5 12h14",
  down: "m6 9 6 6 6-6",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  exit: "M10 4H5q-2 0-2 2v12q0 2 2 2h5m-1-8h12m-5-5 5 5-5 5",
  back: "M20 12H4m7-7-7 7 7 7",
  close: "m6 6 12 12M6 18 18 6",
  photo: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l5-5 4 4 4-5 5 6M14 8h.1",
  video: "M5 6h9q2 0 2 2v8q0 2-2 2H5q-2 0-2-2V8q0-2 2-2Zm11 4 5-3v10l-5-3",
  expand: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  compare: "M12 3v18M8 5H3v14h5m8 0h5V5h-5",
  clock: "M3 11a9 9 0 1 1 2 7M3 5v6h5m4-4v5l3 2",
  sliders: "M4 7h3m4 0h9M4 17h9m4 0h3M7 5h4v4H7zM13 15h4v4h-4z",
  layers: "m2 8 10-5 10 5-10 5Zm1 5 9 4.5 9-4.5M3 17l9 4.5 9-4.5",
  spark: "M10 4q0 9 8 9-8 0-8 9 0-9-8-9 8 0 8-9ZM19 2v6m-3-3h6",
  check: "m4 12 5 5L20 6",
  timeline: "M3 5h18v5H3zM3 14h8v5H3zm12 0h6v5h-6z",
  frame: "M3 5h18v14H3z",
  upload: "M4 16v4h16v-4M12 16V3m-5 5 5-5 5 5",
  play: "M6 4v16l14-8Z",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  coin: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9 12l3-4 3 4-3 4Z",
};
export default function Icon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <span className="brand">
      <svg width="28" height="26" viewBox="0 0 28 26" fill="currentColor" aria-hidden="true">
        <path d="M0 24 10 2h6L6 24zm9 0L19 2h8l-2.6 5.6h-2L15 24zm9 0 5.8-12.8H28L22.2 24z" />
      </svg>
      SceneForge
    </span>
  );
}
