import Link from "next/link";

/** The name, and the way home. */
export function Brand() {
  return (
    <Link className="brand" href="/">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#17382f" />
        <path d="M7 19c4-9 7-9 8-4s3 6 5 1 3-5 5-5" fill="none" stroke="#f6d565" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      OpenChalk
    </Link>
  );
}
