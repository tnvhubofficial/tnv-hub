export default function EventDistrict({ district }) {
  if (!district) return null;
  return (
    <span className="inline-flex w-fit max-w-full items-center rounded-full bg-brand-green-dark px-3 py-1 text-xs font-extrabold tracking-wide text-white">
      {district}
    </span>
  );
}
