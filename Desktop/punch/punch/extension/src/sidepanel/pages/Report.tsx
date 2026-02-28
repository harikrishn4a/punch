interface Props {
  onBack: () => void;
}

export default function Report({ onBack }: Props) {
  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm font-medium">Post-interview report</div>
      <p className="text-gray-400 text-xs">Report view — to be implemented</p>
      <button onClick={onBack} className="text-xs px-2 py-1 rounded bg-gray-700 w-fit">Back</button>
    </div>
  );
}
