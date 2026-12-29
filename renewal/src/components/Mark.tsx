// 帆のしるし
export default function Mark({ className = '' }: { className?: string }) {
  return (
    <svg className={`mark ${className}`} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M19 4v24H6z" fill="currentColor" />
      <path className="mark__jib" d="M22 11v17h11z" />
      <path d="M5 31h30l-4.500 6H9.500z" fill="currentColor" />
    </svg>
  );
}
