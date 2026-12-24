/** How to update: running the installer again keeps the data and passwords. */
export const UPDATE_COMMAND =
  'curl -fsSL https://raw.githubusercontent.com/leomarsa/itiger-router-controller/main/install.sh | sudo bash';

export default function UpdateCommands({ className = '' }: { className?: string }) {
  return <code className={`block font-mono text-[11px] break-all ${className}`}>{UPDATE_COMMAND}</code>;
}
