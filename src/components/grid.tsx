import { memo, useCallback, useMemo } from "react";
import { VirtualList } from "hacklet/sdk/react";
import type { GridItem } from "../model";
import { tap } from "../ui/press";
import { Icon, useOpenUrl } from "./ui";
import { FadeImage } from "../motion/loader";

/**
 * A three-column grid of posts and reels, in page order, drawn only near the visible area. A tile
 * opens the post on the finger's lift; the post screen draws the tile's picture until the post loads.
 */
export function Grid({ id, keys, items, window, onOpen }: { window?: { keys: readonly string[]; range(start: number, end: number): void }; id: string; keys: readonly string[]; items: readonly GridItem[]; onOpen?: (item: GridItem) => void }) {
  const byKey = useMemo(() => new Map(items.map((item, index) => [keys[index]!, item])), [keys, items]);
  const render = useCallback((key: string) => {
    const item = byKey.get(key);
    return item ? <Tile item={item} onOpen={onOpen} /> : <span aria-hidden="true" className="tile tile-empty" />;
  }, [byKey, onOpen]);
  return <VirtualList id={id} className="tiles" keys={window?.keys ?? keys} onRange={window?.range} columns={3} gap={2} estimateHeight={176} renderItem={render} />;
}

/** `onOpen` replaces opening the tile's link, as a profile's reels open the Reels pager. */
const Tile = memo(function Tile({ item, onOpen }: { item: GridItem; onOpen?: (item: GridItem) => void }) {
  const open = useOpenUrl();
  return <button type="button" className="tile" aria-label={item.alt || (item.kind === "reel" ? "Reel" : "Post")} {...tap(() => (onOpen ? onOpen(item) : open(item.url)))}>
    {item.src ? <FadeImage src={item.src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : <span className="tile-empty" />}
    {item.carousel && <span className="tile-badge"><Icon name="carousel" /></span>}
    {(item.video || item.kind === "reel") && !item.carousel && <span className="tile-badge"><Icon name="reels" /></span>}
    {item.views && <span className="tile-views"><Icon name="play" filled />{item.views}</span>}
  </button>;
});
