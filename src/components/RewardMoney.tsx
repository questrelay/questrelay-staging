import { moneyDenominations } from "../core/guide";

export function RewardMoney({ copper }: { copper: number }) {
  return <span className="quest-reward-money">
    {moneyDenominations(copper).map(({ amount, unit }) => {
      const value = amount.toLocaleString();
      const description = `${value} ${unit}`;
      return <span key={unit} className="quest-money-piece" title={description}>
        <span aria-hidden="true">{value}{unit[0]}</span>
        <img src={`${import.meta.env.BASE_URL}money-icons/${unit}.png`} width={16} height={16} alt="" />
        <span className="visually-hidden">{description}</span>
      </span>;
    })}
  </span>;
}
