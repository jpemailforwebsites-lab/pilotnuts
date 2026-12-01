/** Owner-only chunk. Imported lazily by MasterEntry after the server flag is true. */
export default function EntryLink({ className }: { className?: string }) {
  return (
    <a href="/master" className={className}>
      Master
    </a>
  );
}
