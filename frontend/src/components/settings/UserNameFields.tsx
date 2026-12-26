/** The person's first and last name, both optional. The username is what they sign in with. */
export default function UserNameFields({ value, onChange }: {
  value: { firstName: string; lastName: string };
  onChange: (c: { firstName?: string; lastName?: string }) => void;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="block min-w-0">
        <span className="label">Nome (opcional)</span>
        <input className="input" value={value.firstName} maxLength={60} autoComplete="off"
          onChange={(e) => onChange({ firstName: e.target.value })} />
      </label>
      <label className="block min-w-0">
        <span className="label">Sobrenome (opcional)</span>
        <input className="input" value={value.lastName} maxLength={60} autoComplete="off"
          onChange={(e) => onChange({ lastName: e.target.value })} />
      </label>
    </div>
  );
}
