export const symbols = [
  "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2",
  "M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z M8 12l3 3 5-6",
  "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2Q3 12 12 22Q21 12 12 2",
  "M3 4h18v13H9l-6 4Z M7 9h10M7 13h6",
  "M5 3l15 9-7 1 4 7-3 2-4-7-5 5Z",
  "M5 2h9l5 5v15H5Z M14 2v6h5M9 12h6M9 16h6",
];
export function Mark({ i }) {
  return (
    <svg
      aria-hidden="true"
      width="23"
      height="23"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
    >
      <path d={symbols[i]} />
    </svg>
  );
}
