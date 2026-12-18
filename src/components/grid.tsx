import { memo, useCallback, useMemo } from "react";
import { VirtualList } from "hacklet/sdk/react";
import type { GridItem } from "../model";
import { tap } from "../ui/press";
import { Icon, useOpenUrl } from "./ui";
import { useScreenContext } from "../screen";
import { useRow, useRows, WindowStart, type Rows } from "./window";
import { FadeImage } from "../motion/loader";

/**
 * A three-column grid of posts and reels, in page order, drawn only near the visible area. A tile
 * opens the post on the finger's lift; the post screen draws the tile's picture until the post loads.
 */
export function Grid({ id, keys, items, window, onOpen }: { window?: { keys: readonly string[]; range(start: number, end: number): void }; id: string; keys: readonly string[]; items: readonly GridItem[]; onOpen?: (item: GridItem) => void }) {
  const byKey = useMemo(() => new Map(items.map((item, index) => [keys[index]!, item])), [keys, items]);
  const context = useScreenContext();
  const rows = useRows(byKey);
  const order = window?.keys ?? keys;
  const first = order.slice(0, 12).join(",");
  const eager = useMemo(() => new Set(first.split(",")), [first]);
  const render = useCallback((key: string) => <GridCell id={key} rows={rows} onOpen={onOpen}
    eager={eager.has(key)} />, [rows, onOpen, eager]);
  return <>
    <WindowStart key={id} keys={order} context={context} />
    <VirtualList id={id} className={id === "grid:explore" ? "tiles explore-tiles" : "tiles"} keys={order} onRange={window?.range} columns={3} gap={2} estimateHeight={176} renderItem={render} />
  </>;
}

const GridCell = memo(function GridCell({ id, rows, eager, onOpen }: { id: string; rows: Rows<GridItem>; eager: boolean; onOpen?: (item: GridItem) => void }) {
  const item = useRow(rows, id);
  return item ? <Tile item={item} eager={eager} onOpen={onOpen} /> : <span aria-hidden="true" className="tile tile-empty" />;
});

/** `onOpen` replaces opening the tile's link, as a profile's reels open the Reels pager. */
const Tile = memo(function Tile({ item, eager, onOpen }: { item: GridItem; eager: boolean; onOpen?: (item: GridItem) => void }) {
  const open = useOpenUrl();
  return <button type="button" className="tile" aria-label={item.alt || (item.kind === "reel" ? "Reel" : "Post")} {...tap(() => (onOpen ? onOpen(item) : open(item.url)))}>
    {item.src ? <FadeImage src={item.src} alt="" width={360} height={480} loading={eager ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" /> : <span className="tile-empty" />}
    {item.carousel && <span className="tile-badge"><Icon name="carousel" /></span>}
    {(item.video || item.kind === "reel") && !item.carousel && <span className="tile-badge"><Icon name="reels" /></span>}
    {item.views && <span className="tile-views"><Icon name="play" filled />{item.views}</span>}
  </button>;
});
