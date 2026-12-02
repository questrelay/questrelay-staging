import type { AuctionSupply } from "../core/shoppingTrips";
import type { Dataset } from "../core/types";

export function AuctionSupplies({ items, dataset }: { items: AuctionSupply[]; dataset: Dataset }) {
  if (!items.length) return null;
  return (
    <details className="auction-supplies">
      <summary>Auction purchases depend on live listings</summary>
      <p>Check the quantities and prices before following this route.</p>
      <ul aria-label="Planned auction purchases">
        {items.map(item => {
          const name = "name" in item ? item.name : dataset.items[item.id]?.name ?? `Item ${item.id}`;
          return <li key={"id" in item ? item.id : item.name}>{item.quantity.toLocaleString()} × {name}</li>;
        })}
      </ul>
    </details>
  );
}
