import { rankOf } from '../core/ops/gear';

/** 戦闘力のランク（D〜S）の札 */
export function Rank({ power, size = 14 }: { power: number; size?: number }) {
  const r = rankOf(power);
  return (
    <span className="rank" style={{ color: r.color, borderColor: r.color, fontSize: size }} title={`ランク${r.rank}（戦闘力 ${power}）`}>
      {r.rank}
    </span>
  );
}
