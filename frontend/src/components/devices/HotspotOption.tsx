/** Off unless ticked: only the devices marked here show in Guest Wi-Fi, and only they can be set up as a hotspot. */
export default function HotspotOption({ type, checked, onChange }: { type: string; checked: boolean; onChange: (on: boolean) => void }) {
  if (type !== 'router' && type !== 'wireless_ap') return null;
  return (
    <label className="flex items-start gap-2 cursor-pointer text-sm text-gray-700 dark:text-slate-300">
      <input type="checkbox" className="w-4 h-4 mt-0.5 rounded" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Hotspot
        <span className="block text-xs text-gray-500 dark:text-slate-400">Libera este equipamento para o Wi-Fi de visitantes. Sem esta opção, ele não aparece lá nem pode ser configurado como hotspot. Marcar ou desmarcar não muda nada no equipamento.</span>
      </span>
    </label>
  );
}
